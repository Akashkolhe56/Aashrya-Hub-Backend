'use client';

import * as React from 'react';
import { ArrowUp, Sparkles } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface PromptBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  isLoading?: boolean;
  suggestions?: string[];
  className?: string;
}

/**
 * Adapted from Akashkolhe56/react-bits PromptBar.
 * Styled strictly in Aashrya Hub #0D9488 teal & #111827 navy tokens (no violet/lavender).
 */
export function PromptBar({
  value,
  onChange,
  onSubmit,
  placeholder = 'Ask about collected rent, pending bills, expiring leases, or vacant units…',
  disabled = false,
  isLoading = false,
  suggestions = [],
  className,
}: PromptBarProps) {
  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || disabled || isLoading) return;
    onSubmit(trimmed);
  };

  return (
    <div className={cn('space-y-3', className)}>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((item) => (
            <button
              key={item}
              type="button"
              disabled={disabled || isLoading}
              onClick={() => onSubmit(item)}
              className="rounded-full border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:border-[#0D9488] hover:text-[#0D9488] disabled:opacity-50"
            >
              {item}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={handleFormSubmit}
        className="flex items-end gap-2 rounded-2xl border border-[#CBD5E1] bg-white p-2.5 shadow-sm transition-colors focus-within:border-[#0D9488]"
      >
        <span
          aria-hidden="true"
          className="mb-1.5 ml-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0D9488]"
        >
          <Sparkles className="h-4 w-4" />
        </span>

        <label htmlFor="ai-prompt-input" className="sr-only">
          Ask Aashrya Hub AI Assistant
        </label>
        <textarea
          id="ai-prompt-input"
          rows={2}
          value={value}
          disabled={disabled || isLoading}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleFormSubmit(e);
            }
          }}
          placeholder={placeholder}
          className="min-h-[44px] w-full resize-none bg-transparent py-2 text-base text-[#111827] placeholder:text-[#94A3B8] focus:outline-none"
        />

        <button
          type="submit"
          disabled={!value.trim() || disabled || isLoading}
          aria-label="Send query to AI assistant"
          className="mb-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white transition-colors hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:bg-[#CBD5E1]"
        >
          {isLoading ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <ArrowUp className="h-4 w-4" />
          )}
        </button>
      </form>
    </div>
  );
}
