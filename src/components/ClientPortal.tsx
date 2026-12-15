import {
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Droplets,
  LogOut,
  Plus,
  Trash2,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  apiFetch,
  CATEGORY_LABELS,
  formatDateTime,
  formatPrice,
  getTodayInputDate,
  VEHICLE_TYPE_LABELS,
} from '../lib/api.ts';
import type {
  AvailabilitySlot,
  Booking,
  BusinessSettings,
  Profile,
  Service,
  Vehicle,
  VehicleType,
} from '../types.ts';
import { StatusLabel } from './StatusLabel.tsx';

interface ClientPortalProps {
  user: Profile;
  settings: BusinessSettings;
  services: Service[];
  onLogout: () => void;
}

type ClientTab = 'book' | 'bookings' | 'vehicles';

export function ClientPortal({ user, settings, services, onLogout }: ClientPortalProps) {
  const [tab, setTab] = useState<ClientTab>('book');
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Booking form state
  const [selectedServiceId, setSelectedServiceId] = useState<string>(services[0]?.id || '');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayInputDate());
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<AvailabilitySlot | null>(null);
  const [bookingNotes, setBookingNotes] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  // Vehicle form state
  const [showNewVehicleForm, setShowNewVehicleForm] = useState(false);
  const [vType, setVType] = useState<VehicleType>('auto');
  const [vBrand, setVBrand] = useState('');
  const [vModel, setVModel] = useState('');
  const [vPlate, setVPlate] = useState('');
  const [vColor, setVColor] = useState('');
  const [savingVehicle, setSavingVehicle] = useState(false);

  const loadClientData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [vehRes, bookRes] = await Promise.all([
        apiFetch<{ vehicles: Vehicle[] }>('/api/vehicles'),
        apiFetch<{ bookings: Booking[] }>('/api/bookings'),
      ]);
      setVehicles(vehRes.vehicles);
      setBookings(bookRes.bookings);
      if (vehRes.vehicles.length > 0 && !selectedVehicleId) {
        setSelectedVehicleId(vehRes.vehicles[0].id);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudieron cargar tus datos.',
      });
    } finally {
      setLoadingData(false);
    }
  }, [selectedVehicleId]);

  useEffect(() => {
    loadClientData();
  }, [loadClientData]);

  useEffect(() => {
    if (!selectedServiceId && services.length > 0) {
      setSelectedServiceId(services[0].id);
    }
  }, [services, selectedServiceId]);

  const loadAvailability = useCallback(async () => {
    if (!selectedDate || !selectedServiceId) {
      setSlots([]);
      return;
    }
    setLoadingSlots(true);
    setClosedReason(null);
    setSelectedSlot(null);
    try {
      const data = await apiFetch<{
        slots: AvailabilitySlot[];
        closedReason?: string;
      }>(`/api/availability?date=${encodeURIComponent(selectedDate)}&serviceId=${encodeURIComponent(selectedServiceId)}`);
      setSlots(data.slots);
      setClosedReason(data.closedReason || null);
    } catch (err) {
      setSlots([]);
      setClosedReason(
        err instanceof ApiError ? err.message : 'No se pudo consultar la disponibilidad.'
      );
    } finally {
      setLoadingSlots(false);
    }
  }, [selectedDate, selectedServiceId]);

  useEffect(() => {
    if (tab === 'book') {
      loadAvailability();
    }
  }, [tab, loadAvailability]);

  const handleCreateVehicle = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingVehicle(true);
    try {
      const res = await apiFetch<{ vehicle: Vehicle }>('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          vehicle_type: vType,
          brand: vBrand,
          model: vModel,
          plate: vPlate,
          color: vColor,
        }),
      });
      setVehicles((prev) => [res.vehicle, ...prev]);
      setSelectedVehicleId(res.vehicle.id);
      setVBrand('');
      setVModel('');
      setVPlate('');
      setVColor('');
      setShowNewVehicleForm(false);
      setFeedback({ type: 'ok', text: `Vehículo ${res.vehicle.plate} registrado correctamente.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo registrar el vehículo.',
      });
    } finally {
      setSavingVehicle(false);
    }
  };

  const handleDeleteVehicle = async (id: string) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/vehicles/${id}`, { method: 'DELETE' });
      setVehicles((prev) => prev.filter((v) => v.id !== id));
      if (selectedVehicleId === id) setSelectedVehicleId('');
      setFeedback({ type: 'ok', text: 'Vehículo eliminado.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo eliminar el vehículo.',
      });
    }
  };

  const handleCreateBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedServiceId || !selectedVehicleId || !selectedSlot) {
      setFeedback({
        type: 'err',
        text: 'Seleccioná servicio, vehículo y un horario disponible para confirmar.',
      });
      return;
    }

    setFeedback(null);
    setSubmittingBooking(true);
    try {
      const res = await apiFetch<{ booking: Booking }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          service_id: selectedServiceId,
          vehicle_id: selectedVehicleId,
          date: selectedDate,
          start_at: selectedSlot.start_at,
          notes: bookingNotes,
        }),
      });
      setBookings((prev) => [res.booking, ...prev]);
      setBookingNotes('');
      setSelectedSlot(null);
      setFeedback({
        type: 'ok',
        text: `Turno reservado para el ${formatDateTime(res.booking.start_at, settings.timezone)}.`,
      });
      setTab('bookings');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo confirmar la reserva.',
      });
      await loadAvailability();
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    setFeedback(null);
    try {
      const res = await apiFetch<{ booking: Booking }>(`/api/bookings/${bookingId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      setBookings((prev) => prev.map((b) => (b.id === bookingId ? res.booking : b)));
      setFeedback({ type: 'ok', text: 'Turno cancelado correctamente.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'No se pudo cancelar el turno.',
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
              style={{ backgroundColor: settings.primary_color }}
            >
              <Droplets className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-slate-900">
                {settings.business_name}
              </p>
              <p className="truncate text-xs text-slate-500">Hola, {user.full_name}</p>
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

        <div className="mx-auto max-w-5xl px-4 pb-3 sm:px-6">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab('book')}
              className={`flex-1 min-h-10 rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                tab === 'book'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Reservar turno
            </button>
            <button
              type="button"
              onClick={() => setTab('bookings')}
              className={`flex-1 min-h-10 rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                tab === 'bookings'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mis reservas ({bookings.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('vehicles')}
              className={`flex-1 min-h-10 rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                tab === 'vehicles'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mis vehículos ({vehicles.length})
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
        {feedback && (
          <div
            role="status"
            className={`mb-6 flex items-center gap-2 rounded-lg border px-4 py-3 text-sm ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            {feedback.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
        )}

        {tab === 'book' && (
          <form onSubmit={handleCreateBooking} className="space-y-6">
            <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900">1. Elegí el servicio</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  La duración define automáticamente los horarios disponibles.
                </p>

                {services.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-600">
                    Todavía no hay servicios activos cargados por el administrador.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    {services.map((service) => {
                      const active = selectedServiceId === service.id;
                      return (
                        <button
                          key={service.id}
                          type="button"
                          onClick={() => setSelectedServiceId(service.id)}
                          className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <div className="text-xs text-slate-500">
                              {CATEGORY_LABELS[service.category]} · {service.duration_minutes} min
                            </div>
                            <div className="mt-1 font-semibold text-slate-900">{service.name}</div>
                          </div>
                          <div className="mt-3 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatPrice(service.price)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">2. Seleccioná tu vehículo</h2>
                    <p className="mt-0.5 text-sm text-slate-500">
                      Asociá un vehículo existente o cargá uno nuevo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNewVehicleForm((v) => !v)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{showNewVehicleForm ? 'Cerrar formulario' : 'Agregar vehículo'}</span>
                  </button>
                </div>

                {showNewVehicleForm && (
                  <div className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-5">
                    <select
                      value={vType}
                      onChange={(e) => setVType(e.target.value as VehicleType)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="auto">Auto</option>
                      <option value="moto">Moto</option>
                      <option value="utilitario">Utilitario</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Marca"
                      value={vBrand}
                      onChange={(e) => setVBrand(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    />
                    <input
                      type="text"
                      placeholder="Modelo"
                      value={vModel}
                      onChange={(e) => setVModel(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                    />
                    <input
                      type="text"
                      placeholder="Patente (ej. AB123CD)"
                      value={vPlate}
                      onChange={(e) => setVPlate(e.target.value)}
                      className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm uppercase font-mono"
                    />
                    <button
                      type="button"
                      disabled={savingVehicle || !vBrand || !vModel || !vPlate}
                      onClick={(e) => handleCreateVehicle(e as unknown as FormEvent)}
                      className="min-h-11 rounded-lg px-4 text-sm font-semibold text-white disabled:opacity-50"
                      style={{ backgroundColor: settings.primary_color }}
                    >
                      {savingVehicle ? 'Guardando...' : 'Guardar'}
                    </button>
                  </div>
                )}

                {loadingData ? (
                  <p className="mt-4 text-sm text-slate-500">Cargando vehículos...</p>
                ) : vehicles.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-600">
                    Todavía no tenés vehículos registrados. Agregá uno con el botón superior.
                  </p>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {vehicles.map((v) => {
                      const active = selectedVehicleId === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSelectedVehicleId(v.id)}
                          className={`flex items-center justify-between rounded-xl border p-4 text-left transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div>
                            <div className="text-xs text-slate-500">
                              {VEHICLE_TYPE_LABELS[v.vehicle_type]}
                              {v.color ? ` · ${v.color}` : ''}
                            </div>
                            <div className="mt-0.5 font-semibold text-slate-900">
                              {v.brand} {v.model}
                            </div>
                          </div>
                          <span className="font-mono text-sm font-semibold text-slate-800">
                            {v.plate}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 pt-6">
                <h2 className="text-lg font-bold text-slate-900">3. Fecha y horario disponible</h2>
                <div className="mt-4 grid gap-6 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label className="block text-sm font-medium text-slate-700">Fecha del turno</label>
                    <div className="relative mt-1.5">
                      <Calendar className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <input
                        type="date"
                        min={getTodayInputDate()}
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm font-mono text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-8">
                    <label className="block text-sm font-medium text-slate-700">
                      Horarios libres
                    </label>
                    {loadingSlots ? (
                      <p className="mt-2 text-sm text-slate-500">Consultando disponibilidad real...</p>
                    ) : closedReason ? (
                      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
                        {closedReason}
                      </div>
                    ) : slots.length === 0 ? (
                      <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
                        No quedan franjas libres para esa fecha. Probá con otro día.
                      </div>
                    ) : (
                      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
                        {slots.map((slot) => {
                          const isSelected = selectedSlot?.start_at === slot.start_at;
                          return (
                            <button
                              key={slot.start_at}
                              type="button"
                              onClick={() => setSelectedSlot(slot)}
                              className={`min-h-11 rounded-lg border px-3 py-2 font-mono text-sm font-medium transition-colors tabular-nums ${
                                isSelected
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400'
                              }`}
                            >
                              {slot.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-6">
                <label className="block text-sm font-medium text-slate-700">
                  Observaciones (opcional)
                </label>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Ej. Suciedad especial en tapizado trasero"
                  className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900"
                />

                <div className="mt-5 flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingBooking || !selectedServiceId || !selectedVehicleId || !selectedSlot}
                    className="min-h-12 w-full sm:w-auto rounded-lg px-6 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: settings.primary_color }}
                  >
                    {submittingBooking ? 'Confirmando turno...' : 'Confirmar reserva'}
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {tab === 'bookings' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-slate-900">Historial de reservas</h2>
              <button
                type="button"
                onClick={() => setTab('book')}
                className="min-h-10 rounded-lg px-4 py-2 text-sm font-medium text-white"
                style={{ backgroundColor: settings.primary_color }}
              >
                Nueva reserva
              </button>
            </div>

            {bookings.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                <Clock className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 font-medium text-slate-900">Todavía no tenés turnos</p>
                <p className="mt-1 text-sm text-slate-500">
                  Reservá tu primer lavado desde la pestaña de reservas.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {bookings.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono tabular-nums">
                          {formatDateTime(b.start_at, settings.timezone)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Boca #{b.bay_number}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatPrice(b.total_price)}</span>
                      </div>
                      <p className="font-semibold text-slate-900">
                        {b.service?.name || 'Servicio'} — {b.vehicle?.brand} {b.vehicle?.model}{' '}
                        <span className="font-mono text-sm text-slate-600">
                          ({b.vehicle?.plate})
                        </span>
                      </p>
                      {b.notes && <p className="text-sm text-slate-600">{b.notes}</p>}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <StatusLabel status={b.status} />
                      {(b.status === 'pending' || b.status === 'confirmed') && (
                        <button
                          type="button"
                          onClick={() => handleCancelBooking(b.id)}
                          className="min-h-10 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancelar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'vehicles' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateVehicle}
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
            >
              <h2 className="text-lg font-bold text-slate-900">Registrar vehículo</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-5">
                <select
                  value={vType}
                  onChange={(e) => setVType(e.target.value as VehicleType)}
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
                  value={vBrand}
                  onChange={(e) => setVBrand(e.target.value)}
                  className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Modelo"
                  value={vModel}
                  onChange={(e) => setVModel(e.target.value)}
                  className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Patente"
                  value={vPlate}
                  onChange={(e) => setVPlate(e.target.value)}
                  className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm uppercase font-mono"
                />
                <input
                  type="text"
                  placeholder="Color (opcional)"
                  value={vColor}
                  onChange={(e) => setVColor(e.target.value)}
                  className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={savingVehicle}
                  className="min-h-11 rounded-lg px-5 text-sm font-semibold text-white"
                  style={{ backgroundColor: settings.primary_color }}
                >
                  {savingVehicle ? 'Guardando...' : 'Agregar vehículo'}
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
              {vehicles.length === 0 ? (
                <div className="p-8 text-center">
                  <Car className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-2 font-medium text-slate-900">Sin vehículos cargados</p>
                </div>
              ) : (
                vehicles.map((v) => (
                  <div key={v.id} className="flex items-center justify-between gap-4 p-4">
                    <div>
                      <div className="text-xs text-slate-500">
                        {VEHICLE_TYPE_LABELS[v.vehicle_type]}
                        {v.color ? ` · ${v.color}` : ''}
                      </div>
                      <p className="font-semibold text-slate-900">
                        {v.brand} {v.model}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-semibold text-slate-800">
                        {v.plate}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteVehicle(v.id)}
                        aria-label={`Eliminar vehículo ${v.plate}`}
                        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
