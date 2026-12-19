'use client';

import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface StepItem {
  id: string;
  title: string;
  description?: string;
}

export interface StepperProps {
  steps: StepItem[];
  activeIndex: number;
  onStepClick?: (index: number) => void;
  className?: string;
}

/**
 * Adapted from Akashkolhe56/react-bits Stepper using lucide-react icons and Aashrya Hub #0D9488 tokens.
 */
export function Stepper({ steps, activeIndex, onStepClick, className }: StepperProps) {
  return (
    <ol className={cn('flex flex-wrap items-center gap-3 sm:gap-4', className)}>
      {steps.map((step, index) => {
        const isDone = index < activeIndex;
        const isCurrent = index === activeIndex;
        return (
          <li key={step.id} className="flex items-center gap-3">
            <button
              type="button"
              disabled={!onStepClick || index > activeIndex}
              onClick={() => onStepClick?.(index)}
              className={cn(
                'flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left transition-colors',
                isCurrent && 'border-[#0D9488] bg-[#F0FDFA] text-[#111827]',
                isDone && 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
                !isCurrent && !isDone && 'border-[#E2E8F0] bg-white text-[#475569]',
                !onStepClick && 'cursor-default',
              )}
            >
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  isDone && 'bg-[#16A34A] text-white',
                  isCurrent && 'bg-[#0D9488] text-white',
                  !isDone && !isCurrent && 'bg-[#F1F5F9] text-[#475569]',
                )}
              >
                {isDone ? <Check className="h-3.5 w-3.5" /> : index + 1}
              </span>
              <span>
                <span className="block text-sm font-medium leading-tight">{step.title}</span>
                {step.description && (
                  <span className="block text-xs text-[#475569]">{step.description}</span>
                )}
              </span>
            </button>
            {index < steps.length - 1 && (
              <span aria-hidden="true" className="hidden h-px w-6 bg-[#E2E8F0] sm:inline-block" />
            )}
          </li>
        );
      })}
    </ol>
  );
}
