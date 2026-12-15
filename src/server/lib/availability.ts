import type { AvailabilitySlot } from '../../types.ts';
import { getSupabaseAdmin } from '../supabase.ts';

function parseDateParts(dateStr: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function parseTimeParts(timeStr: string) {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(timeStr);
  if (!match) return null;
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

export function getDayOfWeekFromDateStr(dateStr: string): number {
  const parts = parseDateParts(dateStr);
  if (!parts) throw new Error('Formato de fecha inválido (esperado YYYY-MM-DD)');
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0)).getUTCDay();
}

function getZonedOffsetMs(utcMs: number, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = Number(p.value);
    }
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second, 0);
  return asUtc - utcMs;
}

export function zonedDateTimeToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const d = parseDateParts(dateStr);
  const t = parseTimeParts(timeStr);
  if (!d || !t) {
    throw new Error('Fecha u hora inválida');
  }
  const utcGuess = Date.UTC(d.year, d.month - 1, d.day, t.hour, t.minute, 0, 0);
  const offset1 = getZonedOffsetMs(utcGuess, timeZone);
  const adjusted1 = utcGuess - offset1;
  const offset2 = getZonedOffsetMs(adjusted1, timeZone);
  return new Date(utcGuess - offset2);
}

export function formatTimeInZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function getTodayDateStrInZone(timeZone: string): string {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return dtf.format(new Date());
}

export async function computeAvailableSlots(params: {
  dateStr: string;
  serviceId: string;
}): Promise<{
  slots: AvailabilitySlot[];
  closedReason?: string;
  timezone: string;
}> {
  const { dateStr, serviceId } = params;
  const parsedDate = parseDateParts(dateStr);
  if (!parsedDate) {
    throw new Error('La fecha debe tener formato YYYY-MM-DD.');
  }

  const supabase = getSupabaseAdmin();

  const [settingsRes, serviceRes] = await Promise.all([
    supabase.from('business_settings').select('*').eq('id', 1).single(),
    supabase.from('services').select('*').eq('id', serviceId).single(),
  ]);

  if (settingsRes.error || !settingsRes.data) {
    throw new Error('No se pudo obtener la configuración del negocio.');
  }
  if (serviceRes.error || !serviceRes.data) {
    throw new Error('El servicio seleccionado no existe.');
  }
  if (!serviceRes.data.is_active) {
    throw new Error('El servicio seleccionado no está disponible actualmente.');
  }

  const settings = settingsRes.data;
  const service = serviceRes.data;
  const timezone = settings.timezone || 'America/Argentina/Buenos_Aires';
  const dayOfWeek = getDayOfWeekFromDateStr(dateStr);

  const { data: hourRow, error: hourErr } = await supabase
    .from('business_hours')
    .select('*')
    .eq('day_of_week', dayOfWeek)
    .single();

  if (hourErr || !hourRow || !hourRow.is_open || !hourRow.open_time || !hourRow.close_time) {
    return {
      slots: [],
      closedReason: 'El lavadero no tiene horario de atención configurado o permanece cerrado en esta fecha.',
      timezone,
    };
  }

  const openUtc = zonedDateTimeToUtc(dateStr, hourRow.open_time, timezone);
  const closeUtc = zonedDateTimeToUtc(dateStr, hourRow.close_time, timezone);
  const durationMs = service.duration_minutes * 60 * 1000;
  const stepMs = (settings.slot_step_minutes || 30) * 60 * 1000;
  const baysCount = settings.wash_bays_count || 1;
  const nowMs = Date.now();

  const { data: existingBookings, error: bookingsErr } = await supabase
    .from('bookings')
    .select('bay_number, start_at, end_at, status')
    .neq('status', 'cancelled')
    .lt('start_at', closeUtc.toISOString())
    .gt('end_at', openUtc.toISOString());

  if (bookingsErr) {
    throw new Error('No se pudo consultar la agenda existente.');
  }

  const activeBookings = (existingBookings || []).map((b) => ({
    bayNumber: b.bay_number as number,
    startMs: new Date(b.start_at).getTime(),
    endMs: new Date(b.end_at).getTime(),
  }));

  const slots: AvailabilitySlot[] = [];

  for (let cursor = openUtc.getTime(); cursor + durationMs <= closeUtc.getTime(); cursor += stepMs) {
    const slotEnd = cursor + durationMs;
    if (cursor <= nowMs + 5 * 60 * 1000) {
      continue;
    }

    let freeBay: number | null = null;
    for (let bay = 1; bay <= baysCount; bay++) {
      const hasOverlap = activeBookings.some(
        (b) => b.bayNumber === bay && b.startMs < slotEnd && b.endMs > cursor
      );
      if (!hasOverlap) {
        freeBay = bay;
        break;
      }
    }

    if (freeBay !== null) {
      const startDate = new Date(cursor);
      const endDate = new Date(slotEnd);
      slots.push({
        start_at: startDate.toISOString(),
        end_at: endDate.toISOString(),
        label: formatTimeInZone(startDate, timezone),
        bay_number: freeBay,
      });
    }
  }

  return { slots, timezone };
}
