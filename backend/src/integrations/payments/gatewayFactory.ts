import { env } from '../../config/env.js';
import { BadRequestError } from '../../utils/appError.js';
import { CashfreeEasySplitAdapter } from './cashfreeEasySplit.adapter.js';
import { DemoGatewayAdapter } from './demoGateway.adapter.js';
import { RazorpayRouteAdapter } from './razorpayRoute.adapter.js';
import type { GatewayProviderCode, PaymentGatewayAdapter } from './types.js';

const adapters: Record<GatewayProviderCode, PaymentGatewayAdapter> = {
  DEMO: new DemoGatewayAdapter(),
  CASHFREE: new CashfreeEasySplitAdapter(),
  RAZORPAY: new RazorpayRouteAdapter()
};

export function getRentGatewayAdapter(providerOverride?: string): PaymentGatewayAdapter {
  const code = (providerOverride ?? env.PAYMENT_RENT_PROVIDER).toUpperCase() as GatewayProviderCode;
  const adapter = adapters[code];
  if (!adapter) {
    throw new BadRequestError(`Unsupported payment gateway provider: ${code}`, undefined, 'UNSUPPORTED_GATEWAY');
  }
  return adapter;
}
