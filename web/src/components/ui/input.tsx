import * as React from 'react';
import { cn } from '@/lib/cn';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, type = 'text', ...props }, ref) => {
  return (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex min-h-[44px] w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2 text-base text-[#111827]',
        'placeholder:text-[#94A3B8] transition-colors',
        'focus:border-[#0D9488] focus:outline-none',
        'disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
});

Input.displayName = 'Input';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, ...props }, ref) => {
  return (
    <textarea
      ref={ref}
      className={cn(
        'flex min-h-[96px] w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-base text-[#111827]',
        'placeholder:text-[#94A3B8] transition-colors',
        'focus:border-[#0D9488] focus:outline-none',
        'disabled:cursor-not-allowed disabled:bg-[#F8FAFC] disabled:opacity-60',
        className,
      )}
      {...props}
    />
  );
});

Textarea.displayName = 'Textarea';
