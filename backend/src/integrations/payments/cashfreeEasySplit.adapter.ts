import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { BadRequestError, ServiceUnavailableError } from '../../utils/appError.js';
import { timingSafeEqualHex } from '../../utils/crypto.js';
import type {
  CreateRentOrderInput,
  CreateRentOrderResult,
  ParsedWebhookEvent,
  PaymentGatewayAdapter,
  RefundInput,
  RefundResult,
  VendorOnboardingInput,
  VendorOnboardingResult
} from './types.js';

/**
 * Cashfree Easy Split adapter.
 * Implements official HMAC-SHA256 webhook signature verification and live Easy Split REST calls
 * guarded behind verified credentials AND CASHFREE_ENABLE_LIVE=true marketplace approval.
 */
export class CashfreeEasySplitAdapter implements PaymentGatewayAdapter {
  public readonly provider = 'CASHFREE' as const;

  private getBaseUrl(): string {
    return env.CASHFREE_ENV === 'production'
      ? 'https://api.cashfree.com/pg'
      : 'https://sandbox.cashfree.com/pg';
  }

  private assertConfiguredAndApproved(): void {
    if (!env.CASHFREE_CLIENT_ID || !env.CASHFREE_CLIENT_SECRET) {
      throw new ServiceUnavailableError(
        'Cashfree Easy Split credentials (CASHFREE_CLIENT_ID, CASHFREE_CLIENT_SECRET) are not configured.',
        'GATEWAY_NOT_CONFIGURED'
      );
    }
    if (!env.CASHFREE_ENABLE_LIVE) {
      throw new ServiceUnavailableError(
        'Live Cashfree Easy Split vendor API calls require approved marketplace credentials and CASHFREE_ENABLE_LIVE=true.',
        'GATEWAY_APPROVAL_REQUIRED'
      );
    }
  }

  private authHeaders(): Record<string, string> {
    return {
      'x-client-id': env.CASHFREE_CLIENT_ID,
      'x-client-secret': env.CASHFREE_CLIENT_SECRET,
      'x-api-version': '2023-08-01',
      'Content-Type': 'application/json'
    };
  }

  async createOrUpdateVendorAccount(input: VendorOnboardingInput): Promise<VendorOnboardingResult> {
    this.assertConfiguredAndApproved();
    const vendorId = `cfv_${input.ownerId.replace(/[^a-zA-Z0-9_-]/g, '')}`.slice(0, 48);
    const res = await fetch(`${this.getBaseUrl()}/easy-split/vendors`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        vendor_id: vendorId,
        status: 'ACTIVE',
        name: input.accountHolderName,
        email: `${vendorId.toLowerCase()}@vendors.aashryahub.in`,
        phone: '9999999999',
        verify_account: true,
        dashboard_access: false,
        schedule_option: 1,
        bank: {
          account_number: input.bankAccountNumber,
          account_holder: input.accountHolderName,
          ifsc: input.bankIfsc
        },
        ...(input.upiId ? { upi: { vpa: input.upiId, account_holder: input.accountHolderName } } : {})
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Cashfree Easy Split vendor onboarding failed (${res.status}): ${errText.slice(0, 240)}`,
        'GATEWAY_VENDOR_FAILED'
      );
    }

    const body = (await res.json()) as { vendor_id?: string; status?: string };
    const isActive = String(body.status ?? '').toUpperCase() === 'ACTIVE';
    return {
      vendorAccountId: body.vendor_id ?? vendorId,
      onboardingStatus: isActive ? 'APPROVED' : 'UNDER_REVIEW',
      settlementStatus: isActive ? 'ACTIVE' : 'INACTIVE',
      kycMetadata: { providerStatus: body.status ?? 'PENDING' }
    };
  }

  async createRentOrder(input: CreateRentOrderInput): Promise<CreateRentOrderResult> {
    this.assertConfiguredAndApproved();
    const amountRupees = Number((input.amountPaise / 100).toFixed(2));
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const res = await fetch(`${this.getBaseUrl()}/orders`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        order_id: input.orderCode,
        order_amount: amountRupees,
        order_currency: input.currency,
        customer_details: {
          customer_id: input.vendorAccountId,
          customer_email: input.customerEmail ?? 'tenant@aashryahub.in',
          customer_phone: input.customerPhone ?? '9999999999'
        },
        order_splits: [
          {
            vendor_id: input.vendorAccountId,
            percentage: 100
          }
        ],
        order_meta: {
          payment_methods: input.paymentChannel === 'UPI_INTENT' || input.paymentChannel === 'UPI_QR' ? 'upi' : undefined
        },
        order_note: `Rent Bill ${input.billNumber}`
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Cashfree order creation failed (${res.status}): ${errText.slice(0, 240)}`,
        'GATEWAY_ORDER_FAILED'
      );
    }

    const body = (await res.json()) as {
      cf_order_id?: string;
      payment_session_id?: string;
      order_expiry_time?: string;
    };

    return {
      providerOrderId: String(body.cf_order_id ?? input.orderCode),
      checkoutPayload: {
        mode: 'LIVE',
        channel: input.paymentChannel,
        checkoutToken: body.payment_session_id,
        expiresAt: body.order_expiry_time ?? expiresAt
      }
    };
  }

  verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | undefined>): boolean {
    const secret = env.CASHFREE_WEBHOOK_SECRET || env.CASHFREE_CLIENT_SECRET;
    if (!secret) return false;
    const signature = headers['x-webhook-signature'];
    const timestamp = headers['x-webhook-timestamp'];
    if (!signature || !timestamp) return false;

    const signedPayload = `${timestamp}${rawBody.toString('utf8')}`;
    const expected = crypto.createHmac('sha256', secret).update(signedPayload).digest('base64');
    return timingSafeEqualHex(signature, expected);
  }

  parseWebhookEvent(payload: Record<string, unknown>): ParsedWebhookEvent {
    const data = (payload.data ?? {}) as Record<string, unknown>;
    const order = (data.order ?? {}) as Record<string, unknown>;
    const payment = (data.payment ?? {}) as Record<string, unknown>;
    const type = String(payload.type ?? '');

    const orderId = String(order.order_id ?? '');
    const amountRupees = Number(payment.payment_amount ?? order.order_amount ?? NaN);
    if (!orderId || !Number.isFinite(amountRupees)) {
      throw new BadRequestError('Malformed Cashfree webhook payload', undefined, 'INVALID_WEBHOOK_PAYLOAD');
    }

    return {
      eventId: String(payment.cf_payment_id ?? `${type}_${orderId}`),
      eventType:
        type === 'PAYMENT_SUCCESS_WEBHOOK'
          ? 'PAYMENT_PAID'
          : type === 'PAYMENT_FAILED_WEBHOOK'
            ? 'PAYMENT_FAILED'
            : 'OTHER',
      orderCode: orderId,
      providerPaymentId: payment.cf_payment_id ? String(payment.cf_payment_id) : undefined,
      amountPaise: Math.round(amountRupees * 100),
      currency: String(payment.payment_currency ?? 'INR'),
      paymentMethod: 'UPI_INTENT'
    };
  }

  async initiateRefund(input: RefundInput): Promise<RefundResult> {
    this.assertConfiguredAndApproved();
    const refundId = `rfnd_${crypto.randomBytes(6).toString('hex')}`;
    const res = await fetch(`${this.getBaseUrl()}/orders/${encodeURIComponent(input.providerPaymentId)}/refunds`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        refund_amount: Number((input.amountPaise / 100).toFixed(2)),
        refund_id: refundId,
        refund_note: input.reason
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Cashfree refund API failed (${res.status}): ${errText.slice(0, 240)}`,
        'GATEWAY_REFUND_FAILED'
      );
    }

    const body = (await res.json()) as { cf_refund_id?: string; refund_status?: string };
    return {
      providerRefundId: String(body.cf_refund_id ?? refundId),
      status: String(body.refund_status ?? '').toUpperCase() === 'SUCCESS' ? 'PROCESSED' : 'PENDING'
    };
  }
}
