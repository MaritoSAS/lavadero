import { AlertTriangle, Check, Copy, Database, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { HealthStatus } from '../types.ts';

interface SetupNoticeProps {
  health: HealthStatus;
  onRetry: () => void;
  retrying: boolean;
}

const SQL_HINT = `-- Ejecutá el contenido completo de supabase/schema.sql
-- en Supabase Dashboard > SQL Editor > New query`;

export function SetupNotice({ health, onRetry, retrying }: SetupNoticeProps) {
  const [copied, setCopied] = useState(false);
  const missingVars = Array.isArray(health.missingEnvVars) ? health.missingEnvVars : [];

  const handleCopyHint = async () => {
    try {
      await navigator.clipboard.writeText(missingVars.join('\n') || SQL_HINT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignorar si clipboard no está disponible
    }
  };

  if (health.ok) return null;

  return (
    <div className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-amber-950">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          {health.supabaseConfigured ? (
            <Database className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          )}
          <div className="text-sm">
            <p className="font-semibold">
              {!health.supabaseConfigured
                ? missingVars.length > 0
                  ? 'Configuración pendiente de Supabase en el servidor'
                  : 'Servidor backend iniciando o sin conexión'
                : 'Tablas PostgreSQL pendientes en Supabase'}
            </p>
            {!health.supabaseConfigured ? (
              missingVars.length > 0 ? (
                <p className="mt-0.5 text-amber-900">
                  Cargá estas variables en el panel de <strong>Secrets</strong> de AI Studio y reiniciá el servidor:{' '}
                  <span className="font-mono text-xs">{missingVars.join(', ')}</span>
                </p>
              ) : (
                <p className="mt-0.5 text-amber-900">
                  {health.message || 'No se pudo contactar la API de estado. Reintentá verificar la conexión.'}
                </p>
              )
            ) : (
              <p className="mt-0.5 text-amber-900">
                La conexión a Supabase está lista. Copiá y ejecutá el archivo{' '}
                <span className="font-mono text-xs">supabase/schema.sql</span> en el{' '}
                <strong>SQL Editor</strong> de tu proyecto Supabase para crear las tablas.
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!health.supabaseConfigured && missingVars.length > 0 && (
            <button
              type="button"
              onClick={handleCopyHint}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar nombres'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${retrying ? 'animate-spin' : ''}`} />
            <span>Verificar conexión</span>
          </button>
        </div>
      </div>
    </div>
  );
}
