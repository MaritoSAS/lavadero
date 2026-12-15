import {
  Calendar,
  Car,
  CheckCircle2,
  ClipboardList,
  Droplets,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Settings,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  apiFetch,
  CATEGORY_LABELS,
  DAY_NAMES,
  formatDateTime,
  formatPrice,
  formatTimeOnly,
  getTodayInputDate,
  ROLE_LABELS,
  VEHICLE_TYPE_LABELS,
} from '../lib/api.ts';
import type {
  AdminDashboardData,
  AvailabilitySlot,
  Booking,
  BookingStatus,
  BusinessHour,
  BusinessSettings,
  ClientSummary,
  Profile,
  Service,
  ServiceCategory,
  Vehicle,
  VehicleType,
} from '../types.ts';
import { StatusLabel } from './StatusLabel.tsx';

interface AdminDashboardProps {
  user: Profile;
  settings: BusinessSettings;
  onSettingsUpdated: (next: BusinessSettings) => void;
  onLogout: () => void;
}

type ModuleId =
  | 'dashboard'
  | 'bookings'
  | 'orders'
  | 'clients'
  | 'vehicles'
  | 'services'
  | 'team'
  | 'settings';

export function AdminDashboard({
  user,
  settings,
  onSettingsUpdated,
  onLogout,
}: AdminDashboardProps) {
  const isAdmin = user.role === 'admin';
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [workers, setWorkers] = useState<Profile[]>([]);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [bookingFilter, setBookingFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Quick booking modal/panel for staff
  const [showNewBooking, setShowNewBooking] = useState(false);
  const [nbClientId, setNbClientId] = useState('');
  const [nbVehicleId, setNbVehicleId] = useState('');
  const [nbServiceId, setNbServiceId] = useState('');
  const [nbDate, setNbDate] = useState(getTodayInputDate());
  const [nbSlots, setNbSlots] = useState<AvailabilitySlot[]>([]);
  const [nbSlot, setNbSlot] = useState<AvailabilitySlot | null>(null);
  const [nbClosedReason, setNbClosedReason] = useState<string | null>(null);

  // New client form
  const [ncName, setNcName] = useState('');
  const [ncEmail, setNcEmail] = useState('');
  const [ncPhone, setNcPhone] = useState('');

  // New vehicle form
  const [nvClientId, setNvClientId] = useState('');
  const [nvType, setNvType] = useState<VehicleType>('auto');
  const [nvBrand, setNvBrand] = useState('');
  const [nvModel, setNvModel] = useState('');
  const [nvPlate, setNvPlate] = useState('');

  // New service form
  const [nsName, setNsName] = useState('');
  const [nsCategory, setNsCategory] = useState<ServiceCategory>('auto');
  const [nsDuration, setNsDuration] = useState('60');
  const [nsPrice, setNsPrice] = useState('');

  // New worker form
  const [nwName, setNwName] = useState('');
  const [nwEmail, setNwEmail] = useState('');
  const [nwPhone, setNwPhone] = useState('');
  const [nwPassword, setNwPassword] = useState('');
  const [nwRole, setNwRole] = useState<'worker' | 'admin'>('worker');

  // Settings form state
  const [cfgName, setCfgName] = useState(settings.business_name);
  const [cfgBays, setCfgBays] = useState(String(settings.wash_bays_count));
  const [cfgStep, setCfgStep] = useState(String(settings.slot_step_minutes));
  const [cfgColor, setCfgColor] = useState(settings.primary_color);
  const [cfgLogo, setCfgLogo] = useState(settings.logo_url || '');
  const [cfgTz, setCfgTz] = useState(settings.timezone);

  useEffect(() => {
    setCfgName(settings.business_name);
    setCfgBays(String(settings.wash_bays_count));
    setCfgStep(String(settings.slot_step_minutes));
    setCfgColor(settings.primary_color);
    setCfgLogo(settings.logo_url || '');
    setCfgTz(settings.timezone);
  }, [settings]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, bookRes, cliRes, vehRes, srvRes, wrkRes, hrsRes] = await Promise.all([
        apiFetch<AdminDashboardData>('/api/admin/dashboard'),
        apiFetch<{ bookings: Booking[] }>('/api/bookings'),
        apiFetch<{ clients: ClientSummary[] }>('/api/admin/clients'),
        apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
        apiFetch<{ services: Service[] }>('/api/services'),
        apiFetch<{ workers: Profile[] }>('/api/admin/workers'),
        apiFetch<{ hours: BusinessHour[] }>('/api/hours'),
      ]);
      setDashboard(dashRes);
      setBookings(bookRes.bookings);
      setClients(cliRes.clients);
      setVehicles(vehRes.vehicles);
      setServices(srvRes.services);
      setWorkers(wrkRes.workers);
      setHours(
        hrsRes.hours.length === 7
          ? hrsRes.hours
          : [0, 1, 2, 3, 4, 5, 6].map((d) => ({
              day_of_week: d,
              is_open: false,
              open_time: null,
              close_time: null,
            }))
      );
      if (!nbServiceId && srvRes.services.length > 0) {
        setNbServiceId(srvRes.services[0].id);
      }
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Error al cargar el panel operativo.',
      });
    } finally {
      setLoading(false);
    }
  }, [nbServiceId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!showNewBooking || !nbDate || !nbServiceId) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ slots: AvailabilitySlot[]; closedReason?: string }>(
          `/api/availability?date=${encodeURIComponent(nbDate)}&serviceId=${encodeURIComponent(nbServiceId)}`
        );
        if (!active) return;
        setNbSlots(res.slots);
        setNbClosedReason(res.closedReason || null);
        setNbSlot(null);
      } catch (err) {
        if (!active) return;
        setNbSlots([]);
        setNbClosedReason(err instanceof ApiError ? err.message : 'Sin disponibilidad.');
      }
    })();
    return () => {
      active = false;
    };
  }, [showNewBooking, nbDate, nbServiceId]);

  const navItems: { id: ModuleId; label: string; icon: typeof LayoutDashboard; adminOnly?: boolean }[] = [
    { id: 'dashboard', label: 'Inicio', icon: LayoutDashboard },
    { id: 'bookings', label: 'Agenda y reservas', icon: Calendar },
    { id: 'orders', label: 'Órdenes de trabajo', icon: ClipboardList },
    { id: 'clients', label: 'Clientes', icon: Users },
    { id: 'vehicles', label: 'Vehículos', icon: Car },
    { id: 'services', label: 'Servicios', icon: Wrench },
    { id: 'team', label: 'Usuarios y equipo', icon: UserCog, adminOnly: true },
    { id: 'settings', label: 'Configuración', icon: Settings, adminOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.adminOnly || isAdmin);

  const clientVehicles = useMemo(
    () => vehicles.filter((v) => v.client_id === nbClientId),
    [vehicles, nbClientId]
  );

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (bookingFilter !== 'all' && b.status !== bookingFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hay = `${b.client?.full_name || ''} ${b.vehicle?.plate || ''} ${b.service?.name || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [bookings, bookingFilter, searchTerm]);

  const activeWorkOrders = useMemo(
    () => bookings.filter((b) => ['pending', 'confirmed', 'in_progress'].includes(b.status)),
    [bookings]
  );

  const handleStatusChange = async (bookingId: string, status: BookingStatus) => {
    setBanner(null);
    try {
      const res = await apiFetch<{ booking: Booking }>(`/api/bookings/${bookingId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking : b)));
      setBanner({ type: 'ok', text: 'Estado del turno actualizado.' });
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo cambiar el estado.',
      });
    }
  };

  const handleAssignWorker = async (bookingId: string, workerId: string) => {
    setBanner(null);
    try {
      const res = await apiFetch<{ booking: Booking }>(`/api/bookings/${bookingId}/assign`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_worker_id: workerId || null }),
      });
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking : b)));
      setBanner({ type: 'ok', text: 'Trabajador asignado a la orden.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo asignar el trabajador.',
      });
    }
  };

  const handleCreateStaffBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!nbClientId || !nbVehicleId || !nbServiceId || !nbSlot) return;
    setBanner(null);
    try {
      const res = await apiFetch<{ booking: Booking }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          client_id: nbClientId,
          vehicle_id: nbVehicleId,
          service_id: nbServiceId,
          date: nbDate,
          start_at: nbSlot.start_at,
        }),
      });
      setBookings((prev) => [res.booking, ...prev]);
      setShowNewBooking(false);
      setNbSlot(null);
      setBanner({ type: 'ok', text: 'Reserva registrada desde mostrador.' });
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo registrar la reserva.',
      });
    }
  };

  const handleCreateClient = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<{ client: ClientSummary }>('/api/admin/clients', {
        method: 'POST',
        body: JSON.stringify({ full_name: ncName, email: ncEmail, phone: ncPhone }),
      });
      setClients((prev) => [res.client, ...prev]);
      setNcName('');
      setNcEmail('');
      setNcPhone('');
      setBanner({ type: 'ok', text: `Cliente ${res.client.full_name} registrado.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo registrar el cliente.',
      });
    }
  };

  const handleCreateVehicleForClient = async (e: FormEvent) => {
    e.preventDefault();
    if (!nvClientId) return;
    setBanner(null);
    try {
      const res = await apiFetch<{ vehicle: Vehicle }>('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          client_id: nvClientId,
          vehicle_type: nvType,
          brand: nvBrand,
          model: nvModel,
          plate: nvPlate,
        }),
      });
      setVehicles((prev) => [res.vehicle, ...prev]);
      setNvBrand('');
      setNvModel('');
      setNvPlate('');
      setBanner({ type: 'ok', text: `Vehículo ${res.vehicle.plate} guardado.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo registrar el vehículo.',
      });
    }
  };

  const handleUpdateService = async (
    serviceId: string,
    patch: { price?: number | null; duration_minutes?: number; is_active?: boolean }
  ) => {
    setBanner(null);
    try {
      const res = await apiFetch<{ service: Service }>(`/api/admin/services/${serviceId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setServices((prev) => prev.map((s) => (s.id === serviceId ? res.service : s)));
      setBanner({ type: 'ok', text: `Servicio "${res.service.name}" actualizado.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo actualizar el servicio.',
      });
    }
  };

  const handleCreateService = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<{ service: Service }>('/api/admin/services', {
        method: 'POST',
        body: JSON.stringify({
          name: nsName,
          category: nsCategory,
          duration_minutes: Number(nsDuration),
          price: nsPrice === '' ? null : Number(nsPrice),
        }),
      });
      setServices((prev) => [...prev, res.service]);
      setNsName('');
      setNsPrice('');
      setBanner({ type: 'ok', text: `Servicio "${res.service.name}" creado.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo crear el servicio.',
      });
    }
  };

  const handleCreateWorker = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<{ worker: Profile }>('/api/admin/workers', {
        method: 'POST',
        body: JSON.stringify({
          full_name: nwName,
          email: nwEmail,
          phone: nwPhone,
          password: nwPassword,
          role: nwRole,
        }),
      });
      setWorkers((prev) => [...prev, res.worker]);
      setNwName('');
      setNwEmail('');
      setNwPhone('');
      setNwPassword('');
      setBanner({ type: 'ok', text: `Usuario ${res.worker.full_name} creado.` });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo crear el trabajador.',
      });
    }
  };

  const handleToggleWorkerActive = async (worker: Profile) => {
    setBanner(null);
    try {
      const res = await apiFetch<{ worker: Profile }>(`/api/admin/workers/${worker.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !worker.is_active }),
      });
      setWorkers((prev) => prev.map((w) => (w.id === worker.id ? res.worker : w)));
      setBanner({ type: 'ok', text: 'Estado del usuario actualizado.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo actualizar el usuario.',
      });
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<{ settings: BusinessSettings }>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          business_name: cfgName,
          wash_bays_count: Number(cfgBays),
          slot_step_minutes: Number(cfgStep),
          primary_color: cfgColor,
          logo_url: cfgLogo || null,
          timezone: cfgTz,
        }),
      });
      onSettingsUpdated(res.settings);
      setBanner({ type: 'ok', text: 'Configuración general guardada.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo guardar la configuración.',
      });
    }
  };

  const handleSaveHours = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await apiFetch<{ hours: BusinessHour[] }>('/api/admin/hours', {
        method: 'PUT',
        body: JSON.stringify({ hours }),
      });
      setHours(res.hours);
      setBanner({ type: 'ok', text: 'Horarios semanales actualizados.' });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudieron guardar los horarios.',
      });
    }
  };

  const currentModuleTitle = navItems.find((n) => n.id === activeModule)?.label || 'Inicio';

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 flex w-72 flex-col border-r border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4">
              <span className="font-display text-lg font-bold text-slate-900">
                {settings.business_name}
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveModule(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-200 px-5 py-4">
          {settings.logo_url ? (
            <img
              src={settings.logo_url}
              alt={settings.business_name}
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg object-cover border border-slate-200"
            />
          ) : (
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
              style={{ backgroundColor: settings.primary_color }}
            >
              <Droplets className="h-4 w-4" />
            </div>
          )}
          <span className="truncate font-display text-lg font-bold text-slate-900">
            {settings.business_name}
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                  active ? 'text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
                style={active ? { backgroundColor: settings.primary_color } : undefined}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500">
          <p className="font-medium text-slate-900 truncate">{user.full_name}</p>
          <p className="mt-0.5">{ROLE_LABELS[user.role]}</p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <header className="border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú"
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                <p className="text-xs text-slate-500 truncate">
                  {settings.business_name} / {currentModuleTitle}
                </p>
                <h1 className="truncate font-display text-lg font-bold text-slate-900">
                  {currentModuleTitle}
                </h1>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-4 w-4" />
              <span>Salir</span>
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
          {banner && (
            <div
              role="status"
              className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
                banner.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {banner.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
              <span>{banner.text}</span>
            </div>
          )}

          {loading && !dashboard ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">
              Cargando datos operativos desde PostgreSQL...
            </div>
          ) : null}

          {/* MODULE 1: DASHBOARD */}
          {activeModule === 'dashboard' && dashboard && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">Turnos hoy</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {dashboard.todayBookingsCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">Pendientes</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                    {dashboard.pendingCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">En lavado</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-sky-700 tabular-nums">
                    {dashboard.inProgressCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">Clientes registrados</p>
                  <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                    {dashboard.clientsCount}
                  </p>
                </div>
              </div>

              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                    <h2 className="font-semibold text-slate-900">Agenda del día</h2>
                    <button
                      type="button"
                      onClick={() => setActiveModule('bookings')}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Ver toda la agenda
                    </button>
                  </div>
                  {dashboard.todayBookings.length === 0 ? (
                    <div className="p-6 text-sm text-slate-500">
                      No hay turnos programados para hoy todavía.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {dashboard.todayBookings.map((b) => (
                        <div
                          key={b.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                        >
                          <div>
                            <div className="text-xs text-slate-500 font-mono tabular-nums">
                              {formatTimeOnly(b.start_at, settings.timezone)} · Boca #{b.bay_number}
                            </div>
                            <p className="text-sm font-semibold text-slate-900">
                              {b.client?.full_name} — {b.service?.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {b.vehicle?.brand} {b.vehicle?.model} ({b.vehicle?.plate})
                            </p>
                          </div>
                          <StatusLabel status={b.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-200 px-5 py-3.5">
                    <h2 className="font-semibold text-slate-900">Historial reciente</h2>
                  </div>
                  {dashboard.recentAuditLogs.length === 0 ? (
                    <div className="p-6 text-sm text-slate-500">Sin operaciones registradas.</div>
                  ) : (
                    <div className="divide-y divide-slate-200">
                      {dashboard.recentAuditLogs.map((log) => (
                        <div key={log.id} className="px-5 py-3 text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-800">{log.action}</span>
                            <span className="font-mono text-xs text-slate-400 tabular-nums">
                              {formatDateTime(log.created_at, settings.timezone)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500">
                            {log.actor?.full_name || 'Sistema'} · {log.entity_type}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* MODULE 2: BOOKINGS */}
          {activeModule === 'bookings' && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar cliente o patente..."
                      className="min-h-10 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm"
                    />
                  </div>
                  <select
                    value={bookingFilter}
                    onChange={(e) => setBookingFilter(e.target.value)}
                    className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="all">Todos los estados</option>
                    <option value="pending">Pendiente</option>
                    <option value="confirmed">Confirmado</option>
                    <option value="in_progress">En lavado</option>
                    <option value="completed">Completado</option>
                    <option value="cancelled">Cancelado</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewBooking((v) => !v)}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold text-white whitespace-nowrap"
                  style={{ backgroundColor: settings.primary_color }}
                >
                  <Plus className="h-4 w-4" />
                  <span>{showNewBooking ? 'Cerrar formulario' : 'Nueva reserva'}</span>
                </button>
              </div>

              {showNewBooking && (
                <form
                  onSubmit={handleCreateStaffBooking}
                  className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
                >
                  <h2 className="font-semibold text-slate-900">Registrar turno en mostrador</h2>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <select
                      required
                      value={nbClientId}
                      onChange={(e) => {
                        setNbClientId(e.target.value);
                        setNbVehicleId('');
                      }}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">Seleccionar cliente...</option>
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.email})
                        </option>
                      ))}
                    </select>

                    <select
                      required
                      value={nbVehicleId}
                      onChange={(e) => setNbVehicleId(e.target.value)}
                      disabled={!nbClientId}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                    >
                      <option value="">
                        {clientVehicles.length === 0
                          ? 'Sin vehículos cargados'
                          : 'Seleccionar vehículo...'}
                      </option>
                      {clientVehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} — {v.brand} {v.model}
                        </option>
                      ))}
                    </select>

                    <select
                      required
                      value={nbServiceId}
                      onChange={(e) => setNbServiceId(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      {services
                        .filter((s) => s.is_active)
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.duration_minutes} min)
                          </option>
                        ))}
                    </select>

                    <input
                      type="date"
                      required
                      min={getTodayInputDate()}
                      value={nbDate}
                      onChange={(e) => setNbDate(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>

                  {nbClosedReason ? (
                    <p className="text-sm text-slate-600">{nbClosedReason}</p>
                  ) : nbSlots.length === 0 ? (
                    <p className="text-sm text-slate-600">Sin franjas disponibles en esa fecha.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {nbSlots.map((s) => (
                        <button
                          key={s.start_at}
                          type="button"
                          onClick={() => setNbSlot(s)}
                          className={`min-h-10 rounded-lg border px-3 py-1.5 font-mono text-sm tabular-nums ${
                            nbSlot?.start_at === s.start_at
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-300 bg-white text-slate-800'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={!nbClientId || !nbVehicleId || !nbSlot}
                      className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white disabled:opacity-50"
                      style={{ backgroundColor: settings.primary_color }}
                    >
                      Confirmar turno
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Fecha y hora</th>
                      <th className="px-4 py-3">Cliente</th>
                      <th className="px-4 py-3">Vehículo</th>
                      <th className="px-4 py-3">Servicio</th>
                      <th className="px-4 py-3">Estado</th>
                      <th className="px-4 py-3 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredBookings.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          No hay reservas que coincidan con el filtro.
                        </td>
                      </tr>
                    ) : (
                      filteredBookings.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50/60">
                          <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                            {formatDateTime(b.start_at, settings.timezone)}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{b.client?.full_name}</p>
                            <p className="text-xs text-slate-500">{b.client?.phone || b.client?.email}</p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-slate-900">
                              {b.vehicle?.brand} {b.vehicle?.model}
                            </p>
                            <p className="font-mono text-xs text-slate-500">{b.vehicle?.plate}</p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-slate-900">{b.service?.name}</p>
                            <p className="font-mono text-xs text-slate-500 tabular-nums">
                              {formatPrice(b.total_price)}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <StatusLabel status={b.status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {b.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(b.id, 'confirmed')}
                                  className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100"
                                >
                                  Confirmar
                                </button>
                              )}
                              {(b.status === 'pending' || b.status === 'confirmed') && (
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(b.id, 'in_progress')}
                                  className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100"
                                >
                                  Iniciar
                                </button>
                              )}
                              {b.status === 'in_progress' && (
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(b.id, 'completed')}
                                  className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                                >
                                  Finalizar
                                </button>
                              )}
                              {b.status !== 'completed' && b.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => handleStatusChange(b.id, 'cancelled')}
                                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                                >
                                  Cancelar
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULE 3: WORK ORDERS */}
          {activeModule === 'orders' && (
            <div className="space-y-4">
              {activeWorkOrders.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                  No hay órdenes de trabajo pendientes o en proceso en este momento.
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {activeWorkOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs text-slate-500 tabular-nums">
                            {formatDateTime(order.start_at, settings.timezone)} · Boca #
                            {order.bay_number}
                          </p>
                          <h3 className="mt-1 text-base font-bold text-slate-900">
                            {order.service?.name}
                          </h3>
                          <p className="text-sm text-slate-600">
                            {order.vehicle?.brand} {order.vehicle?.model} ·{' '}
                            <span className="font-mono font-semibold">{order.vehicle?.plate}</span>
                          </p>
                          <p className="mt-1 text-xs text-slate-500">
                            Cliente: {order.client?.full_name}
                          </p>
                        </div>
                        <StatusLabel status={order.status} />
                      </div>

                      <div className="space-y-3 border-t border-slate-100 pt-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-600">
                            Trabajador asignado
                          </label>
                          <select
                            value={order.assigned_worker_id || ''}
                            onChange={(e) => handleAssignWorker(order.id, e.target.value)}
                            className="mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                          >
                            <option value="">Sin asignar</option>
                            {workers
                              .filter((w) => w.is_active)
                              .map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.full_name} ({ROLE_LABELS[w.role]})
                                </option>
                              ))}
                          </select>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {order.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order.id, 'confirmed')}
                              className="min-h-10 flex-1 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                            >
                              Confirmar ingreso
                            </button>
                          )}
                          {(order.status === 'pending' || order.status === 'confirmed') && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order.id, 'in_progress')}
                              className="min-h-10 flex-1 rounded-lg bg-sky-600 px-3 text-xs font-semibold text-white hover:bg-sky-700"
                            >
                              Iniciar lavado
                            </button>
                          )}
                          {order.status === 'in_progress' && (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(order.id, 'completed')}
                              className="min-h-10 flex-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Marcar completado
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MODULE 4: CLIENTS */}
          {activeModule === 'clients' && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateClient}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <h2 className="font-semibold text-slate-900">Registrar cliente</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  El sistema evita duplicados validando correo electrónico y teléfono únicos.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    required
                    placeholder="Nombre completo"
                    value={ncName}
                    onChange={(e) => setNcName(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Correo electrónico"
                    value={ncEmail}
                    onChange={(e) => setNcEmail(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="Teléfono / WhatsApp"
                    value={ncPhone}
                    onChange={(e) => setNcPhone(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-11 rounded-lg px-4 text-sm font-semibold text-white"
                    style={{ backgroundColor: settings.primary_color }}
                  >
                    Agregar cliente
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Cliente</th>
                      <th className="px-4 py-3">Contacto</th>
                      <th className="px-4 py-3 text-right">Vehículos</th>
                      <th className="px-4 py-3 text-right">Turnos</th>
                      <th className="px-4 py-3">Última reserva</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {clients.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          Aún no hay clientes registrados.
                        </td>
                      </tr>
                    ) : (
                      clients.map((c) => (
                        <tr key={c.id}>
                          <td className="px-4 py-3 font-medium text-slate-900">{c.full_name}</td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <div>{c.email}</div>
                            {c.phone && <div className="font-mono">{c.phone}</div>}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {c.vehicles_count}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {c.bookings_count}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                            {c.last_booking_at
                              ? formatDateTime(c.last_booking_at, settings.timezone)
                              : 'Sin turnos'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULE 5: VEHICLES */}
          {activeModule === 'vehicles' && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateVehicleForClient}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <h2 className="font-semibold text-slate-900">Registrar vehículo para cliente</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-6">
                  <select
                    required
                    value={nvClientId}
                    onChange={(e) => setNvClientId(e.target.value)}
                    className="sm:col-span-2 min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="">Seleccionar cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.full_name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={nvType}
                    onChange={(e) => setNvType(e.target.value as VehicleType)}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="auto">Auto</option>
                    <option value="moto">Moto</option>
                    <option value="utilitario">Utilitario</option>
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="Marca"
                    value={nvBrand}
                    onChange={(e) => setNvBrand(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Modelo"
                    value={nvModel}
                    onChange={(e) => setNvModel(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Patente"
                    value={nvPlate}
                    onChange={(e) => setNvPlate(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm uppercase font-mono"
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white"
                    style={{ backgroundColor: settings.primary_color }}
                  >
                    Guardar vehículo
                  </button>
                </div>
              </form>

              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Patente</th>
                      <th className="px-4 py-3">Vehículo</th>
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Titular</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {vehicles.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                          No hay vehículos registrados.
                        </td>
                      </tr>
                    ) : (
                      vehicles.map((v) => (
                        <tr key={v.id}>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                            {v.plate}
                          </td>
                          <td className="px-4 py-3 text-slate-800">
                            {v.brand} {v.model}
                          </td>
                          <td className="px-4 py-3 text-slate-600">
                            {VEHICLE_TYPE_LABELS[v.vehicle_type]}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {v.client?.full_name || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MODULE 6: SERVICES */}
          {activeModule === 'services' && (
            <div className="space-y-6">
              {isAdmin && (
                <form
                  onSubmit={handleCreateService}
                  className="rounded-xl border border-slate-200 bg-white p-5"
                >
                  <h2 className="font-semibold text-slate-900">Agregar nuevo servicio</h2>
                  <div className="mt-4 grid gap-3 sm:grid-cols-5">
                    <input
                      type="text"
                      required
                      placeholder="Nombre del servicio"
                      value={nsName}
                      onChange={(e) => setNsName(e.target.value)}
                      className="sm:col-span-2 min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                    <select
                      value={nsCategory}
                      onChange={(e) => setNsCategory(e.target.value as ServiceCategory)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="auto">Autos</option>
                      <option value="tapizado">Tapizados</option>
                      <option value="moto">Motos</option>
                    </select>
                    <input
                      type="number"
                      required
                      min={5}
                      max={480}
                      placeholder="Minutos"
                      value={nsDuration}
                      onChange={(e) => setNsDuration(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      step="1"
                      placeholder="Precio (opcional)"
                      value={nsPrice}
                      onChange={(e) => setNsPrice(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>
                  <div className="mt-3 flex justify-end">
                    <button
                      type="submit"
                      className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white"
                      style={{ backgroundColor: settings.primary_color }}
                    >
                      Crear servicio
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {services.map((s) => (
                  <ServiceRowEditor
                    key={s.id}
                    service={s}
                    canEdit={isAdmin}
                    onSave={(patch) => handleUpdateService(s.id, patch)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* MODULE 7: TEAM */}
          {activeModule === 'team' && isAdmin && (
            <div className="space-y-6">
              <form
                onSubmit={handleCreateWorker}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <h2 className="font-semibold text-slate-900">Alta de trabajador o administrador</h2>
                <div className="mt-4 grid gap-3 sm:grid-cols-5">
                  <input
                    type="text"
                    required
                    placeholder="Nombre completo"
                    value={nwName}
                    onChange={(e) => setNwName(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Correo"
                    value={nwEmail}
                    onChange={(e) => setNwEmail(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="Teléfono"
                    value={nwPhone}
                    onChange={(e) => setNwPhone(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="Contraseña inicial"
                    value={nwPassword}
                    onChange={(e) => setNwPassword(e.target.value)}
                    className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <select
                    value={nwRole}
                    onChange={(e) => setNwRole(e.target.value as 'worker' | 'admin')}
                    className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="worker">Trabajador</option>
                    <option value="admin">Administrador</option>
                  </select>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white"
                    style={{ backgroundColor: settings.primary_color }}
                  >
                    Crear usuario
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {workers.map((w) => (
                  <div key={w.id} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <p className="font-semibold text-slate-900">{w.full_name}</p>
                      <p className="text-xs text-slate-500">
                        {ROLE_LABELS[w.role]} · {w.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={w.id === user.id}
                      onClick={() => handleToggleWorkerActive(w)}
                      className={`min-h-10 rounded-lg border px-3 text-xs font-medium disabled:opacity-50 ${
                        w.is_active
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-slate-100 text-slate-700'
                      }`}
                    >
                      {w.is_active ? 'Activo' : 'Inactivo'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MODULE 8: SETTINGS & HOURS */}
          {activeModule === 'settings' && isAdmin && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveSettings}
                className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
              >
                <h2 className="text-lg font-bold text-slate-900">Identidad y capacidad operativa</h2>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Nombre comercial
                    </label>
                    <input
                      type="text"
                      required
                      value={cfgName}
                      onChange={(e) => setCfgName(e.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Bocas de lavado simultáneas
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      required
                      value={cfgBays}
                      onChange={(e) => setCfgBays(e.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Intervalo entre turnos
                    </label>
                    <select
                      value={cfgStep}
                      onChange={(e) => setCfgStep(e.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-mono"
                    >
                      <option value="15">15 minutos</option>
                      <option value="20">20 minutos</option>
                      <option value="30">30 minutos</option>
                      <option value="60">60 minutos</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      Color principal
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        type="color"
                        value={cfgColor}
                        onChange={(e) => setCfgColor(e.target.value)}
                        className="h-11 w-14 rounded-lg border border-slate-300 bg-white p-1"
                      />
                      <input
                        type="text"
                        value={cfgColor}
                        onChange={(e) => setCfgColor(e.target.value)}
                        className="min-h-11 flex-1 rounded-lg border border-slate-300 px-3 font-mono text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">
                      URL del logotipo (opcional)
                    </label>
                    <input
                      type="url"
                      value={cfgLogo}
                      onChange={(e) => setCfgLogo(e.target.value)}
                      placeholder="https://..."
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700">Zona horaria</label>
                    <input
                      type="text"
                      value={cfgTz}
                      onChange={(e) => setCfgTz(e.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white"
                    style={{ backgroundColor: settings.primary_color }}
                  >
                    Guardar configuración
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleSaveHours}
                className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4"
              >
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Horarios semanales de atención</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Definí qué días abre el lavadero. Los días cerrados no permiten reservas online.
                  </p>
                </div>

                <div className="divide-y divide-slate-200">
                  {hours.map((h, idx) => (
                    <div
                      key={h.day_of_week}
                      className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <label className="flex items-center gap-3 min-w-40 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={h.is_open}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setHours((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      is_open: checked,
                                      open_time: checked ? row.open_time || '09:00' : null,
                                      close_time: checked ? row.close_time || '18:00' : null,
                                    }
                                  : row
                              )
                            );
                          }}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span className="font-medium text-slate-900">
                          {DAY_NAMES[h.day_of_week]}
                        </span>
                      </label>

                      {h.is_open ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="time"
                            value={h.open_time?.slice(0, 5) || '09:00'}
                            onChange={(e) =>
                              setHours((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, open_time: e.target.value } : row
                                )
                              )
                            }
                            className="min-h-10 rounded-lg border border-slate-300 px-3 font-mono text-sm"
                          />
                          <span className="text-slate-400">a</span>
                          <input
                            type="time"
                            value={h.close_time?.slice(0, 5) || '18:00'}
                            onChange={(e) =>
                              setHours((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, close_time: e.target.value } : row
                                )
                              )
                            }
                            className="min-h-10 rounded-lg border border-slate-300 px-3 font-mono text-sm"
                          />
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400">Cerrado</span>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white"
                    style={{ backgroundColor: settings.primary_color }}
                  >
                    Guardar horarios
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function ServiceRowEditor({
  service,
  canEdit,
  onSave,
}: {
  service: Service;
  canEdit: boolean;
  onSave: (patch: { price?: number | null; duration_minutes?: number; is_active?: boolean }) => void;
}) {
  const [price, setPrice] = useState(service.price === null ? '' : String(service.price));
  const [duration, setDuration] = useState(String(service.duration_minutes));

  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="text-xs text-slate-500">
          {CATEGORY_LABELS[service.category]} · {service.is_active ? 'Activo' : 'Pausado'}
        </div>
        <h3 className="font-semibold text-slate-900">{service.name}</h3>
        {service.description && <p className="text-xs text-slate-500">{service.description}</p>}
      </div>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={5}
              max={480}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="min-h-10 w-20 rounded-lg border border-slate-300 px-2.5 font-mono text-sm"
              aria-label="Duración en minutos"
            />
            <span className="text-xs text-slate-500">min</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="text-xs text-slate-500">$</span>
            <input
              type="number"
              min={0}
              placeholder="A definir"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="min-h-10 w-28 rounded-lg border border-slate-300 px-2.5 font-mono text-sm"
              aria-label="Precio"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              onSave({
                duration_minutes: Number(duration),
                price: price === '' ? null : Number(price),
              })
            }
            className="min-h-10 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Guardar
          </button>
          <button
            type="button"
            onClick={() => onSave({ is_active: !service.is_active })}
            className="min-h-10 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {service.is_active ? 'Pausar' : 'Activar'}
          </button>
        </div>
      ) : (
        <div className="font-mono text-sm font-semibold text-slate-800 tabular-nums">
          {service.duration_minutes} min · {formatPrice(service.price)}
        </div>
      )}
    </div>
  );
}
