import { ArrowRight, Calendar, Clock, Droplets, Lock, Mail, Phone, User } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { ApiError, apiFetch, CATEGORY_LABELS, DAY_NAMES, formatPrice } from '../lib/api.ts';
import type { BusinessHour, BusinessSettings, Profile, Service } from '../types.ts';

interface AuthViewProps {
  settings: BusinessSettings;
  services: Service[];
  hours: BusinessHour[];
  onAuthenticated: (user: Profile) => void;
}

export function AuthView({ settings, services, hours, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openHours = hours.filter((h) => h.is_open && h.open_time && h.close_time);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { email, password }
          : { email, password, full_name: fullName, phone };

      const data = await apiFetch<{ user: Profile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onAuthenticated(data.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('No se pudo completar la operación.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            {settings.logo_url ? (
              <img
                src={settings.logo_url}
                alt={settings.business_name}
                referrerPolicy="no-referrer"
                className="h-8 w-8 rounded-lg object-cover border border-slate-200"
              />
            ) : (
              <div
                className="flex h-8 w-8 items-center justify-center rounded-lg text-white"
                style={{ backgroundColor: settings.primary_color }}
              >
                <Droplets className="h-4 w-4" />
              </div>
            )}
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              {settings.business_name}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#servicios" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Servicios
            </a>
            <a href="#horarios" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Horarios
            </a>
            <a href="#acceso" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              Mi cuenta
            </a>
          </nav>

          <button
            type="button"
            onClick={() => {
              setMode('register');
              document.getElementById('acceso')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="min-h-10 rounded-lg px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            style={{ backgroundColor: settings.primary_color }}
          >
            Reservar turno
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
          <section className="lg:col-span-7 space-y-10">
            <div className="space-y-4">
              <p className="text-xs font-medium text-slate-500">
                Reservas online · Gestión operativa · Sin descargas
              </p>
              <h1 className="max-w-2xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl text-balance">
                Reservá el lavado de tu vehículo con disponibilidad real al instante
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-slate-600">
                Elegí el servicio, verificá las franjas libres según la capacidad de atención y
                administrá tus vehículos desde cualquier computadora, tablet o celular.
              </p>
            </div>

            <div id="servicios" className="space-y-4">
              <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
                <h2 className="text-lg font-semibold text-slate-900">Servicios disponibles</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {services.length} {services.length === 1 ? 'servicio' : 'servicios'}
                </span>
              </div>

              {services.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
                  Los servicios aparecerán aquí una vez inicializada la base de datos en Supabase.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {services.map((service) => (
                    <div
                      key={service.id}
                      className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span>{CATEGORY_LABELS[service.category]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{service.duration_minutes} min</span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-900">{service.name}</h3>
                        {service.description && (
                          <p className="text-sm text-slate-600">{service.description}</p>
                        )}
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                          {formatPrice(service.price)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div id="horarios" className="space-y-4">
              <div className="flex items-baseline justify-between border-b border-slate-200 pb-2">
                <h2 className="text-lg font-semibold text-slate-900">Horarios de atención</h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {settings.wash_bays_count}{' '}
                  {settings.wash_bays_count === 1 ? 'boca de lavado' : 'bocas de lavado'}
                </span>
              </div>

              {openHours.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
                  El administrador todavía no configuró los horarios semanales de atención.
                </div>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {openHours.map((h) => (
                    <div
                      key={h.day_of_week}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm"
                    >
                      <span className="font-medium text-slate-800">{DAY_NAMES[h.day_of_week]}</span>
                      <span className="font-mono text-xs text-slate-600 tabular-nums">
                        {h.open_time?.slice(0, 5)} – {h.close_time?.slice(0, 5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section id="acceso" className="lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`flex-1 min-h-10 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ingresar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`flex-1 min-h-10 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    mode === 'register'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Crear cuenta
                </button>
              </div>

              <div className="mt-6">
                <h2 className="text-xl font-bold text-slate-900">
                  {mode === 'login' ? 'Accedé a tu cuenta' : 'Registrate como cliente'}
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  {mode === 'login'
                    ? 'Ingresá con tu correo para reservar turnos o gestionar el lavadero.'
                    : 'La primera cuenta creada queda como Administrador; las siguientes como Cliente.'}
                </p>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                {mode === 'register' && (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-700">
                        Nombre completo
                      </label>
                      <div className="relative mt-1.5">
                        <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Ej. Martín Gómez"
                          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700">
                        Teléfono / WhatsApp
                      </label>
                      <div className="relative mt-1.5">
                        <Phone className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="Ej. +54 9 11 1234 5678"
                          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-sm font-medium text-slate-700">
                    Correo electrónico
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nombre@correo.com"
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700">Contraseña</label>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Mínimo 6 caracteres"
                      className="min-h-11 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ backgroundColor: settings.primary_color }}
                >
                  <span>
                    {loading
                      ? 'Procesando...'
                      : mode === 'login'
                      ? 'Ingresar al sistema'
                      : 'Registrarme y continuar'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              <div className="mt-6 grid grid-cols-2 gap-3 border-t border-slate-100 pt-5 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>Turnos sin superposición</span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>Disponibilidad en vivo</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
