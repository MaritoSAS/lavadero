import { Router } from 'express';
import { recordAuditLog } from '../lib/audit.ts';
import { computeAvailableSlots } from '../lib/availability.ts';
import { AuthenticatedRequest, requireAuth, requireRole } from '../middleware/auth.ts';
import { getSupabaseAdmin } from '../supabase.ts';
import type { BookingStatus } from '../../types.ts';

const router = Router();

router.use(requireAuth);

const BOOKING_SELECT = `
  *,
  client:profiles!bookings_client_id_fkey(id, full_name, email, phone),
  vehicle:vehicles!bookings_vehicle_id_fkey(id, vehicle_type, brand, model, plate, color),
  service:services!bookings_service_id_fkey(id, name, category, duration_minutes, price),
  worker:profiles!bookings_assigned_worker_id_fkey(id, full_name, email)
`;

router.get('/', async (req: AuthenticatedRequest, res) => {
  try {
    const supabase = getSupabaseAdmin();
    const isStaff = req.profile!.role === 'admin' || req.profile!.role === 'worker';
    const status = typeof req.query.status === 'string' ? req.query.status : '';

    let query = supabase
      .from('bookings')
      .select(BOOKING_SELECT)
      .order('start_at', { ascending: false })
      .limit(200);

    if (!isStaff) {
      query = query.eq('client_id', req.profile!.id);
    }
    if (status && ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled'].includes(status)) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ error: 'No se pudieron obtener las reservas.' });
    }
    return res.json({ bookings: data ?? [] });
  } catch {
    return res.status(500).json({ error: 'Error al consultar reservas.' });
  }
});

router.post('/', async (req: AuthenticatedRequest, res) => {
  const isStaff = req.profile!.role === 'admin' || req.profile!.role === 'worker';
  const clientId =
    isStaff && typeof req.body?.client_id === 'string' && req.body.client_id
      ? req.body.client_id
      : req.profile!.id;

  const serviceId = typeof req.body?.service_id === 'string' ? req.body.service_id : '';
  const vehicleId = typeof req.body?.vehicle_id === 'string' ? req.body.vehicle_id : '';
  const startAtStr = typeof req.body?.start_at === 'string' ? req.body.start_at : '';
  const dateStr = typeof req.body?.date === 'string' ? req.body.date : '';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : null;

  if (!serviceId || !vehicleId || !startAtStr || !dateStr) {
    return res.status(400).json({ error: 'Servicio, vehículo, fecha y horario son obligatorios.' });
  }

  try {
    const supabase = getSupabaseAdmin();

    const [serviceRes, vehicleRes] = await Promise.all([
      supabase.from('services').select('*').eq('id', serviceId).single(),
      supabase.from('vehicles').select('*').eq('id', vehicleId).single(),
    ]);

    if (serviceRes.error || !serviceRes.data || !serviceRes.data.is_active) {
      return res.status(400).json({ error: 'El servicio elegido no está disponible.' });
    }
    if (vehicleRes.error || !vehicleRes.data) {
      return res.status(400).json({ error: 'El vehículo seleccionado no existe.' });
    }
    if (vehicleRes.data.client_id !== clientId) {
      return res.status(403).json({ error: 'El vehículo no pertenece al cliente indicado.' });
    }

    const { slots, closedReason } = await computeAvailableSlots({ dateStr, serviceId });
    const targetMs = new Date(startAtStr).getTime();
    const matchedSlot = slots.find((s) => Math.abs(new Date(s.start_at).getTime() - targetMs) < 1000);

    if (!matchedSlot) {
      return res.status(409).json({
        error:
          closedReason ||
          'El horario seleccionado ya no está disponible. Elegí otro turno libre.',
      });
    }

    const { data: booking, error: insertErr } = await supabase
      .from('bookings')
      .insert({
        client_id: clientId,
        vehicle_id: vehicleId,
        service_id: serviceId,
        bay_number: matchedSlot.bay_number,
        start_at: matchedSlot.start_at,
        end_at: matchedSlot.end_at,
        status: 'pending',
        total_price: serviceRes.data.price,
        notes: notes || null,
      })
      .select(BOOKING_SELECT)
      .single();

    if (insertErr) {
      if (insertErr.code === '23P01') {
        return res.status(409).json({
          error: 'Ese horario acaba de ser reservado. Por favor elegí otra franja disponible.',
        });
      }
      return res.status(400).json({ error: 'No se pudo confirmar la reserva.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'booking_created',
      entityType: 'booking',
      entityId: booking.id,
      metadata: {
        client_id: clientId,
        service_id: serviceId,
        start_at: matchedSlot.start_at,
        bay_number: matchedSlot.bay_number,
      },
    });

    return res.status(201).json({ booking });
  } catch (err) {
    console.error('Create booking error:', err);
    return res.status(500).json({ error: 'Error interno al crear la reserva.' });
  }
});

router.patch('/:id/status', async (req: AuthenticatedRequest, res) => {
  const bookingId = req.params.id;
  const nextStatus = req.body?.status as BookingStatus;

  if (!['pending', 'confirmed', 'in_progress', 'completed', 'cancelled'].includes(nextStatus)) {
    return res.status(400).json({ error: 'Estado de turno inválido.' });
  }

  try {
    const supabase = getSupabaseAdmin();
    const { data: existing, error: fetchErr } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .single();

    if (fetchErr || !existing) {
      return res.status(404).json({ error: 'Turno no encontrado.' });
    }

    const isStaff = req.profile!.role === 'admin' || req.profile!.role === 'worker';
    if (!isStaff) {
      if (existing.client_id !== req.profile!.id) {
        return res.status(403).json({ error: 'No podés modificar turnos de otro cliente.' });
      }
      if (nextStatus !== 'cancelled' || !['pending', 'confirmed'].includes(existing.status)) {
        return res.status(403).json({
          error: 'Solo podés cancelar turnos que estén pendientes o confirmados.',
        });
      }
    }

    const { data: updated, error: updateErr } = await supabase
      .from('bookings')
      .update({ status: nextStatus })
      .eq('id', bookingId)
      .select(BOOKING_SELECT)
      .single();

    if (updateErr) {
      if (updateErr.code === '23P01') {
        return res.status(409).json({
          error: 'No se puede reactivar el turno porque ya existe otra reserva en ese horario.',
        });
      }
      return res.status(400).json({ error: 'No se pudo actualizar el estado del turno.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'booking_status_changed',
      entityType: 'booking',
      entityId: bookingId,
      metadata: { from: existing.status, to: nextStatus },
    });

    return res.json({ booking: updated });
  } catch {
    return res.status(500).json({ error: 'Error al actualizar el turno.' });
  }
});

router.patch('/:id/assign', requireRole(['admin', 'worker']), async (req: AuthenticatedRequest, res) => {
  const bookingId = req.params.id;
  const workerId = typeof req.body?.assigned_worker_id === 'string' && req.body.assigned_worker_id
    ? req.body.assigned_worker_id
    : null;

  try {
    const supabase = getSupabaseAdmin();

    if (workerId) {
      const { data: worker } = await supabase
        .from('profiles')
        .select('id, role, is_active')
        .eq('id', workerId)
        .single();

      if (!worker || !worker.is_active || !['admin', 'worker'].includes(worker.role)) {
        return res.status(400).json({ error: 'El trabajador seleccionado no es válido.' });
      }
    }

    const { data: updated, error } = await supabase
      .from('bookings')
      .update({ assigned_worker_id: workerId })
      .eq('id', bookingId)
      .select(BOOKING_SELECT)
      .single();

    if (error || !updated) {
      return res.status(400).json({ error: 'No se pudo asignar el trabajador.' });
    }

    await recordAuditLog({
      actorId: req.profile!.id,
      action: 'booking_worker_assigned',
      entityType: 'booking',
      entityId: bookingId,
      metadata: { assigned_worker_id: workerId },
    });

    return res.json({ booking: updated });
  } catch {
    return res.status(500).json({ error: 'Error al asignar trabajador.' });
  }
});

export default router;
