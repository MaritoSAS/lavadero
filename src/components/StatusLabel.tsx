import { CheckCircle2, Clock, Droplets, ShieldCheck, XCircle } from 'lucide-react';
import type { BookingStatus } from '../types.ts';
import { BOOKING_STATUS_LABELS } from '../lib/api.ts';

const STATUS_STYLES: Record<BookingStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmed: 'bg-blue-50 text-blue-800 border-blue-200',
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelled: 'bg-rose-50 text-rose-800 border-rose-200',
};

export function StatusLabel({ status }: { status: BookingStatus }) {
  const Icon =
    status === 'completed'
      ? CheckCircle2
      : status === 'cancelled'
      ? XCircle
      : status === 'in_progress'
      ? Droplets
      : status === 'confirmed'
      ? ShieldCheck
      : Clock;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_STYLES[status]}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{BOOKING_STATUS_LABELS[status]}</span>
    </span>
  );
}
