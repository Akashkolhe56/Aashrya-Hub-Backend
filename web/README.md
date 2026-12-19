# Aashrya Hub — Web Frontend (`web/`)

Responsive Next.js 15 (App Router) SaaS application for Aashrya Hub covering the public product site, authentication & OTP onboarding, Owner portfolio dashboard, Tenant portal, and separately protected Super Admin console.

## Implemented Tech Stack

- **Framework**: Next.js 15 (App Router), React 19, TypeScript
- **Styling & UI**: Tailwind CSS, shadcn-style primitives (`src/components/ui/`), Lucide icons
- **Motion & React Bits**: `motion/react`, curated components adapted from `Akashkolhe56/react-bits` (`BlurText`, `CountUp`, `SpotlightCard`, `Stepper`, `AnimatedList`, `StatusMark`, `PromptBar` in `src/components/react-bits/`)
- **Design System**: `Leonxlnx/taste-skill` light SaaS tokens (`#111827` navy, `#475569` slate, `#0D9488` teal accent, `#F8FAFC` canvas, `prefers-reduced-motion`)
- **Data & Forms**: TanStack Query (`@tanstack/react-query`), React Hook Form, Zod
- **Charts**: Recharts

## Commands

```bash
npm install --legacy-peer-deps
npm run typecheck
npm test
npm run build
npm run dev
```

## Environment Variables

Create `web/.env.local` from `web/.env.example`:

- `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1`

## Security & Architecture Notes

- All financial totals, bill calculations, subscription enforcement, and payment verification happen strictly on the Node.js `backend/`.
- Web authentication uses HTTP-only cookies + readable `ah_csrf_token` sent via `X-CSRF-Token` on state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- `SUPER_ADMIN` login is completely isolated on `/admin-login` and never appears in public registration or login role selectors.
