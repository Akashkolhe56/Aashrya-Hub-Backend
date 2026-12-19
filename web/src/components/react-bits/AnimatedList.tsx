'use client';

import * as React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { cn } from '@/lib/cn';

export interface AnimatedListProps<T> {
  items: T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => React.ReactNode;
  className?: string;
}

/**
 * Adapted from Akashkolhe56/react-bits AnimatedList for light feed lists and activity timelines.
 */
export function AnimatedList<T>({
  items,
  keyExtractor,
  renderItem,
  className,
}: AnimatedListProps<T>) {
  const prefersReduced = useReducedMotion();

  return (
    <div className={cn('space-y-2.5', className)}>
      {items.map((item, idx) =>
        prefersReduced ? (
          <div key={keyExtractor(item, idx)}>{renderItem(item, idx)}</div>
        ) : (
          <motion.div
            key={keyExtractor(item, idx)}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.24) }}
          >
            {renderItem(item, idx)}
          </motion.div>
        ),
      )}
    </div>
  );
}
