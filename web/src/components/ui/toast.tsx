'use client';

import * as React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { cn } from '@/lib/cn';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (title: string, tone?: ToastTone, description?: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastMessage[]>([]);

  const pushToast = React.useCallback((title: string, tone: ToastTone = 'info', description?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev, { id, title, tone, description }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismiss = (id: string) => setItems((prev) => prev.filter((t) => t.id !== id));

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
      >
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-4 shadow-lg',
              item.tone === 'success' && 'border-[#BBF7D0]',
              item.tone === 'error' && 'border-[#FECACA]',
              item.tone === 'info' && 'border-[#E2E8F0]',
            )}
          >
            {item.tone === 'success' && <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#16A34A]" />}
            {item.tone === 'error' && <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]" />}
            {item.tone === 'info' && <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#0D9488]" />}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#111827]">{item.title}</p>
              {item.description && <p className="mt-0.5 text-xs text-[#475569]">{item.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="rounded p-1 text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
