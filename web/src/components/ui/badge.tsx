import * as React from 'react';
import { cn } from '@/lib/cn';

export type BadgeVariant = 'neutral' | 'teal' | 'success' | 'warning' | 'danger' | 'navy';

const badgeStyles: Record<BadgeVariant, string> = {
  neutral: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
  teal: 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]',
  success: 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]',
  warning: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  danger: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  navy: 'bg-[#111827] text-white border-[#111827]',
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({ className, variant = 'neutral', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        badgeStyles[variant],
        className,
      )}
      {...props}
    />
  );
}

export function statusBadgeVariant(status: string | null | undefined): BadgeVariant {
  const s = (status || '').toUpperCase();
  if (['ACTIVE', 'PAID', 'APPROVED', 'VERIFIED', 'RESOLVED', 'SETTLED', 'CAPTURED', 'DELIVERED'].includes(s)) {
    return 'success';
  }
  if (['PARTIALLY_PAID', 'PENDING', 'PENDING_APPROVAL', 'IN_PROGRESS', 'RENEWAL_DUE', 'DRAFT', 'ISSUED'].includes(s)) {
    return 'warning';
  }
  if (['OVERDUE', 'EXPIRED', 'FAILED', 'REJECTED', 'SUSPENDED', 'CANCELLED', 'REVOKED'].includes(s)) {
    return 'danger';
  }
  if (['OCCUPIED', 'GATEWAY', 'ONLINE'].includes(s)) {
    return 'teal';
  }
  return 'neutral';
}
