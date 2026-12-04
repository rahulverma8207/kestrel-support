import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';

interface StatusTextProps {
  status: string;
}

const STATUS_MAP: Record<
  string,
  { label: string; colorClass: string; icon: typeof CheckCircle2 }
> = {
  INDEXED: {
    label: 'Indexed',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    icon: CheckCircle2,
  },
  PROCESSING: {
    label: 'Processing',
    colorClass: 'text-amber-700 dark:text-amber-400',
    icon: Clock,
  },
  FAILED: {
    label: 'Failed',
    colorClass: 'text-red-700 dark:text-red-400',
    icon: XCircle,
  },
  AI_ACTIVE: {
    label: 'AI Active',
    colorClass: 'text-blue-700 dark:text-blue-400',
    icon: CheckCircle2,
  },
  ESCALATED: {
    label: 'Escalated',
    colorClass: 'text-amber-700 dark:text-amber-400',
    icon: AlertTriangle,
  },
  RESOLVED: {
    label: 'Resolved',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    icon: CheckCircle2,
  },
  OPEN: {
    label: 'Open',
    colorClass: 'text-amber-700 dark:text-amber-400',
    icon: AlertTriangle,
  },
  IN_PROGRESS: {
    label: 'In Progress',
    colorClass: 'text-blue-700 dark:text-blue-400',
    icon: Clock,
  },
  CLOSED: {
    label: 'Closed',
    colorClass: 'text-slate-600 dark:text-slate-400',
    icon: CheckCircle2,
  },
  SHIPPED: {
    label: 'Shipped',
    colorClass: 'text-blue-700 dark:text-blue-400',
    icon: CheckCircle2,
  },
  DELIVERED: {
    label: 'Delivered',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    icon: CheckCircle2,
  },
  DELAYED: {
    label: 'Delayed',
    colorClass: 'text-red-700 dark:text-red-400',
    icon: AlertTriangle,
  },
  CANCELLED: {
    label: 'Cancelled',
    colorClass: 'text-slate-500 dark:text-slate-400',
    icon: XCircle,
  },
};

export function StatusText({ status }: StatusTextProps) {
  const cfg = STATUS_MAP[status] || {
    label: status,
    colorClass: 'text-slate-600 dark:text-slate-400',
    icon: Clock,
  };
  const Icon = cfg.icon;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.colorClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
