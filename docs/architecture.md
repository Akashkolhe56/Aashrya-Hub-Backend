# Aashrya Hub — System Architecture & Design Specification

## 1. Architectural Topology

Aashrya Hub is structured as a single monorepo with four decoupled technical projects sharing one authoritative REST API and relational database:

```
┌───────────────────────────┐        ┌───────────────────────────┐
│   web/ (Next.js App)      │        │  mobile/ (Flutter Native) │
│   - Marketing / Public    │        │  - Owner Experience       │
│   - Owner Dashboard       │        │  - Tenant Experience      │
│   - Tenant Portal         │        │  - Material 3 + Riverpod  │
│   - Private Super Admin   │        │  - Secure Token Storage   │
└─────────────┬─────────────┘        └─────────────┬─────────────┘
              │  HTTPS / REST (/api/v1/*)          │
              │  (HTTP-only cookies / Bearer JWT)  │
              └─────────────────┬──────────────────┘
                                ▼
              ┌────────────────────────────────────┐
              │  backend/ (Node.js + Express + TS) │
              │  - Auth, RBAC, Isolation Guards    │
              │  - Unified Property & Lease Engine │
              │  - Billing (Integer Paise)         │
              │  - Gateway Adapters (Flow A & B)   │
              │  - Scheduled Jobs & AI Tools       │
              └──────┬──────────────────────┬──────┘
                     │                      │
                     ▼                      ▼
       ┌──────────────────────┐   ┌─────────────────────────┐
       │ database/ (Turso)    │   │ Private Object Storage  │
       │ - libSQL / SQLite    │   │ - Cloudflare R2 / S3    │
       │ - Migrations & Seeds │   │ - Signed URLs (Private) │
       └──────────────────────┘   └─────────────────────────┘
```

### Non-Negotiable Invariants

1. **Zero Direct DB Access from Frontends**: Neither `web/` nor `mobile/` connects directly to Turso.
2. **Backend-Owned Calculations**: All rent totals, electricity consumption, proration, partial payment balances, deposit refunds, and subscription limits are computed exclusively in `backend/` using integer paise (`100 paise = ₹1`).
3. **Strict Multi-Tenant Isolation**: Every Owner query filters by authenticated `owner_id`. Every Tenant query filters by authenticated `tenant_id` and active/authorized `tenancy_id`. Cross-owner and cross-tenant access returns `403`/`404` and is audit-logged.
4. **Private Super Admin**: Super Admin has no public registration flow and operates under dedicated route guards and audit logging.
5. **Immutable Financial & Tenancy History**: Subscription expiry or tenant move-out never deletes historical tenancies, bills, payments, documents, or deposit ledger entries.

---

## 2. Unified Property Engine

Instead of building three disconnected modules, Aashrya Hub uses one `properties` + `rental_units` relational core paired with category-specific detail tables:

| Category | Terminology | Specific Capabilities |
|---|---|---|
| **Residential** | Rooms / Flats / Beds | Room number, floor, capacity, amenities, electricity rate per unit, maintenance charge, occupancy status, rotatable invitation ID |
| **Commercial** | Shops / Showrooms / Offices | Shop number, floor, area, lease duration, commercial usage category, security deposit, electricity & maintenance charges |
| **Warehouse & Industrial** | Warehouse Units / Leased Areas | Total area, measurement unit (`sqft`/`sqm`), available vs. leased area, power availability, loading/unloading bays, divisible partial-area rentals |

### Warehouse Overlapping Lease Prevention

For divisible warehouses, multiple active leases are permitted **only** if:
- Each rentable sub-area (`rental_unit` / warehouse zone) has at most one active lease for overlapping `[start_date, end_date]` ranges.
- Sum of active leased area inside a warehouse never exceeds `total_area` at any point in the requested date range.
- Enforced inside a serialized `libSQL` database transaction (`BEGIN IMMEDIATE`) before committing a lease or tenancy.

---

## 3. Payment Architecture (Strict Separation of Flows)

Aashrya Hub strictly separates platform subscription revenue from Owner rent collections:

- **Flow A — Owner Subscription**: `Owner -> Payment Gateway -> Aashrya Hub Merchant Account`
- **Flow B — Tenant Rent**: `Tenant -> Payment Gateway -> Correct Owner's Approved Vendor / Linked Settlement Account`

### Gateway Abstraction Layer

`backend/src/integrations/payments/` exposes a `PaymentGatewayAdapter` interface so the billing ledger never hardcodes one provider. Candidate providers for India marketplace split settlements:

- **Cashfree Easy Split** / **Razorpay Route**: Both support linked vendor/merchant onboarding, KYC verification, UPI Intent (Android), dynamic QR checkout (desktop), signed webhooks, and settlement tracking — subject to provider marketplace compliance approval.
- **Demo Mode (`PAYMENT_DEMO_MODE=true`)**: Clearly labeled simulated checkout and webhook testing for local development only; never treated as live payment confirmation.
- **Webhook Truth**: Frontend return URLs only trigger a status refresh; only verified, idempotent backend webhooks mutate ledger balances.

---

## 4. Private Cloud Object Storage Decision (Part 1.1)

Sensitive documents (Aadhaar, PAN, rental agreements, inspection photos, bills, receipts) require private object storage with short-lived backend-signed URLs (`300s` TTL).

| Provider | Integration | Pricing Model (Reference) | Fit for Aashrya Hub |
|---|---|---|---|
| **Cloudflare R2 (Recommended)** | S3-compatible (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`) | 10 GB/month free storage, ~$0.015/GB-month thereafter, **$0 egress fees** | Ideal for frequent PDF bill/receipt downloads and property photos without egress surprises |
| **AWS S3 (`ap-south-1` Mumbai)** | Native AWS S3 SDK | ~$0.025/GB-month + ~$0.09/GB egress after free tier | Best fallback if legal/compliance counsel mandates strict in-India region pinning (`ap-south-1`) |
| **Backblaze B2** | S3-compatible | $6/TB-month, limited free egress | Good archival option, slightly higher latency to Indian users |

**Decision**: Implement a standard **S3-compatible private storage adapter** targeting **Cloudflare R2** by default (zero egress fees) with seamless configuration switching to **AWS S3 (`ap-south-1`)** if Indian data-residency compliance requires it. Local development uses a private local filesystem adapter (`STORAGE_PROVIDER=demo`) served exclusively through authenticated backend endpoints (never public static folders).

---

## 5. Frontend Design & Cross-Platform Alignment Report (Part 2.4)

Both `Leonxlnx/taste-skill` (`design-taste-frontend` `tasteskill 2.5.1`) and `Akashkolhe56/react-bits` (`ts-tailwind` catalog) were inspected directly.

### 5.1 Taste Skill Instructions Applied (`web/`)

1. **Classification & Domain Tokens**: Classified as `software` SaaS (`<html data-type="software">`), pairing Aashrya Hub's exact brand palette (`#111827` primary navy, `#475569` secondary slate, `#0D9488` teal accent, `#F8FAFC` background, `#FFFFFF` surface, `#E2E8F0` border, `#16A34A` success, `#D97706` warning, `#DC2626` danger) with **Inter / Geist** typography and strict **zero violet/lavender** enforcement.
2. **Layout & Anti-Slop Discipline**: Fixed top navigation, equal left/right `.wrap` edges, single-system spacing scale (`4..128px`), one button pair (`.btn--primary` / `.btn--secondary`), real product UI previews rather than empty placeholder mocks, and at most one focal visual per section on marketing pages.
3. **Motion & Accessibility Rules**: `prefers-reduced-motion` support across all animations, no scroll-fade spam on data cards/tables, no 3D tilt on interactive cards, 44px minimum touch targets, visible `<label for>` elements above all form inputs, and inline field validation on submit.
4. **Browser Gate Verification**: Use Taste Skill's Node 22+ browser audit scripts (`copy-lint.mjs`, `consistency.mjs`, `perf.mjs`, `shoot.mjs`) against Chrome/Edge across `1440`, `1024`, `768`, and `390` viewports during Milestone 14.

### 5.2 React Bits (`Akashkolhe56/react-bits`) Inspection & Component Plan

Inspected the `src/ts-tailwind/` catalog (215+ components across `Animations`, `Backgrounds`, `Components`, `Micro`, `TextAnimations`).

**Useful & Selected for Integration (adapted to TypeScript, `lucide-react`, and Aashrya Hub tokens)**:

| React Bits Component (`src/ts-tailwind/...`) | Inspected Dependencies | Aashrya Hub Web Usage | Adaptations Needed |
|---|---|---|---|
| `TextAnimations/CountUp` | `motion/react` | Portfolio KPI metrics (Collected Rent, Occupancy %, Active Units) | Use `prefix="₹"`, `tabular-nums`, Indian comma grouping, reduced-motion fallback |
| `Components/SpotlightCard` | React only | Subtle hover spotlight on light-theme (`theme="light"`) SaaS feature & summary cards | Lock to `#FFFFFF` surface, `#E2E8F0` border, `#0D9488` subtle teal spotlight |
| `Components/Stepper` | `@hugeicons/react` (swap to `lucide-react`) | Owner onboarding, Tenant invitation joining, Move-out settlement wizard | Replace Hugeicons with `lucide-react`; bind to Aashrya Hub light tokens |
| `Components/AnimatedList` | `@hugeicons/react` (swap to `lucide-react`) | Real-time payment feed, notification drawer, reminder logs | Replace Hugeicons with `lucide-react`; enforce clean accessible list semantics |
| `Micro/StatusMark` | `motion/react` | Gateway KYC status, bill generation status, payment verification progress | Set `doneColor="#16A34A"`, `errorColor="#DC2626"`, teal active stroke `#0D9488` |
| `Micro/PromptBar` | `motion/react`, `@hugeicons/react` (swap to `lucide-react`) | AI Property Assistant command & query bar (`@property`, `/report`, `/draft`) | Replace violet default `#b39dff` `sparkColor` with Teal `#0D9488`; adapt to light surface |
| `TextAnimations/BlurText` | `motion/react` | Single hero headline entrance on public landing page (`trigger="load"`) | Disable tilt/loop variants; use clean `blur` entrance once on load |

**Explicitly Excluded from Dashboard Core**: Heavy WebGL backgrounds (`Ballpit`, `Hyperspeed`, `Galaxy`, `LiquidChrome`), cursor trails (`BlobCursor`, `SplashCursor`), and `TiltedCard` — excluded to preserve SaaS legibility, 60fps mobile performance, and Taste Skill's strict anti-clutter rules.

### 5.3 Flutter-Native Equivalents (`mobile/`)

React Bits and DOM/CSS libraries are **never** run inside Flutter. Brand identity (`#111827`, `#0D9488`, `#F8FAFC`, Inter typography) is mirrored using native Material 3 widgets:

| Web Component / Pattern | Flutter-Native Equivalent |
|---|---|
| `CountUp` | `TweenAnimationBuilder<double>` / `AnimatedSwitcher` with `tabularFigures` `FontFeature` |
| `SpotlightCard` | Material 3 `Card.outlined` with `InkWell` ripple & subtle elevation/border highlight |
| `Stepper` | Custom Material 3 step indicator + `PageView` / `AnimatedSize` for onboarding & move-out |
| `AnimatedList` | `SliverAnimatedList` / `ListView.separated` with native pull-to-refresh (`RefreshIndicator`) |
| `StatusMark` | `AnimatedSwitcher` + `CircularProgressIndicator` / custom `CustomPainter` checkmark |
| `PromptBar` (AI Assistant) | Native bottom input composer with `ModalBottomSheet` for `@property` & `/` quick commands |
| Dialogs / Drawers | `showModalBottomSheet` (filters, quick actions), `AlertDialog` (confirmations), `NavigationBar` + `NavigationDrawer` |
