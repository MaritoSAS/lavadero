import type { BookingStatus, ServiceCategory, UserRole, VehicleType } from '../types.ts';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      'El servidor backend todavía está iniciando o no respondió en formato JSON.',
      response.status || 503,
      'INVALID_RESPONSE'
    );
  }

  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new ApiError(
      'No se pudo interpretar la respuesta del servidor.',
      response.status || 500,
      'INVALID_JSON'
    );
  }

  if (!response.ok) {
    throw new ApiError(
      (typeof data?.error === 'string' && data.error) ||
        'Ocurrió un error al comunicarse con el servidor.',
      response.status,
      typeof data?.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const DAY_NAMES: Record<number, string> = {
  0: 'Domingo',
  1: 'Lunes',
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  5: 'Viernes',
  6: 'Sábado',
};

export const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  auto: 'Autos',
  tapizado: 'Tapizados',
  moto: 'Motos',
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  auto: 'Auto',
  moto: 'Moto',
  utilitario: 'Utilitario',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrador',
  worker: 'Trabajador',
  client: 'Cliente',
};

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmado',
  in_progress: 'En lavado',
  completed: 'Completado',
  cancelled: 'Cancelado',
};

export function formatPrice(price: number | null | undefined): string {
  if (price === null || price === undefined) return 'A definir';
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(price));
}

export function formatDateTime(iso: string, timeZone = 'America/Argentina/Buenos_Aires'): string {
  try {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatTimeOnly(iso: string, timeZone = 'America/Argentina/Buenos_Aires'): string {
  try {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function getTodayInputDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
