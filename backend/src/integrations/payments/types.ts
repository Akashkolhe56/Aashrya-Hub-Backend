export type GatewayProviderCode = 'DEMO' | 'CASHFREE' | 'RAZORPAY';

export type PaymentChannel = 'UPI_INTENT' | 'UPI_QR' | 'CHECKOUT';

export interface VendorOnboardingInput {
  ownerId: string;
  accountHolderName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName?: string;
  upiId?: string;
}

export interface VendorOnboardingResult {
  vendorAccountId: string;
  onboardingStatus: 'PENDING' | 'KYC_REQUIRED' | 'UNDER_REVIEW' | 'APPROVED';
  settlementStatus: 'INACTIVE' | 'ACTIVE';
  kycMetadata: Record<string, unknown>;
}

export interface CreateRentOrderInput {
  orderCode: string;
  vendorAccountId: string;
  amountPaise: number;
  currency: 'INR';
  paymentChannel: PaymentChannel;
  customerEmail: string | null;
  customerPhone: string | null;
  billNumber: string;
}

export interface CreateRentOrderResult {
  providerOrderId: string;
  checkoutPayload: {
    mode: 'DEMO_SIMULATED' | 'LIVE';
    channel: PaymentChannel;
    upiIntentUri?: string;
    upiQrData?: string;
    checkoutToken?: string;
    expiresAt: string;
  };
}

export interface ParsedWebhookEvent {
  eventId: string;
  eventType: 'PAYMENT_PAID' | 'PAYMENT_FAILED' | 'SETTLEMENT_PROCESSED' | 'OTHER';
  orderCode: string;
  providerOrderId?: string;
  providerPaymentId?: string;
  amountPaise: number;
  currency: string;
  paymentMethod?: 'UPI_INTENT' | 'UPI_QR' | 'CARD' | 'NETBANKING';
  feePaise?: number;
  taxPaise?: number;
  providerSettlementId?: string;
}

export interface RefundInput {
  providerPaymentId: string;
  amountPaise: number;
  reason: string;
}

export interface RefundResult {
  providerRefundId: string;
  status: 'PENDING' | 'PROCESSED';
}

export interface PaymentGatewayAdapter {
  readonly provider: GatewayProviderCode;
  createOrUpdateVendorAccount(input: VendorOnboardingInput): Promise<VendorOnboardingResult>;
  createRentOrder(input: CreateRentOrderInput): Promise<CreateRentOrderResult>;
  verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | undefined>): boolean;
  parseWebhookEvent(payload: Record<string, unknown>): ParsedWebhookEvent;
  initiateRefund(input: RefundInput): Promise<RefundResult>;
}
