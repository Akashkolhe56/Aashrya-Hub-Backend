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
 * Implements official HMAC-SHA256 webhook signature verification and guards live API calls
 * behind verified credentials and marketplace approval.
 */
export class CashfreeEasySplitAdapter implements PaymentGatewayAdapter {
  public readonly provider = 'CASHFREE' as const;

  private assertConfigured(): void {
    if (!env.CASHFREE_CLIENT_ID || !env.CASHFREE_CLIENT_SECRET) {
      throw new ServiceUnavailableError(
        'Cashfree Easy Split credentials (CASHFREE_CLIENT_ID, CASHFREE_CLIENT_SECRET) are not configured.',
        'GATEWAY_NOT_CONFIGURED'
      );
    }
  }

  async createOrUpdateVendorAccount(_input: VendorOnboardingInput): Promise<VendorOnboardingResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Live Cashfree Easy Split vendor API calls require approved marketplace credentials and partner activation.',
      'GATEWAY_APPROVAL_REQUIRED'
    );
  }

  async createRentOrder(_input: CreateRentOrderInput): Promise<CreateRentOrderResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Live Cashfree Easy Split order creation requires approved marketplace credentials.',
      'GATEWAY_APPROVAL_REQUIRED'
    );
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

  async initiateRefund(_input: RefundInput): Promise<RefundResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Live Cashfree refund API requires approved marketplace credentials.',
      'GATEWAY_APPROVAL_REQUIRED'
    );
  }
}
