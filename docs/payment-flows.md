# Aashrya Hub — Payment Flows Architecture

## Strict Separation of Payment Flows

Aashrya Hub strictly separates platform SaaS billing from Tenant rent collection:

1. **Flow A — Owner Subscriptions (`subscriptions.service.ts`)**:
   - **Direction**: `Owner -> Payment Gateway -> Aashrya Hub Merchant Account`
   - **Tables**: `subscription_plans`, `subscriptions`, `subscription_orders`, `subscription_payments`, `subscription_invoices`, `subscription_usage`.

2. **Flow B — Tenant Rent Collection (`paymentCollection.service.ts`, `payments.service.ts`)**:
   - **Direction**: `Tenant -> Payment Gateway -> Specific Owner's Approved Vendor Settlement Account`
   - **Gateway Abstraction (`backend/src/integrations/payments/`)**:
     - `PaymentGatewayAdapter` interface decouples the billing engine from any single provider.
     - Supported adapter modules: `DemoGatewayAdapter` (dev/test only), `CashfreeEasySplitAdapter`, and `RazorpayRouteAdapter`.
     - Live Cashfree/Razorpay order creation and vendor onboarding stay guarded until verified marketplace credentials & provider approval are supplied.
   - **Owner Setup vs. Optional Direct UPI QR**:
     - Gateway onboarding stores masked bank details (`last4`, IFSC) and `vendor_account_id` in `gateway_accounts` and requires `onboarding_status = 'APPROVED'` and `settlement_status = 'ACTIVE'` before online checkout orders are permitted.
     - Uploading a personal UPI QR image is tracked separately (`custom_upi_qr_document_id`) as a manual direct-UPI option and never substitutes for gateway-verified settlement.
   - **Checkout, Webhooks & Security**:
     - Frontend return URLs never mark a payment successful.
     - Webhooks require valid HMAC signatures against raw request bodies, unique `idempotency_key` deduplication, strict `amount_paise` + `currency = 'INR'` validation, and atomic updates to `payments`, `bills`, `payment_orders`, and `settlement_records`.
