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
 * Implements official HMAC-SHA256 webhook signature verification and guards live API calls
 * behind verified credentials and marketplace Route activation.
 */
export class RazorpayRouteAdapter implements PaymentGatewayAdapter {
  public readonly provider = 'RAZORPAY' as const;

  private assertConfigured(): void {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      throw new ServiceUnavailableError(
        'Razorpay Route credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured.',
        'GATEWAY_NOT_CONFIGURED'
      );
    }
  }

  async createOrUpdateVendorAccount(_input: VendorOnboardingInput): Promise<VendorOnboardingResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Live Razorpay Route linked-account onboarding requires approved Route credentials.',
      'GATEWAY_APPROVAL_REQUIRED'
    );
  }

  async createRentOrder(_input: CreateRentOrderInput): Promise<CreateRentOrderResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Live Razorpay Route order creation requires approved Route credentials.',
      'GATEWAY_APPROVAL_REQUIRED'
    );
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

  async initiateRefund(_input: RefundInput): Promise<RefundResult> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Live Razorpay Route refund API requires approved Route credentials.',
      'GATEWAY_APPROVAL_REQUIRED'
    );
  }
}
