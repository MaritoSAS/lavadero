import { Router } from 'express';
import { recordAuditLog } from '../lib/audit.ts';
import {
  attachSessionIfPresent,
  AuthenticatedRequest,
  clearAuthCookies,
  setAuthCookies,
} from '../middleware/auth.ts';
import { getSupabaseAdmin, getSupabasePublic, isSchemaMissingError, isSupabaseConfigured } from '../supabase.ts';

const router = Router();

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizePhone(phone?: string | null): string | null {
  if (!phone) return null;
  const cleaned = phone.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned : null;
}

router.get('/me', async (req: AuthenticatedRequest, res) => {
  if (!isSupabaseConfigured()) {
    return res.json({ user: null });
  }
  try {
    await attachSessionIfPresent(req, res);
    return res.json({ user: req.profile ?? null });
  } catch {
    return res.json({ user: null });
  }
});

router.post('/register', async (req, res) => {
  if (!isSupabaseConfigured()) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'Configurá las variables de entorno de Supabase antes de registrar usuarios.',
    });
  }

  const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
  const phone = normalizePhone(req.body?.phone);

  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Ingresá un correo electrónico válido.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
  }
  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Ingresá tu nombre completo.' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const supabasePublic = getSupabasePublic();

  try {
    const { data: existingEmail, error: emailCheckErr } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (emailCheckErr && isSchemaMissingError(emailCheckErr)) {
      return res.status(503).json({
        code: 'SCHEMA_NOT_INITIALIZED',
        error: 'Primero debés ejecutar el script SQL inicial en Supabase.',
      });
    }
    if (existingEmail) {
      return res.status(409).json({ error: 'Ya existe una cuenta registrada con ese correo electrónico.' });
    }

    if (phone) {
      const { data: existingPhone } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('phone', phone)
        .maybeSingle();

      if (existingPhone) {
        return res.status(409).json({ error: 'Ya existe un cliente registrado con ese número de teléfono.' });
      }
    }

    const { count: adminCount } = await supabaseAdmin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'admin');

    const assignedRole = (adminCount ?? 0) === 0 ? 'admin' : 'client';

    const { data: createdAuth, error: createAuthErr } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (createAuthErr || !createdAuth.user) {
      return res.status(400).json({
        error: createAuthErr?.message || 'No se pudo crear el usuario en Supabase Auth.',
      });
    }

    const { data: profile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .insert({
        id: createdAuth.user.id,
        email,
        full_name: fullName,
        phone,
        role: assignedRole,
        is_active: true,
      })
      .select('*')
      .single();

    if (profileErr || !profile) {
      await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id);
      return res.status(500).json({ error: 'No se pudo guardar el perfil del usuario.' });
    }

    const { data: sessionData, error: signInErr } = await supabasePublic.auth.signInWithPassword({
      email,
      password,
    });

    if (signInErr || !sessionData.session) {
      return res.status(500).json({ error: 'Usuario creado, pero no se pudo iniciar sesión automáticamente.' });
    }

    setAuthCookies(req, res, sessionData.session.access_token, sessionData.session.refresh_token);

    await recordAuditLog({
      actorId: profile.id,
      action: 'user_registered',
      entityType: 'profile',
      entityId: profile.id,
      metadata: { role: assignedRole, email },
    });

    return res.status(201).json({ user: profile });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Error interno al registrar la cuenta.' });
  }
});

router.post('/login', async (req, res) => {
  if (!isSupabaseConfigured()) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'Configurá las variables de entorno de Supabase para iniciar sesión.',
    });
  }

  const email = typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    return res.status(400).json({ error: 'Ingresá correo y contraseña.' });
  }

  try {
    const supabasePublic = getSupabasePublic();
    const supabaseAdmin = getSupabaseAdmin();

    const { data: authData, error: authErr } = await supabasePublic.auth.signInWithPassword({
      email,
      password,
    });

    if (authErr || !authData.session || !authData.user) {
      return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
    }

    const { data: profile, error: profileErr } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', authData.user.id)
      .single();

    if (profileErr) {
      if (isSchemaMissingError(profileErr)) {
        return res.status(503).json({
          code: 'SCHEMA_NOT_INITIALIZED',
          error: 'Las tablas de PostgreSQL aún no fueron inicializadas en Supabase.',
        });
      }
      return res.status(403).json({ error: 'No se encontró el perfil asociado a esta cuenta.' });
    }

    if (!profile.is_active) {
      return res.status(403).json({ error: 'Tu usuario se encuentra deshabilitado. Contactá al administrador.' });
    }

    setAuthCookies(req, res, authData.session.access_token, authData.session.refresh_token);

    return res.json({ user: profile });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Error al iniciar sesión.' });
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookies(req, res);
  return res.json({ ok: true });
});

export default router;
