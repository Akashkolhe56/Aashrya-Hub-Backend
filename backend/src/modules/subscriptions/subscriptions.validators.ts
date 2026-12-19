import { z } from 'zod';

export const durationMonthsSchema = z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]);

export const subscriptionCheckoutSchema = z.object({
  planId: z.string().trim().min(3),
  durationMonths: durationMonthsSchema,
  actionType: z.enum(['NEW', 'RENEW', 'UPGRADE', 'DOWNGRADE']).default('NEW')
});

export const demoSimulateSubscriptionWebhookSchema = z.object({
  orderId: z.string().trim().min(3),
  outcome: z.enum(['PAID', 'FAILED'])
});

export const createPlanSchema = z.object({
  code: z.string().trim().min(2).max(40).toUpperCase(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional(),
  monthlyPricePaise: z.number().int().min(0),
  maxProperties: z.number().int().min(1),
  maxUnits: z.number().int().min(1),
  allowedDurations: z.array(durationMonthsSchema).min(1).default([1, 3, 6, 12]),
  durationPricingPaise: z.record(z.string(), z.number().int().min(0)).optional(),
  features: z.record(z.string(), z.boolean()).default({}),
  eligibilityRules: z.record(z.string(), z.unknown()).default({}),
  isVisible: z.boolean().default(true),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().default(10)
});

export const updatePlanSchema = createPlanSchema.partial().omit({ code: true });

export const planIdParamsSchema = z.object({
  planId: z.string().trim().min(3)
});
