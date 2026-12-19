import crypto from 'node:crypto';
import type { Client, Transaction } from '@libsql/client';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { recordAuditLog } from '../../services/audit.service.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} from '../../utils/appError.js';
import { addMonthsClamped } from '../../utils/date.js';

type SqlExecutor = Client | Transaction;

function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapPlanRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    description: r.description ? String(r.description) : null,
    monthlyPricePaise: Number(r.monthly_price_paise),
    currency: String(r.currency),
    maxProperties: Number(r.max_properties),
    maxUnits: Number(r.max_units),
    allowedDurations: safeJson<number[]>(r.allowed_durations_json, [1, 3, 6, 12]),
    durationPricingPaise: safeJson<Record<string, number>>(r.duration_pricing_json, {}),
    features: safeJson<Record<string, boolean>>(r.features_json, {}),
    eligibilityRules: safeJson<Record<string, unknown>>(r.eligibility_rules_json, {}),
    isVisible: Number(r.is_visible) === 1,
    isActive: Number(r.is_active) === 1,
    sortOrder: Number(r.sort_order)
  };
}

function computePlanDurationPrice(
  monthlyPricePaise: number,
  durationPricing: Record<string, number>,
  durationMonths: number
): number {
  const configured = durationPricing[String(durationMonths)];
  if (typeof configured === 'number' && Number.isSafeInteger(configured) && configured >= 0) {
    return configured;
  }
  return monthlyPricePaise * durationMonths;
}

async function getDefaultGracePeriodDays(executor: SqlExecutor): Promise<number> {
  const res = await executor.execute({
    sql: "SELECT value_json FROM platform_settings WHERE key = 'default_grace_period_days' LIMIT 1;"
  });
  const parsed = safeJson<{ days?: number }>(res.rows[0]?.value_json, {});
  return typeof parsed.days === 'number' && parsed.days >= 0 ? parsed.days : 3;
}

/**
 * Enforces Owner subscription validity and property/unit limits on the backend.
 */
export async function assertOwnerPlanLimit(
  executor: SqlExecutor,
  ownerId: string,
  resource: 'PROPERTY' | 'UNIT'
): Promise<void> {
  const subRes = await executor.execute({
    sql: `SELECT s.id, s.status, s.current_period_end, s.grace_ends_at,
                 sp.name AS plan_name, sp.max_properties, sp.max_units
          FROM subscriptions s
          JOIN subscription_plans sp ON sp.id = s.plan_id
          WHERE s.owner_id = ?
          ORDER BY s.created_at DESC
          LIMIT 1;`,
    args: [ownerId]
  });

  const sub = subRes.rows[0];
  if (!sub) {
    const strict =
      process.env.SUBSCRIPTION_REQUIRE_ACTIVE !== undefined
        ? process.env.SUBSCRIPTION_REQUIRE_ACTIVE === 'true'
        : env.requireActiveSubscription;
    if (strict) {
      throw new ForbiddenError(
        'An active Aashrya Hub subscription is required to add properties or units.',
        'SUBSCRIPTION_REQUIRED'
      );
    }
    return;
  }

  const status = String(sub.status);
  if (status === 'PENDING' || status === 'FAILED') {
    throw new ForbiddenError(
      'Subscription payment has not been verified yet. Complete checkout to activate your plan.',
      'SUBSCRIPTION_PENDING'
    );
  }
  if (status === 'EXPIRED' || status === 'CANCELLED') {
    throw new ForbiddenError(
      `Your subscription is ${status}. Existing data is preserved; renew to add new properties or units.`,
      'SUBSCRIPTION_INACTIVE'
    );
  }

  const nowIso = new Date().toISOString();
  if (sub.grace_ends_at && String(sub.grace_ends_at) < nowIso) {
    throw new ForbiddenError(
      'Your subscription grace period has ended. Existing data is preserved; renew to add new properties or units.',
      'SUBSCRIPTION_EXPIRED'
    );
  }

  const usageRes = await executor.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM properties WHERE owner_id = ? AND status = 'ACTIVE') AS active_properties,
            (SELECT COUNT(*) FROM rental_units ru
             JOIN properties p ON p.id = ru.property_id
             WHERE ru.owner_id = ? AND p.status = 'ACTIVE' AND ru.occupancy_status != 'ARCHIVED') AS active_units;`,
    args: [ownerId, ownerId]
  });

  const activeProperties = Number(usageRes.rows[0]?.active_properties ?? 0);
  const activeUnits = Number(usageRes.rows[0]?.active_units ?? 0);
  const maxProperties = Number(sub.max_properties);
  const maxUnits = Number(sub.max_units);

  if (resource === 'PROPERTY' && activeProperties >= maxProperties) {
    throw new ForbiddenError(
      `Your ${String(sub.plan_name)} plan allows up to ${maxProperties} active properties. Upgrade your plan to add more.`,
      'SUBSCRIPTION_PROPERTY_LIMIT_REACHED'
    );
  }

  if (resource === 'UNIT' && activeUnits >= maxUnits) {
    throw new ForbiddenError(
      `Your ${String(sub.plan_name)} plan allows up to ${maxUnits} active units. Upgrade your plan to add more.`,
      'SUBSCRIPTION_UNIT_LIMIT_REACHED'
    );
  }
}

export async function listSubscriptionPlans(includeHidden = false) {
  const db = await getDb();
  const where = includeHidden ? '1=1' : 'is_visible = 1 AND is_active = 1';
  const res = await db.execute(`SELECT * FROM subscription_plans WHERE ${where} ORDER BY sort_order ASC, monthly_price_paise ASC;`);
  return res.rows.map((r) => mapPlanRow(r as Record<string, unknown>));
}

export async function getOwnerSubscriptionEligibility(ownerId: string) {
  const db = await getDb();
  const usageRes = await db.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM properties WHERE owner_id = ? AND status = 'ACTIVE') AS active_properties,
            (SELECT COUNT(*) FROM rental_units ru
             JOIN properties p ON p.id = ru.property_id
             WHERE ru.owner_id = ? AND p.status = 'ACTIVE' AND ru.occupancy_status != 'ARCHIVED') AS active_units;`,
    args: [ownerId, ownerId]
  });
  const activeProperties = Number(usageRes.rows[0]?.active_properties ?? 0);
  const activeUnits = Number(usageRes.rows[0]?.active_units ?? 0);

  const plans = await listSubscriptionPlans(false);
  let recommendedAssigned = false;

  const evaluated = plans.map((plan) => {
    const fitsProperties = activeProperties <= plan.maxProperties;
    const fitsUnits = activeUnits <= plan.maxUnits;
    const isEligible = fitsProperties && fitsUnits;
    let recommended = false;
    if (isEligible && !recommendedAssigned) {
      recommended = true;
      recommendedAssigned = true;
    }
    return {
      ...plan,
      isEligible,
      recommended,
      ineligibleReason: isEligible
        ? null
        : !fitsUnits
          ? `Current units (${activeUnits}) exceed plan limit (${plan.maxUnits})`
          : `Current properties (${activeProperties}) exceed plan limit (${plan.maxProperties})`
    };
  });

  return {
    usage: {
      activePropertiesCount: activeProperties,
      activeUnitsCount: activeUnits,
      countingRule: 'Each active residential room, commercial shop/unit, and warehouse rentable unit counts as 1 unit.'
    },
    plans: evaluated
  };
}

export async function getOwnerSubscriptionStatus(ownerId: string) {
  const db = await getDb();
  const subRes = await db.execute({
    sql: `SELECT s.*, sp.code AS plan_code, sp.name AS plan_name, sp.monthly_price_paise,
                 sp.max_properties, sp.max_units, sp.features_json
          FROM subscriptions s
          JOIN subscription_plans sp ON sp.id = s.plan_id
          WHERE s.owner_id = ?
          ORDER BY s.created_at DESC
          LIMIT 1;`,
    args: [ownerId]
  });
  const sub = subRes.rows[0];

  const usageRes = await db.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM properties WHERE owner_id = ? AND status = 'ACTIVE') AS active_properties,
            (SELECT COUNT(*) FROM rental_units ru
             JOIN properties p ON p.id = ru.property_id
             WHERE ru.owner_id = ? AND p.status = 'ACTIVE' AND ru.occupancy_status != 'ARCHIVED') AS active_units;`,
    args: [ownerId, ownerId]
  });

  const ordersRes = await db.execute({
    sql: `SELECT so.*, sp.name AS plan_name
          FROM subscription_orders so
          JOIN subscription_plans sp ON sp.id = so.plan_id
          WHERE so.owner_id = ?
          ORDER BY so.created_at DESC
          LIMIT 20;`,
    args: [ownerId]
  });

  const invoicesRes = await db.execute({
    sql: `SELECT * FROM subscription_invoices WHERE owner_id = ? ORDER BY issued_at DESC LIMIT 20;`,
    args: [ownerId]
  });

  return {
    subscription: sub
      ? {
          id: String(sub.id),
          planId: String(sub.plan_id),
          planCode: String(sub.plan_code),
          planName: String(sub.plan_name),
          status: String(sub.status),
          durationMonths: Number(sub.duration_months),
          monthlyPricePaise: Number(sub.monthly_price_paise),
          maxProperties: Number(sub.max_properties),
          maxUnits: Number(sub.max_units),
          features: safeJson<Record<string, boolean>>(sub.features_json, {}),
          currentPeriodStart: sub.current_period_start ? String(sub.current_period_start) : null,
          currentPeriodEnd: sub.current_period_end ? String(sub.current_period_end) : null,
          gracePeriodDays: Number(sub.grace_period_days),
          graceEndsAt: sub.grace_ends_at ? String(sub.grace_ends_at) : null,
          cancelledAt: sub.cancelled_at ? String(sub.cancelled_at) : null
        }
      : null,
    usage: {
      activePropertiesCount: Number(usageRes.rows[0]?.active_properties ?? 0),
      activeUnitsCount: Number(usageRes.rows[0]?.active_units ?? 0)
    },
    orders: ordersRes.rows.map((o) => ({
      id: String(o.id),
      orderCode: String(o.order_code),
      planId: String(o.plan_id),
      planName: String(o.plan_name),
      durationMonths: Number(o.duration_months),
      amountPaise: Number(o.amount_paise),
      currency: String(o.currency),
      provider: String(o.provider),
      status: String(o.status),
      createdAt: String(o.created_at)
    })),
    invoices: invoicesRes.rows.map((inv) => ({
      id: String(inv.id),
      invoiceNumber: String(inv.invoice_number),
      subscriptionId: String(inv.subscription_id),
      amountPaise: Number(inv.amount_paise),
      taxPaise: Number(inv.tax_paise),
      totalPaise: Number(inv.total_paise),
      currency: String(inv.currency),
      issuedAt: String(inv.issued_at)
    }))
  };
}

export async function createSubscriptionCheckout(
  ownerId: string,
  input: {
    planId: string;
    durationMonths: 1 | 3 | 6 | 12;
    actionType: 'NEW' | 'RENEW' | 'UPGRADE' | 'DOWNGRADE';
  }
) {
  const db = await getDb();
  const planRes = await db.execute({
    sql: 'SELECT * FROM subscription_plans WHERE (id = ? OR code = ?) AND is_active = 1 LIMIT 1;',
    args: [input.planId, input.planId.toUpperCase()]
  });
  const planRow = planRes.rows[0];
  if (!planRow) {
    throw new NotFoundError('Subscription plan not found or inactive', 'PLAN_NOT_FOUND');
  }

  const plan = mapPlanRow(planRow as Record<string, unknown>);
  if (!plan.allowedDurations.includes(input.durationMonths)) {
    throw new BadRequestError(
      `Duration ${input.durationMonths} months is not enabled for plan ${plan.name}`,
      undefined,
      'DURATION_NOT_ALLOWED'
    );
  }

  // Enforce current usage fits target plan (critical for downgrade & initial selection)
  const usageRes = await db.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM properties WHERE owner_id = ? AND status = 'ACTIVE') AS active_properties,
            (SELECT COUNT(*) FROM rental_units ru
             JOIN properties p ON p.id = ru.property_id
             WHERE ru.owner_id = ? AND p.status = 'ACTIVE' AND ru.occupancy_status != 'ARCHIVED') AS active_units;`,
    args: [ownerId, ownerId]
  });
  const activeProps = Number(usageRes.rows[0]?.active_properties ?? 0);
  const activeUnits = Number(usageRes.rows[0]?.active_units ?? 0);

  if (activeProps > plan.maxProperties || activeUnits > plan.maxUnits) {
    throw new ConflictError(
      `Current usage (${activeProps} properties, ${activeUnits} units) exceeds ${plan.name} limits (${plan.maxProperties} properties, ${plan.maxUnits} units).`,
      undefined,
      'PLAN_ELIGIBILITY_FAILED'
    );
  }

  const amountPaise = computePlanDurationPrice(
    plan.monthlyPricePaise,
    plan.durationPricingPaise,
    input.durationMonths
  );
  const provider = env.PAYMENT_SUBSCRIPTION_PROVIDER.toUpperCase();
  const orderId = `subord_${crypto.randomUUID()}`;
  const orderCode = `SUB-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();

  const existingSubRes = await db.execute({
    sql: 'SELECT id, status FROM subscriptions WHERE owner_id = ? ORDER BY created_at DESC LIMIT 1;',
    args: [ownerId]
  });
  let subscriptionId = existingSubRes.rows[0]?.id ? String(existingSubRes.rows[0].id) : null;

  const tx = await db.transaction('write');
  try {
    if (!subscriptionId) {
      subscriptionId = `sub_${crypto.randomUUID()}`;
      const graceDays = await getDefaultGracePeriodDays(tx);
      // Pending payment NEVER activates subscription
      await tx.execute({
        sql: `INSERT INTO subscriptions (id, owner_id, plan_id, status, duration_months, grace_period_days, created_at, updated_at)
              VALUES (?, ?, ?, 'PENDING', ?, ?, ?, ?);`,
        args: [subscriptionId, ownerId, plan.id, input.durationMonths, graceDays, nowIso, nowIso]
      });
    }

    await tx.execute({
      sql: `INSERT INTO subscription_orders
        (id, order_code, owner_id, subscription_id, plan_id, duration_months, amount_paise, currency, provider, provider_order_id, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, 'PENDING', ?, ?);`,
      args: [
        orderId,
        orderCode,
        ownerId,
        subscriptionId,
        plan.id,
        input.durationMonths,
        amountPaise,
        provider,
        `gw_sub_${orderId}`,
        nowIso,
        nowIso
      ]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return {
    orderId,
    orderCode,
    subscriptionId,
    planId: plan.id,
    planName: plan.name,
    durationMonths: input.durationMonths,
    amountPaise,
    currency: 'INR',
    provider,
    isDemoMode: env.PAYMENT_SUBSCRIPTION_PROVIDER === 'demo',
    status: 'PENDING',
    note:
      env.PAYMENT_SUBSCRIPTION_PROVIDER === 'demo'
        ? 'DEMO_SIMULATED Flow A checkout (Aashrya Hub platform subscription). Pending orders do not activate subscriptions.'
        : 'Proceed with gateway checkout; activation happens only after verified webhook confirmation.'
  };
}

/**
 * Authoritative backend verification handler for Flow A subscription payments.
 * Pending or failed payments NEVER activate or extend subscription expiry.
 */
export async function processSubscriptionOrderOutcome(params: {
  orderId: string;
  outcome: 'PAID' | 'FAILED';
  providerPaymentId?: string;
}) {
  const db = await getDb();
  const tx = await db.transaction('write');

  let ownerId = '';
  try {
    const orderRes = await tx.execute({
      sql: 'SELECT * FROM subscription_orders WHERE id = ? LIMIT 1;',
      args: [params.orderId]
    });
    const order = orderRes.rows[0];
    if (!order) {
      throw new NotFoundError('Subscription order not found', 'SUBSCRIPTION_ORDER_NOT_FOUND');
    }

    ownerId = String(order.owner_id);
    if (String(order.status) === 'PAID') {
      // Idempotent guard: already processed as PAID
      await tx.commit();
      return getOwnerSubscriptionStatus(ownerId);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const subscriptionId = String(order.subscription_id);

    if (params.outcome === 'FAILED') {
      await tx.execute({
        sql: `UPDATE subscription_orders SET status = 'FAILED', updated_at = ? WHERE id = ?;`,
        args: [nowIso, params.orderId]
      });

      await tx.execute({
        sql: `INSERT INTO subscription_payments (id, subscription_order_id, subscription_id, owner_id, provider, provider_payment_id, amount_paise, currency, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', 'FAILED');`,
        args: [
          `subpay_${crypto.randomUUID()}`,
          params.orderId,
          subscriptionId,
          ownerId,
          String(order.provider),
          params.providerPaymentId ?? null,
          Number(order.amount_paise)
        ]
      });

      // Only mark PENDING subscription as FAILED; NEVER extend or shorten an already ACTIVE subscription's expiry
      await tx.execute({
        sql: `UPDATE subscriptions
              SET status = CASE WHEN status = 'PENDING' THEN 'FAILED' ELSE status END,
                  updated_at = ?
              WHERE id = ?;`,
        args: [nowIso, subscriptionId]
      });

      await tx.commit();
      return getOwnerSubscriptionStatus(ownerId);
    }

    // Verified PAID outcome
    const subRes = await tx.execute({
      sql: 'SELECT * FROM subscriptions WHERE id = ? LIMIT 1;',
      args: [subscriptionId]
    });
    const sub = subRes.rows[0];
    if (!sub) {
      throw new NotFoundError('Subscription record not found', 'SUBSCRIPTION_NOT_FOUND');
    }

    const existingEnd = sub.current_period_end ? String(sub.current_period_end) : null;
    const isActiveRenewal =
      ['ACTIVE', 'RENEWAL_DUE'].includes(String(sub.status)) && existingEnd && existingEnd > nowIso;

    const anchorDate = (isActiveRenewal ? existingEnd : nowIso).slice(0, 10);
    const periodStart = isActiveRenewal && sub.current_period_start ? String(sub.current_period_start) : nowIso;
    const nextEndDate = addMonthsClamped(anchorDate, Number(order.duration_months));
    const periodEndIso = `${nextEndDate}T23:59:59.000Z`;
    const graceDays = Number(sub.grace_period_days ?? 3);
    const graceEndMs = Date.parse(periodEndIso) + graceDays * 86400 * 1000;
    const graceEndsAtIso = new Date(graceEndMs).toISOString();

    await tx.execute({
      sql: `UPDATE subscription_orders SET status = 'PAID', updated_at = ? WHERE id = ?;`,
      args: [nowIso, params.orderId]
    });

    const subPayId = `subpay_${crypto.randomUUID()}`;
    await tx.execute({
      sql: `INSERT INTO subscription_payments (id, subscription_order_id, subscription_id, owner_id, provider, provider_payment_id, amount_paise, currency, status, paid_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', 'CONFIRMED', ?);`,
      args: [
        subPayId,
        params.orderId,
        subscriptionId,
        ownerId,
        String(order.provider),
        params.providerPaymentId ?? `demo_subpay_${crypto.randomBytes(4).toString('hex')}`,
        Number(order.amount_paise),
        nowIso
      ]
    });

    const invNumber = `INV-SUB-${now.getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    await tx.execute({
      sql: `INSERT INTO subscription_invoices (id, invoice_number, subscription_payment_id, subscription_id, owner_id, amount_paise, tax_paise, total_paise, currency, issued_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'INR', ?);`,
      args: [
        `subinv_${crypto.randomUUID()}`,
        invNumber,
        subPayId,
        subscriptionId,
        ownerId,
        Number(order.amount_paise),
        Number(order.amount_paise),
        nowIso
      ]
    });

    await tx.execute({
      sql: `UPDATE subscriptions
            SET plan_id = ?,
                status = 'ACTIVE',
                duration_months = ?,
                current_period_start = ?,
                current_period_end = ?,
                grace_ends_at = ?,
                cancelled_at = NULL,
                updated_at = ?
            WHERE id = ?;`,
      args: [
        String(order.plan_id),
        Number(order.duration_months),
        periodStart,
        periodEndIso,
        graceEndsAtIso,
        nowIso,
        subscriptionId
      ]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: 'SUBSCRIPTION_ACTIVATED',
    entityType: 'subscription_order',
    entityId: params.orderId
  });

  return getOwnerSubscriptionStatus(ownerId);
}

export async function cancelOwnerSubscription(ownerId: string) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.execute({
    sql: `UPDATE subscriptions
          SET status = 'CANCELLED', cancelled_at = ?, updated_at = ?
          WHERE id = (SELECT id FROM subscriptions WHERE owner_id = ? ORDER BY created_at DESC LIMIT 1)
            AND status IN ('ACTIVE', 'RENEWAL_DUE', 'PENDING');`,
    args: [nowIso, nowIso, ownerId]
  });

  if (res.rowsAffected === 0) {
    throw new NotFoundError('No active or pending subscription to cancel', 'SUBSCRIPTION_NOT_FOUND');
  }

  return getOwnerSubscriptionStatus(ownerId);
}

export async function sweepSubscriptionExpiries(): Promise<{ renewalDueCount: number; expiredCount: number }> {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  const renewalRes = await db.execute({
    sql: `UPDATE subscriptions
          SET status = 'RENEWAL_DUE', updated_at = ?
          WHERE status = 'ACTIVE' AND current_period_end IS NOT NULL AND current_period_end < ? AND (grace_ends_at IS NULL OR grace_ends_at >= ?);`,
    args: [nowIso, nowIso, nowIso]
  });

  const expiredRes = await db.execute({
    sql: `UPDATE subscriptions
          SET status = 'EXPIRED', updated_at = ?
          WHERE status IN ('ACTIVE', 'RENEWAL_DUE') AND grace_ends_at IS NOT NULL AND grace_ends_at < ?;`,
    args: [nowIso, nowIso]
  });

  return {
    renewalDueCount: renewalRes.rowsAffected,
    expiredCount: expiredRes.rowsAffected
  };
}

// ----------------------------------------------------------------------------
// Super Admin Plan Configuration
// ----------------------------------------------------------------------------

export async function adminCreateSubscriptionPlan(
  adminId: string,
  input: {
    code: string;
    name: string;
    description?: string;
    monthlyPricePaise: number;
    maxProperties: number;
    maxUnits: number;
    allowedDurations: number[];
    durationPricingPaise?: Record<string, number>;
    features: Record<string, boolean>;
    eligibilityRules: Record<string, unknown>;
    isVisible: boolean;
    isActive: boolean;
    sortOrder: number;
  }
) {
  const db = await getDb();
  const dup = await db.execute({
    sql: 'SELECT id FROM subscription_plans WHERE code = ? LIMIT 1;',
    args: [input.code]
  });
  if (dup.rows.length > 0) {
    throw new ConflictError(`Plan code ${input.code} already exists`, undefined, 'PLAN_CODE_EXISTS');
  }

  const id = `plan_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO subscription_plans
      (id, code, name, description, monthly_price_paise, currency, max_properties, max_units, allowed_durations_json, duration_pricing_json, features_json, eligibility_rules_json, is_visible, is_active, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      id,
      input.code,
      input.name,
      input.description ?? null,
      input.monthlyPricePaise,
      input.maxProperties,
      input.maxUnits,
      JSON.stringify(input.allowedDurations),
      JSON.stringify(input.durationPricingPaise ?? {}),
      JSON.stringify(input.features),
      JSON.stringify(input.eligibilityRules),
      input.isVisible ? 1 : 0,
      input.isActive ? 1 : 0,
      input.sortOrder,
      nowIso,
      nowIso
    ]
  });

  await recordAuditLog({
    actorUserId: adminId,
    actorRole: 'SUPER_ADMIN',
    action: 'ADMIN_PLAN_CREATED',
    entityType: 'subscription_plan',
    entityId: id,
    metadata: { code: input.code, monthlyPricePaise: input.monthlyPricePaise }
  });

  const rowRes = await db.execute({ sql: 'SELECT * FROM subscription_plans WHERE id = ? LIMIT 1;', args: [id] });
  return mapPlanRow(rowRes.rows[0] as Record<string, unknown>);
}

export async function adminUpdateSubscriptionPlan(
  adminId: string,
  planId: string,
  input: Record<string, unknown>
) {
  const db = await getDb();
  const existing = await db.execute({
    sql: 'SELECT * FROM subscription_plans WHERE id = ? LIMIT 1;',
    args: [planId]
  });
  if (existing.rows.length === 0) {
    throw new NotFoundError('Subscription plan not found', 'PLAN_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `UPDATE subscription_plans SET
            name = COALESCE(?, name),
            description = COALESCE(?, description),
            monthly_price_paise = COALESCE(?, monthly_price_paise),
            max_properties = COALESCE(?, max_properties),
            max_units = COALESCE(?, max_units),
            allowed_durations_json = COALESCE(?, allowed_durations_json),
            duration_pricing_json = COALESCE(?, duration_pricing_json),
            features_json = COALESCE(?, features_json),
            eligibility_rules_json = COALESCE(?, eligibility_rules_json),
            is_visible = COALESCE(?, is_visible),
            is_active = COALESCE(?, is_active),
            sort_order = COALESCE(?, sort_order),
            updated_at = ?
          WHERE id = ?;`,
    args: [
      (input.name as string | undefined) ?? null,
      (input.description as string | undefined) ?? null,
      (input.monthlyPricePaise as number | undefined) ?? null,
      (input.maxProperties as number | undefined) ?? null,
      (input.maxUnits as number | undefined) ?? null,
      input.allowedDurations ? JSON.stringify(input.allowedDurations) : null,
      input.durationPricingPaise ? JSON.stringify(input.durationPricingPaise) : null,
      input.features ? JSON.stringify(input.features) : null,
      input.eligibilityRules ? JSON.stringify(input.eligibilityRules) : null,
      input.isVisible !== undefined ? (input.isVisible ? 1 : 0) : null,
      input.isActive !== undefined ? (input.isActive ? 1 : 0) : null,
      (input.sortOrder as number | undefined) ?? null,
      nowIso,
      planId
    ]
  });

  await recordAuditLog({
    actorUserId: adminId,
    actorRole: 'SUPER_ADMIN',
    action: 'ADMIN_PLAN_UPDATED',
    entityType: 'subscription_plan',
    entityId: planId,
    metadata: input
  });

  const updated = await db.execute({ sql: 'SELECT * FROM subscription_plans WHERE id = ? LIMIT 1;', args: [planId] });
  return mapPlanRow(updated.rows[0] as Record<string, unknown>);
}
