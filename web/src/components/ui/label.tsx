import * as React from 'react';
import { cn } from '@/lib/cn';

export interface LabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  requiredMark?: boolean;
}

export function Label({ className, children, requiredMark, ...props }: LabelProps) {
  return (
    <label className={cn('mb-1.5 block text-sm font-medium text-[#111827]', className)} {...props}>
      {children}
      {requiredMark && <span className="ml-1 text-[#DC2626]">*</span>}
    </label>
  );
}
