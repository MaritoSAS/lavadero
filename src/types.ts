export type UserRole = 'admin' | 'worker' | 'client';

export type VehicleType = 'auto' | 'moto' | 'utilitario';

export type ServiceCategory = 'auto' | 'tapizado' | 'moto';

export type BookingStatus = 'pending' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  role: UserRole;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Vehicle {
  id: string;
  client_id: string;
  vehicle_type: VehicleType;
  brand: string;
  model: string;
  plate: string;
  color: string | null;
  created_at: string;
  client?: Pick<Profile, 'id' | 'full_name' | 'email' | 'phone'>;
}

export interface Service {
  id: string;
  name: string;
  category: ServiceCategory;
  description: string | null;
  duration_minutes: number;
  price: number | null;
  is_active: boolean;
  created_at?: string;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  wash_bays_count: number;
  slot_step_minutes: number;
  timezone: string;
  logo_url: string | null;
  primary_color: string;
}

export interface BusinessHour {
  day_of_week: number;
  is_open: boolean;
  open_time: string | null;
  close_time: string | null;
}

export interface Booking {
  id: string;
  client_id: string;
  vehicle_id: string;
  service_id: string;
  assigned_worker_id: string | null;
  bay_number: number;
  start_at: string;
  end_at: string;
  status: BookingStatus;
  total_price: number | null;
  notes: string | null;
  created_at: string;
  client?: Pick<Profile, 'id' | 'full_name' | 'email' | 'phone'>;
  vehicle?: Pick<Vehicle, 'id' | 'vehicle_type' | 'brand' | 'model' | 'plate' | 'color'>;
  service?: Pick<Service, 'id' | 'name' | 'category' | 'duration_minutes' | 'price'>;
  worker?: Pick<Profile, 'id' | 'full_name' | 'email'> | null;
}

export interface AvailabilitySlot {
  start_at: string;
  end_at: string;
  label: string;
  bay_number: number;
}

export interface AuditLog {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  actor?: Pick<Profile, 'id' | 'full_name' | 'email' | 'role'> | null;
}

export interface HealthStatus {
  ok: boolean;
  supabaseConfigured: boolean;
  schemaInitialized: boolean;
  missingEnvVars: string[];
  message?: string;
}

export interface AdminDashboardData {
  todayBookingsCount: number;
  pendingCount: number;
  inProgressCount: number;
  completedTodayCount: number;
  clientsCount: number;
  activeServicesCount: number;
  todayBookings: Booking[];
  recentAuditLogs: AuditLog[];
}

export interface ClientSummary extends Profile {
  vehicles_count: number;
  bookings_count: number;
  last_booking_at: string | null;
}
