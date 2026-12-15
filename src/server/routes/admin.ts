import crypto from 'crypto';
import { Router } from 'express';
import { recordAuditLog } from '../lib/audit.ts';
import { getTodayDateStrInZone, zonedDateTimeToUtc } from '../lib/availability.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { getSupabaseAdmin } from '../supabase.ts';

const router = Router();

router.use(requireAuth);

router.get('/dashboard', requireRole(['admin', 'worker']), async (_req, res) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: settings } = await supabase
      .from('business_settings')
      .select('timezone')
      .eq('id', 1)
      .single();

    const timezone = settings?.timezone || 'America/Argentina/Buenos_Aires';
    const todayStr = getTodayDateStrInZone(timezone);
    const dayStart = zonedDateTimeToUtc(todayStr, '00:00', timezone).toISOString();
    const dayEnd = zonedDateTimeToUtc(todayStr, '23:59', timezone).toISOString();

    const [
      todayBookingsRes,
      pendingRes,
      inProgressRes,
      clientsRes,
      servicesRes,
      auditRes,
    ] = await Promise.all([
      supabase
        .from('bookings')
        .select(`
          *,
          client:profiles!bookings_client_id_fkey(id, full_name, email, phone),
          vehicle:vehicles!bookings_vehicle_id_fkey(id, vehicle_type, brand, model, plate, color),
          service:services!bookings_service_id_fkey(id, name, category, duration_minutes, price),
          worker:profiles!bookings_assigned_worker_id_fkey(id, full_name, email)
        `)
        .gte('start_at', dayStart)
        .lte('start_at', dayEnd)
        .order('start_at', { ascending: true }),
      supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending'),
      supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'in_progress'),
      supabase
        .from('profiles')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'client'),
      supabase
        .from('services')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true),
      supabase
        .from('audit_logs')
        .select('*, actor:profiles!audit_logs_actor_id_fkey(id, full_name, email, role)')
        .order('created_at', { ascending: false })
        .limit(12),
    ]);

    const todayBookings = todayBookingsRes.data ?? [];
    const completedTodayCount = todayBookings.filter((b) => b.status === 'completed').length;

    return res.json({
      todayBookingsCount: todayBookings.filter((b) => b.status !== 'cancelled').length,
      pendingCount: pendingRes.count ?? 0,
      inProgressCount: inProgressRes.count ?? 0,
      completedTodayCount,
      clientsCount: clientsRes.count ?? 0,
      activeServicesCount: servicesRes.count ?? 0,
      todayBookings,
      recentAuditLogs: auditRes.data ?? [],
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    return res.status(500).json({ error: 'No se pudieron obtener los indicadores del tablero.' });
  }
});

router.get('/clients', requireRole(['admin', 'worker']), async (_req, res) => {
  try {
    const supabase = getSupabaseAdmin();
    const [clientsRes, vehiclesRes, bookingsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('*')
        .eq('role', 'client')
        .order('created_at', { ascending: false }),
      supabase.from('vehicles').select('id, client_id'),
      supabase.from('bookings').select('id, client_id, start_at'),
    ]);

    if (clientsRes.error) {
      return res.status(500).json({ error: 'No se pudo cargar la lista de clientes.' });
    }

    const vehiclesByClient = new Map<string, number>();
    for (const v of vehiclesRes.data ?? []) {
      vehiclesByClient.set(v.client_id, (vehiclesByClient.get(v.client_id) || 0) + 1);
    }

    const bookingsByClient = new Map<string, { count: number; lastAt: string | null }>();
    for (const b of bookingsRes.data ?? []) {
      const prev = bookingsByClient.get(b.client_id) || { count: 0, lastAt: null };
      const isNewer = !prev.lastAt || new Date(b.start_at) > new Date(prev.lastAt);
      bookingsByClient.set(b.client_id, {
        count: prev.count + 1,
        lastAt: isNewer ? b.start_at : prev.lastAt,
      });
    }

    const clients = (clientsRes.data ?? []).map((c) => {
      const bookingMeta = bookingsByClient.get(c.id);
      return {
        ...c,
        vehicles_count: vehiclesByClient.get(c.id) ?? 0,
        bookings_count: bookingMeta?.count ?? 0,
        last_booking_at: bookingMeta?.lastAt ?? null,
      };
    });

    return res.json({ clients });
  } catch {
    return res.status(500).json({ error: 'Error al consultar clientes.' });
  }
});

router.post('/clients', requireRole(['admin', 'worker']), async (req: AuthenticatedRequest, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
  const phone = typeof req.body?.phone === 'string' && req.body.phone.trim() ? req.body.phone.trim() : null;
  const notes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim() : null;

  if (!email || !email.includes('@') || fullName.length < 2) {
    return res.status(400).json({ error: 'Nombre completo y correo válido son obligatorios.' });
  }

  try {
    const supabase = getSupabaseAdmin();

    const { data: dupEmail } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (dupEmail) {
      return res.status(409).json({ error: 'Ya existe un cliente registrado con ese correo electrónico.' });
    }

    if (phone) {
      const { data: dupPhone } = await supabase
        .from('profiles')
        .select('id')
        .eq('phone', phone)
        .maybeSingle();
      if (dupPhone) {
        return res.status(409).json({ error: 'Ya existe un cliente registrado con ese teléfono.' });
      }
    }

    const tempPassword = crypto.randomBytes(16).toString('hex');
    const { data: authUser, error: authErr } = await supabase.auth.admin.createUser({
      email,
      password: tempPassword,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (authErr || !authUser.user) {
      return res.status(400).json({ error: authErr?.message || 'No se pudo crear el cliente.' });
    }

    const { data: profile, error: profErr } = await supabase
      .from('profiles')
      .insert({
        id: authUser.user.id,
        email,
        full_name: fullName,
        phone,
        notes,
        role: 'client',
        is_active: true,
      })
      .select('*')
      .single();

    if (profErr || !profile) {
      await supabase.auth.admin.deleteUser(authUser.user.id);
      return res.status(500).json({ error: 'No se pudo guardar el perfil del cliente.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'client_created_by_staff',
      entityType: 'profile',
      entityId: profile.id,
      metadata: { email, full_name: fullName },
    });

    return res.status(201).json({
      client: {
        ...profile,
        vehicles_count: 0,
        bookings_count: 0,
        last_booking_at: null,
      },
    });
  } catch {
    return res.status(500).json({ error: 'Error interno al registrar cliente.' });
  }
});

router.get('/workers', requireRole(['admin', 'worker']), async (_req, res) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .in('role', ['admin', 'worker'])
      .order('created_at', { ascending: true });

    if (error) {
      return res.status(500).json({ error: 'No se pudo obtener el equipo.' });
    }
    return res.json({ workers: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error al consultar equipo.' });
  }
});

router.post('/workers', requireRole(['admin']), async (req: AuthenticatedRequest, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
  const phone = typeof req.body?.phone === 'string' && req.body.phone.trim() ? req.body.phone.trim() : null;
  const role = req.body?.role === 'admin' ? 'admin' : 'worker';

  if (!email || !email.includes('@') || password.length < 6 || fullName.length < 2) {
    return res.status(400).json({
      error: 'Nombre, correo válido y contraseña de al menos 6 caracteres son obligatorios.',
    });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: dupEmail } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (dupEmail) {
      return res.status(409).json({ error: 'Ese correo ya está registrado.' });
    }

    const { data: authUser, error: authErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });

    if (authErr || !authUser.user) {
      return res.status(400).json({ error: authErr?.message || 'No se pudo crear el usuario.' });
    }

    const { data: profile, error: profErr } = await supabase
      .from('profiles')
      .insert({
        id: authUser.user.id,
        email,
        full_name: fullName,
        phone,
        role,
        is_active: true,
      })
      .select('*')
      .single();

    if (profErr || !profile) {
      await supabase.auth.admin.deleteUser(authUser.user.id);
      return res.status(500).json({ error: 'No se pudo guardar el miembro del equipo.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'staff_created',
      entityType: 'profile',
      entityId: profile.id,
      metadata: { role, email },
    });

    return res.status(201).json({ worker: profile });
  } catch {
    return res.status(500).json({ error: 'Error interno al crear usuario del equipo.' });
  }
});

router.patch('/workers/:id', requireRole(['admin']), async (req: AuthenticatedRequest, res) => {
  const targetId = req.params.id;
  const updates: Record<string, unknown> = {};

  if (typeof req.body?.is_active === 'boolean') {
    if (targetId === req.profile!.id && !req.body.is_active) {
      return res.status(400).json({ error: 'No podés desactivar tu propia cuenta administradora.' });
    }
    updates.is_active = req.body.is_active;
  }
  if (req.body?.role === 'admin' || req.body?.role === 'worker') {
    if (targetId === req.profile!.id && req.body.role !== 'admin') {
      return res.status(400).json({ error: 'No podés quitarte el rol de administrador a vos mismo.' });
    }
    updates.role = req.body.role;
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('profiles')
      .update(updates)
      .eq('id', targetId)
      .select('*')
      .single();

    if (error || !data) {
      return res.status(400).json({ error: 'No se pudo actualizar el usuario.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'staff_updated',
      entityType: 'profile',
      entityId: targetId,
      metadata: updates,
    });

    return res.json({ worker: data });
  } catch {
    return res.status(500).json({ error: 'Error al actualizar el equipo.' });
  }
});

router.post('/services', requireRole(['admin']), async (req: AuthenticatedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const category = req.body?.category;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : null;
  const duration = Number(req.body?.duration_minutes);
  const priceRaw = req.body?.price;
  const price = priceRaw === null || priceRaw === '' || priceRaw === undefined ? null : Number(priceRaw);

  if (!name || !['auto', 'tapizado', 'moto'].includes(category) || !Number.isFinite(duration) || duration <= 0) {
    return res.status(400).json({ error: 'Nombre, categoría y duración mayor a 0 son obligatorios.' });
  }
  if (price !== null && (!Number.isFinite(price) || price < 0)) {
    return res.status(400).json({ error: 'El precio debe ser un número mayor o igual a 0.' });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('services')
      .insert({
        name,
        category,
        description,
        duration_minutes: Math.round(duration),
        price,
        is_active: true,
      })
      .select('*')
      .single();

    if (error || !data) {
      return res.status(400).json({ error: 'No se pudo crear el servicio.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'service_created',
      entityType: 'service',
      entityId: data.id,
      metadata: { name, price, duration_minutes: Math.round(duration) },
    });

    return res.status(201).json({ service: data });
  } catch {
    return res.status(500).json({ error: 'Error interno al crear servicio.' });
  }
});

router.patch('/services/:id', requireRole(['admin']), async (req: AuthenticatedRequest, res) => {
  const serviceId = req.params.id;
  const updates: Record<string, unknown> = {};

  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    updates.name = req.body.name.trim();
  }
  if (typeof req.body?.description === 'string') {
    updates.description = req.body.description.trim() || null;
  }
  if (req.body?.duration_minutes !== undefined) {
    const dur = Number(req.body.duration_minutes);
    if (!Number.isFinite(dur) || dur <= 0 || dur > 480) {
      return res.status(400).json({ error: 'La duración debe estar entre 1 y 480 minutos.' });
    }
    updates.duration_minutes = Math.round(dur);
  }
  if (req.body?.price !== undefined) {
    const raw = req.body.price;
    if (raw === null || raw === '') {
      updates.price = null;
    } else {
      const p = Number(raw);
      if (!Number.isFinite(p) || p < 0) {
        return res.status(400).json({ error: 'El precio debe ser mayor o igual a 0.' });
      }
      updates.price = p;
    }
  }
  if (typeof req.body?.is_active === 'boolean') {
    updates.is_active = req.body.is_active;
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('services')
      .update(updates)
      .eq('id', serviceId)
      .select('*')
      .single();

    if (error || !data) {
      return res.status(400).json({ error: 'No se pudo actualizar el servicio.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'service_updated',
      entityType: 'service',
      entityId: serviceId,
      metadata: updates,
    });

    return res.json({ service: data });
  } catch {
    return res.status(500).json({ error: 'Error al actualizar el servicio.' });
  }
});

router.put('/hours', requireRole(['admin']), async (req: AuthenticatedRequest, res) => {
  const hours = Array.isArray(req.body?.hours) ? req.body.hours : [];
  if (hours.length !== 7) {
    return res.status(400).json({ error: 'Debés enviar los 7 días de la semana.' });
  }

  for (const h of hours) {
    if (h.is_open) {
      if (!h.open_time || !h.close_time || h.close_time <= h.open_time) {
        return res.status(400).json({
          error: 'En los días abiertos, el horario de cierre debe ser posterior al de apertura.',
        });
      }
    }
  }

  try {
    const supabase = getSupabaseAdmin();
    const rows = hours.map((h: { day_of_week: number; is_open: boolean; open_time?: string | null; close_time?: string | null }) => ({
      day_of_week: h.day_of_week,
      is_open: Boolean(h.is_open),
      open_time: h.is_open ? h.open_time : null,
      close_time: h.is_open ? h.close_time : null,
    }));

    const { data, error } = await supabase
      .from('business_hours')
      .upsert(rows, { onConflict: 'day_of_week' })
      .select('*')
      .order('day_of_week', { ascending: true });

    if (error) {
      return res.status(400).json({ error: 'No se pudieron guardar los horarios de atención.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'business_hours_updated',
      entityType: 'business_hours',
      entityId: 'weekly',
      metadata: { open_days: rows.filter((r: { is_open: boolean }) => r.is_open).length },
    });

    return res.json({ hours: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error interno al guardar horarios.' });
  }
});

router.patch('/settings', requireRole(['admin']), async (req: AuthenticatedRequest, res) => {
  const updates: Record<string, unknown> = {};

  if (typeof req.body?.business_name === 'string' && req.body.business_name.trim()) {
    updates.business_name = req.body.business_name.trim().slice(0, 80);
  }
  if (req.body?.wash_bays_count !== undefined) {
    const bays = Number(req.body.wash_bays_count);
    if (!Number.isInteger(bays) || bays < 1 || bays > 20) {
      return res.status(400).json({ error: 'La cantidad de bocas de lavado debe estar entre 1 y 20.' });
    }
    updates.wash_bays_count = bays;
  }
  if (req.body?.slot_step_minutes !== undefined) {
    const step = Number(req.body.slot_step_minutes);
    if (![15, 20, 30, 60].includes(step)) {
      return res.status(400).json({ error: 'El intervalo entre turnos debe ser 15, 20, 30 o 60 minutos.' });
    }
    updates.slot_step_minutes = step;
  }
  if (typeof req.body?.primary_color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(req.body.primary_color)) {
    updates.primary_color = req.body.primary_color;
  }
  if (req.body?.logo_url !== undefined) {
    updates.logo_url = typeof req.body.logo_url === 'string' && req.body.logo_url.trim()
      ? req.body.logo_url.trim()
      : null;
  }
  if (typeof req.body?.timezone === 'string' && req.body.timezone.trim()) {
    updates.timezone = req.body.timezone.trim();
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('business_settings')
      .update(updates)
      .eq('id', 1)
      .select('*')
      .single();

    if (error || !data) {
      return res.status(400).json({ error: 'No se pudo actualizar la configuración.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'business_settings_updated',
      entityType: 'business_settings',
      entityId: '1',
      metadata: updates,
    });

    return res.json({ settings: data });
  } catch {
    return res.status(500).json({ error: 'Error al guardar configuración.' });
  }
});

router.get('/audit-logs', requireRole(['admin']), async (_req, res) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*, actor:profiles!audit_logs_actor_id_fkey(id, full_name, email, role)')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return res.status(500).json({ error: 'No se pudo obtener el historial.' });
    }
    return res.json({ logs: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error al consultar historial.' });
  }
});

export default router;
