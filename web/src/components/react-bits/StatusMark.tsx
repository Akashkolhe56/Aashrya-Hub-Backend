'use client';

import { motion, useReducedMotion } from 'motion/react';
import { Check, X, Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface StatusMarkProps {
  status: 'idle' | 'loading' | 'success' | 'error';
  label?: string;
  className?: string;
}

/**
 * Adapted from Akashkolhe56/react-bits StatusMark for payment verification,
 * webhook processing, and tenancy approval confirmations.
 */
export function StatusMark({ status, label, className }: StatusMarkProps) {
  const prefersReduced = useReducedMotion();

  return (
    <div className={cn('inline-flex items-center gap-2', className)}>
      {status === 'loading' && (
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#F0FDFA] text-[#0D9488]">
          <Loader2 className="h-4 w-4 animate-spin" />
        </span>
      )}
      {status === 'success' && (
        <motion.span
          initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#16A34A] text-white"
        >
          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
        </motion.span>
      )}
      {status === 'error' && (
        <motion.span
          initial={prefersReduced ? false : { scale: 0.7, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.2 }}
          className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#DC2626] text-white"
        >
          <X className="h-3.5 w-3.5 stroke-[2.5]" />
        </motion.span>
      )}
      {label && <span className="text-sm font-medium text-[#111827]">{label}</span>}
    </div>
  );
}
