'use client';

import * as React from 'react';
import { useReducedMotion } from 'motion/react';
import { cn } from '@/lib/cn';

export interface CountUpProps {
  to: number;
  from?: number;
  durationMs?: number;
  prefix?: string;
  suffix?: string;
  separator?: string;
  decimals?: number;
  className?: string;
}

/**
 * Adapted from Akashkolhe56/react-bits CountUp.
 * Uses tabular numerals and respects prefers-reduced-motion.
 */
export function CountUp({
  to,
  from = 0,
  durationMs = 700,
  prefix = '',
  suffix = '',
  separator = ',',
  decimals = 0,
  className,
}: CountUpProps) {
  const prefersReduced = useReducedMotion();
  const [value, setValue] = React.useState<number>(prefersReduced ? to : from);

  React.useEffect(() => {
    if (prefersReduced) {
      setValue(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(from + (to - from) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [from, to, durationMs, prefersReduced]);

  const formatted = React.useMemo(() => {
    const fixed = value.toFixed(decimals);
    const [intPart, decPart] = fixed.split('.');
    const grouped = Number(intPart).toLocaleString('en-IN');
    const finalInt = separator === ',' ? grouped : grouped.replaceAll(',', separator);
    return decPart !== undefined ? `${finalInt}.${decPart}` : finalInt;
  }, [value, decimals, separator]);

  return (
    <span className={cn('tabular-nums', className)}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
