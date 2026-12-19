'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/cn';

export interface BlurTextProps {
  text: string;
  className?: string;
  delayMs?: number;
  animateBy?: 'words' | 'chars';
}

/**
 * Adapted from Akashkolhe56/react-bits BlurText for Aashrya Hub SaaS typography.
 * Honors prefers-reduced-motion and renders immediately above the fold on load.
 */
export function BlurText({ text, className, delayMs = 45, animateBy = 'words' }: BlurTextProps) {
  const prefersReduced = useReducedMotion();
  const segments = React.useMemo(
    () => (animateBy === 'words' ? text.split(' ') : text.split('')),
    [text, animateBy],
  );

  if (prefersReduced) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={cn('inline-flex flex-wrap', className)}>
      {segments.map((segment, index) => (
        <motion.span
          key={`${segment}-${index}`}
          initial={{ opacity: 0, y: 10, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{
            duration: 0.42,
            delay: (index * delayMs) / 1000,
            ease: [0.22, 1, 0.36, 1],
          }}
          className="inline-block will-change-transform"
        >
          {segment}
          {animateBy === 'words' && index < segments.length - 1 ? '\u00A0' : null}
        </motion.span>
      ))}
    </span>
  );
}
