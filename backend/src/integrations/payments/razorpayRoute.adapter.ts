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
 * Razorpay Route adapter.
 * Implements official HMAC-SHA256 webhook signature verification and live Razorpay Route REST calls
 * guarded behind verified credentials AND RAZORPAY_ENABLE_LIVE=true marketplace Route approval.
 */
export class RazorpayRouteAdapter implements PaymentGatewayAdapter {
  public readonly provider = 'RAZORPAY' as const;
  private readonly baseUrl = 'https://api.razorpay.com';

  private assertConfiguredAndApproved(): void {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new ServiceUnavailableError(
        'Razorpay Route credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured.',
        'GATEWAY_NOT_CONFIGURED'
      );
    }
    if (!env.RAZORPAY_ENABLE_LIVE) {
      throw new ServiceUnavailableError(
        'Live Razorpay Route API calls require approved Route marketplace credentials and RAZORPAY_ENABLE_LIVE=true.',
        'GATEWAY_APPROVAL_REQUIRED'
      );
    }
  }

  private authHeaders(): Record<string, string> {
    const basic = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`, 'utf8').toString('base64');
    return {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/json'
    };
  }

  async createOrUpdateVendorAccount(input: VendorOnboardingInput): Promise<VendorOnboardingResult> {
    this.assertConfiguredAndApproved();
    const res = await fetch(`${this.baseUrl}/v2/accounts`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        email: `owner-${input.ownerId.slice(0, 12)}@vendors.aashryahub.in`,
        phone: '9999999999',
        type: 'route',
        reference_id: input.ownerId,
        legal_business_name: input.accountHolderName,
        business_type: 'individual',
        contact_name: input.accountHolderName,
        profile: { category: 'housing', subcategory: 'property_management' }
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Razorpay Route linked account creation failed (${res.status}): ${errText.slice(0, 240)}`,
        'GATEWAY_VENDOR_FAILED'
      );
    }

    const body = (await res.json()) as { id?: string; status?: string };
    const isActivated = String(body.status ?? '').toLowerCase() === 'activated';
    return {
      vendorAccountId: String(body.id ?? `acc_${input.ownerId}`),
      onboardingStatus: isActivated ? 'APPROVED' : 'UNDER_REVIEW',
      settlementStatus: isActivated ? 'ACTIVE' : 'INACTIVE',
      kycMetadata: { providerStatus: body.status ?? 'created' }
    };
  }

  async createRentOrder(input: CreateRentOrderInput): Promise<CreateRentOrderResult> {
    this.assertConfiguredAndApproved();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const res = await fetch(`${this.baseUrl}/v1/orders`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.orderCode,
        notes: {
          orderCode: input.orderCode,
          billNumber: input.billNumber
        },
        transfers: [
          {
            account: input.vendorAccountId,
            amount: input.amountPaise,
            currency: input.currency,
            on_hold: 0
          }
        ]
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Razorpay Route order creation failed (${res.status}): ${errText.slice(0, 240)}`,
        'GATEWAY_ORDER_FAILED'
      );
    }

    const body = (await res.json()) as { id?: string };
    return {
      providerOrderId: String(body.id ?? input.orderCode),
      checkoutPayload: {
        mode: 'LIVE',
        channel: input.paymentChannel,
        checkoutToken: body.id,
        expiresAt
      }
    };
  }

  verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | undefined>): boolean {
    const secret = env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret) return false;
    const signature = headers['x-razorpay-signature'];
    if (!signature) return false;

    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return timingSafeEqualHex(signature, expected);
  }

  parseWebhookEvent(payload: Record<string, unknown>): ParsedWebhookEvent {
    const event = String(payload.event ?? '');
    const payEntity = ((payload.payload as Record<string, unknown> | undefined)?.payment as Record<string, unknown> | undefined)?.entity as
      | Record<string, unknown>
      | undefined;

    const orderCode = String((payEntity?.notes as Record<string, unknown> | undefined)?.orderCode ?? '');
    const amountPaise = Number(payEntity?.amount ?? NaN);
    if (!orderCode || !Number.isSafeInteger(amountPaise)) {
      throw new BadRequestError('Malformed Razorpay webhook payload', undefined, 'INVALID_WEBHOOK_PAYLOAD');
    }

    return {
      eventId: String(payEntity?.id ?? `${event}_${orderCode}`),
      eventType:
        event === 'payment.captured'
          ? 'PAYMENT_PAID'
          : event === 'payment.failed'
            ? 'PAYMENT_FAILED'
            : 'OTHER',
      orderCode,
      providerOrderId: payEntity?.order_id ? String(payEntity.order_id) : undefined,
      providerPaymentId: payEntity?.id ? String(payEntity.id) : undefined,
      amountPaise,
      currency: String(payEntity?.currency ?? 'INR'),
      paymentMethod: 'UPI_INTENT'
    };
  }

  async initiateRefund(input: RefundInput): Promise<RefundResult> {
    this.assertConfiguredAndApproved();
    const res = await fetch(`${this.baseUrl}/v1/payments/${encodeURIComponent(input.providerPaymentId)}/refund`, {
      method: 'POST',
      headers: this.authHeaders(),
      body: JSON.stringify({
        amount: input.amountPaise,
        notes: { reason: input.reason }
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Razorpay Route refund failed (${res.status}): ${errText.slice(0, 240)}`,
        'GATEWAY_REFUND_FAILED'
      );
    }

    const body = (await res.json()) as { id?: string; status?: string };
    return {
      providerRefundId: String(body.id ?? `rfnd_${Date.now()}`),
      status: String(body.status ?? '').toLowerCase() === 'processed' ? 'PROCESSED' : 'PENDING'
    };
  }
}
