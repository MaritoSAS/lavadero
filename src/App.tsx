import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthView } from './components/AuthView.tsx';
import { ClientPortal } from './components/ClientPortal.tsx';
import { SetupNotice } from './components/SetupNotice.tsx';
import { apiFetch } from './lib/api.ts';
import type { BusinessHour, BusinessSettings, HealthStatus, Profile, Service } from './types.ts';

const FALLBACK_SETTINGS: BusinessSettings = {
  id: 1,
  business_name: 'Lavadero',
  wash_bays_count: 1,
  slot_step_minutes: 30,
  timezone: 'America/Argentina/Buenos_Aires',
  logo_url: null,
  primary_color: '#2563EB',
};

export default function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [settings, setSettings] = useState<BusinessSettings>(FALLBACK_SETTINGS);
  const [services, setServices] = useState<Service[]>([]);
  const [hours, setHours] = useState<BusinessHour[]>([]);
  const [user, setUser] = useState<Profile | null>(null);
  const [booting, setBooting] = useState(true);

  const bootstrap = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const healthRes = await apiFetch<HealthStatus>('/api/health').catch(
        (err): HealthStatus => ({
          ok: false,
          supabaseConfigured: false,
          schemaInitialized: false,
          missingEnvVars: [],
          message: err instanceof Error ? err.message : 'No se pudo verificar el estado del servidor.',
        })
      );
      setHealth({
        ok: Boolean(healthRes?.ok),
        supabaseConfigured: Boolean(healthRes?.supabaseConfigured),
        schemaInitialized: Boolean(healthRes?.schemaInitialized),
        missingEnvVars: Array.isArray(healthRes?.missingEnvVars) ? healthRes.missingEnvVars : [],
        message: healthRes?.message,
      });

      const [settingsRes, servicesRes, hoursRes, meRes] = await Promise.all([
        apiFetch<{ settings?: BusinessSettings }>('/api/settings').catch(() => ({
          settings: FALLBACK_SETTINGS,
        })),
        apiFetch<{ services?: Service[] }>('/api/services').catch(() => ({ services: [] })),
        apiFetch<{ hours?: BusinessHour[] }>('/api/hours').catch(() => ({ hours: [] })),
        apiFetch<{ user?: Profile | null }>('/api/auth/me').catch(() => ({ user: null })),
      ]);

      const resolvedSettings = settingsRes?.settings ?? FALLBACK_SETTINGS;
      setSettings(resolvedSettings);
      setServices(Array.isArray(servicesRes?.services) ? servicesRes.services : []);
      setHours(Array.isArray(hoursRes?.hours) ? hoursRes.hours : []);
      setUser(meRes?.user ?? null);
      document.title = `${resolvedSettings.business_name} — Gestión y Reservas`;
    } finally {
      setCheckingHealth(false);
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
    setUser(null);
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <p className="text-sm font-medium text-slate-600">Iniciando sistema...</p>
      </div>
    );
  }

  return (
    <>
      {health && !health.ok && (
        <SetupNotice health={health} onRetry={bootstrap} retrying={checkingHealth} />
      )}

      {!user ? (
        <AuthView
          settings={settings}
          services={services}
          hours={hours}
          onAuthenticated={(profile) => {
            setUser(profile);
            bootstrap();
          }}
        />
      ) : user.role === 'client' ? (
        <ClientPortal
          user={user}
          settings={settings}
          services={services}
          onLogout={handleLogout}
        />
      ) : (
        <AdminDashboard
          user={user}
          settings={settings}
          onSettingsUpdated={(next) => {
            setSettings(next);
            document.title = `${next.business_name} — Gestión y Reservas`;
          }}
          onLogout={handleLogout}
        />
      )}
    </>
  );
}
