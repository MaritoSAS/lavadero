import { Router } from 'express';
import { recordAuditLog } from '../lib/audit.ts';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';
import { getSupabaseAdmin } from '../supabase.ts';

const router = Router();

router.use(requireAuth);

router.get('/', async (req: AuthenticatedRequest, res) => {
  try {
    const supabase = getSupabaseAdmin();
    const isStaff = req.profile!.role === 'admin' || req.profile!.role === 'worker';
    const filterClientId = typeof req.query.clientId === 'string' ? req.query.clientId : null;

    let query = supabase
      .from('vehicles')
      .select('*, client:profiles!vehicles_client_id_fkey(id, full_name, email, phone)')
      .order('created_at', { ascending: false });

    if (!isStaff) {
      query = query.eq('client_id', req.profile!.id);
    } else if (filterClientId) {
      query = query.eq('client_id', filterClientId);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ error: 'No se pudieron cargar los vehículos.' });
    }
    return res.json({ vehicles: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error al consultar vehículos.' });
  }
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const isStaff = req.profile!.role === 'admin' || req.profile!.role === 'worker';
  const targetClientId =
    isStaff && typeof req.body?.client_id === 'string' && req.body.client_id
      ? req.body.client_id
      : req.profile!.id;

  const vehicleType = req.body?.vehicle_type;
  const brand = typeof req.body?.brand === 'string' ? req.body.brand.trim() : '';
  const model = typeof req.body?.model === 'string' ? req.body.model.trim() : '';
  const plate = typeof req.body?.plate === 'string' ? req.body.plate.trim().toUpperCase() : '';
  const color = typeof req.body?.color === 'string' ? req.body.color.trim() : null;

  if (!['auto', 'moto', 'utilitario'].includes(vehicleType)) {
    return res.status(400).json({ error: 'Tipo de vehículo inválido.' });
  }
  if (!brand || !model || !plate) {
    return res.status(400).json({ error: 'Marca, modelo y patente son obligatorios.' });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('vehicles')
      .insert({
        client_id: targetClientId,
        vehicle_type: vehicleType,
        brand,
        model,
        plate,
        color: color || null,
      })
      .select('*, client:profiles!vehicles_client_id_fkey(id, full_name, email, phone)')
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Ese cliente ya tiene un vehículo registrado con esa patente.' });
      }
      return res.status(400).json({ error: 'No se pudo registrar el vehículo.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'vehicle_created',
      entityType: 'vehicle',
      entityId: data.id,
      metadata: { plate, client_id: targetClientId },
    });

    return res.status(201).json({ vehicle: data });
  } catch {
    return res.status(500).json({ error: 'Error interno al guardar el vehículo.' });
  }
});

router.delete('/:id', async (req: AuthenticatedRequest, res) => {
  const vehicleId = req.params.id;
  try {
    const supabase = getSupabaseAdmin();
    const { data: existing } = await supabase
      .from('vehicles')
      .select('id, client_id, plate')
      .eq('id', vehicleId)
      .maybeSingle();

    if (!existing) {
      return res.status(404).json({ error: 'Vehículo no encontrado.' });
    }

    const canDelete = req.profile!.role === 'admin' || existing.client_id === req.profile!.id;
    if (!canDelete) {
      return res.status(403).json({ error: 'No tenés permiso para eliminar este vehículo.' });
    }

    const { error } = await supabase.from('vehicles').delete().eq('id', vehicleId);
    if (error) {
      return res.status(409).json({
        error: 'No se puede eliminar este vehículo porque tiene turnos asociados en el historial.',
      });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'vehicle_deleted',
      entityType: 'vehicle',
      entityId: vehicleId,
      metadata: { plate: existing.plate },
    });

    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Error al eliminar el vehículo.' });
  }
});

export default router;
