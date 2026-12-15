import { Router } from 'express';
import { computeAvailableSlots } from '../lib/availability.ts';
import { attachSessionIfPresent, AuthenticatedRequest } from '../middleware/auth.ts';
import {
  getMissingEnvVars,
  getSupabaseAdmin,
  isSchemaMissingError,
  isSupabaseConfigured,
} from '../supabase.ts';

const router = Router();

const DEFAULT_SETTINGS = {
  id: 1,
  business_name: 'Lavadero',
  wash_bays_count: 1,
  slot_step_minutes: 30,
  timezone: 'America/Argentina/Buenos_Aires',
  logo_url: null,
  primary_color: '#2563EB',
};

router.get('/health', async (_req, res) => {
  const missingEnvVars = getMissingEnvVars();
  if (missingEnvVars.length > 0) {
    return res.json({
      ok: false,
      supabaseConfigured: false,
      schemaInitialized: false,
      missingEnvVars,
      message: 'Faltan variables de entorno de Supabase en Secrets.',
    });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase.from('business_settings').select('id').limit(1);
    if (error) {
      if (isSchemaMissingError(error)) {
        return res.json({
          ok: false,
          supabaseConfigured: true,
          schemaInitialized: false,
          missingEnvVars: [],
          message: 'Conexión a Supabase activa, pero falta ejecutar el script SQL inicial.',
        });
      }
      return res.json({
        ok: false,
        supabaseConfigured: true,
        schemaInitialized: false,
        missingEnvVars: [],
        message: error.message,
      });
    }

    return res.json({
      ok: true,
      supabaseConfigured: true,
      schemaInitialized: true,
      missingEnvVars: [],
    });
  } catch (err) {
    return res.json({
      ok: false,
      supabaseConfigured: true,
      schemaInitialized: false,
      missingEnvVars: [],
      message: err instanceof Error ? err.message : 'Error verificando Supabase',
    });
  }
});

router.get('/settings', async (_req, res) => {
  if (!isSupabaseConfigured()) {
    return res.json({ settings: DEFAULT_SETTINGS });
  }
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('business_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) {
      return res.json({ settings: DEFAULT_SETTINGS });
    }
    return res.json({ settings: data ?? DEFAULT_SETTINGS });
  } catch {
    return res.json({ settings: DEFAULT_SETTINGS });
  }
});

router.get('/services', async (req: AuthenticatedRequest, res) => {
  if (!isSupabaseConfigured()) {
    return res.json({ services: [] });
  }
  try {
    await attachSessionIfPresent(req, res).catch(() => false);
    const supabase = getSupabaseAdmin();
    let query = supabase.from('services').select('*').order('created_at', { ascending: true });
    if (req.profile?.role !== 'admin') {
      query = query.eq('is_active', true);
    }
    const { data, error } = await query;
    if (error) {
      if (isSchemaMissingError(error)) {
        return res.status(503).json({
          code: 'SCHEMA_NOT_INITIALIZED',
          error: 'Las tablas aún no existen en Supabase.',
        });
      }
      return res.status(500).json({ error: 'No se pudieron obtener los servicios.' });
    }
    return res.json({ services: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error al consultar servicios.' });
  }
});

router.get('/hours', async (_req, res) => {
  if (!isSupabaseConfigured()) {
    return res.json({ hours: [] });
  }
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('business_hours')
      .select('*')
      .order('day_of_week', { ascending: true });

    if (error) {
      if (isSchemaMissingError(error)) {
        return res.json({ hours: [] });
      }
      return res.status(500).json({ error: 'No se pudieron consultar los horarios.' });
    }
    return res.json({ hours: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error al consultar horarios.' });
  }
});

router.get('/availability', async (req, res) => {
  if (!isSupabaseConfigured()) {
    return res.status(503).json({
      code: 'SUPABASE_NOT_CONFIGURED',
      error: 'Configurá Supabase para consultar la disponibilidad real.',
    });
  }

  const dateStr = typeof req.query.date === 'string' ? req.query.date : '';
  const serviceId = typeof req.query.serviceId === 'string' ? req.query.serviceId : '';

  if (!dateStr || !serviceId) {
    return res.status(400).json({ error: 'Indicá fecha y servicio para calcular horarios.' });
  }

  try {
    const result = await computeAvailableSlots({ dateStr, serviceId });
    return res.json(result);
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'No se pudo calcular la disponibilidad.',
    });
  }
});

export default router;
