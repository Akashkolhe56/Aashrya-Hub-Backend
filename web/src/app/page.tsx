'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  Store,
  Warehouse,
  ShieldCheck,
  ReceiptIndianRupee,
  ArrowRight,
  Lock,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest, formatInrFromPaise } from '@/lib/apiClient';
import type { SubscriptionPlan } from '@/types/api';
import { BlurText } from '@/components/react-bits/BlurText';
import { CountUp } from '@/components/react-bits/CountUp';
import { SpotlightCard } from '@/components/react-bits/SpotlightCard';
import { StatusMark } from '@/components/react-bits/StatusMark';
import { useAuth } from '@/components/providers/AppProviders';

export default function LandingPage() {
  const { user } = useAuth();

  const { data: plansData } = useQuery({
    queryKey: ['public', 'subscription-plans'],
    queryFn: () => apiRequest<{ plans: SubscriptionPlan[] }>('/subscriptions/plans'),
    retry: false,
  });

  const dashboardHref =
    user?.role === 'OWNER'
      ? '/owner'
      : user?.role === 'TENANT'
        ? '/tenant'
        : user?.role === 'SUPER_ADMIN'
          ? '/admin'
          : '/login';

  const plans = plansData?.plans ?? [];

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#111827]">
      {/* Fixed single-row header: 72px */}
      <header className="fixed inset-x-0 top-0 z-40 h-[72px] border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-6 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#111827] text-white font-semibold text-sm">
              AH
            </span>
            <span className="text-lg font-semibold tracking-tight text-[#111827]">Aashrya Hub</span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
            <a href="#capabilities" className="text-sm font-medium text-[#475569] hover:text-[#111827]">
              Capabilities
            </a>
            <a href="#settlements" className="text-sm font-medium text-[#475569] hover:text-[#111827]">
              Rent Settlement
            </a>
            <a href="#plans" className="text-sm font-medium text-[#475569] hover:text-[#111827]">
              Plans
            </a>
          </nav>

          <div className="flex items-center gap-3">
            {user ? (
              <Link
                href={dashboardHref}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F766E]"
              >
                Open Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-[44px] items-center rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#111827] hover:bg-[#F8FAFC]"
                >
                  Sign In
                </Link>
                <Link
                  href="/register"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F766E]"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="pt-[72px]">
        {/* Hero section */}
        <section className="mx-auto max-w-7xl px-6 py-14 sm:px-8 lg:py-20">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0D9488]">
                Unified Property Operating System
              </p>
              <h1 className="mt-4 text-4xl font-semibold leading-[1.12] tracking-tight text-[#111827] sm:text-5xl">
                <BlurText text="Run residential rooms, commercial shops, and warehouses from one ledger." />
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#475569] sm:text-lg">
                Automate tenant invitations, backend rent and electricity billing, partial payments, deposit
                accounting, and Owner-wise rent settlement without spreadsheets.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  href="/register?role=OWNER"
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0D9488] px-6 py-3 text-base font-medium text-white shadow-sm hover:bg-[#0F766E]"
                >
                  Start Owner Account
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/register?role=TENANT"
                  className="inline-flex min-h-[48px] items-center rounded-xl border border-[#E2E8F0] bg-white px-6 py-3 text-base font-medium text-[#111827] hover:bg-[#F8FAFC]"
                >
                  Join With Invitation ID
                </Link>
              </div>
            </div>

            {/* Live product UI preview */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-[#475569]">
                      Owner Settlement Architecture
                    </p>
                    <p className="mt-0.5 text-base font-semibold text-[#111827]">
                      Isolated Rental Ledgers & Direct Settlement
                    </p>
                  </div>
                  <StatusMark status="success" label="Verified Backend" />
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#475569]">
                      <Building2 className="h-4 w-4 text-[#0D9488]" />
                      Residential
                    </div>
                    <p className="mt-2 text-2xl font-semibold text-[#111827]">
                      <CountUp to={3} suffix=" Engine Tiers" />
                    </p>
                    <p className="mt-1 text-xs text-[#475569]">Rooms, meters, PG & flats</p>
                  </div>

                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#475569]">
                      <Store className="h-4 w-4 text-[#0D9488]" />
                      Commercial
                    </div>
                    <p className="mt-2 text-2xl font-semibold text-[#111827]">
                      <CountUp to={100} suffix="% Isolated" />
                    </p>
                    <p className="mt-1 text-xs text-[#475569]">Shops, offices & showrooms</p>
                  </div>

                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#475569]">
                      <Warehouse className="h-4 w-4 text-[#0D9488]" />
                      Warehouses
                    </div>
                    <p className="mt-2 text-2xl font-semibold text-[#111827]">
                      <CountUp to={0} suffix=" Overlaps" />
                    </p>
                    <p className="mt-1 text-xs text-[#475569]">Divisible sq.ft triggers</p>
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
                    <span>Paise-accurate partial bill reconciliation</span>
                    <span className="text-[#16A34A]">Webhook-verified</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-[#111827]">Sample Bill: ₹12,000</span>
                    <span className="text-[#475569]">Paid ₹5,000 + ₹4,000 → Due ₹3,000</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities section */}
        <section id="capabilities" className="border-t border-[#E2E8F0] bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-6 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0D9488]">
                Unified Property Engine
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#111827]">
                One backend engine across all three asset classes.
              </h2>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              <SpotlightCard>
                <Building2 className="h-6 w-6 text-[#0D9488]" />
                <h3 className="mt-4 text-lg font-semibold text-[#111827]">Residential Units</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                  Track flats, individual rooms, occupancy capacity, per-unit electricity rates, joining-date rent
                  cycles, and historic move-outs without losing past tenant data.
                </p>
              </SpotlightCard>

              <SpotlightCard>
                <Store className="h-6 w-6 text-[#0D9488]" />
                <h3 className="mt-4 text-lg font-semibold text-[#111827]">Commercial Shops</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                  Manage shop numbers, floor plans, commercial usage categories, lease durations, rent revisions,
                  and separate security deposit liability ledgers.
                </p>
              </SpotlightCard>

              <SpotlightCard>
                <Warehouse className="h-6 w-6 text-[#0D9488]" />
                <h3 className="mt-4 text-lg font-semibold text-[#111827]">Divisible Warehouses</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                  Lease whole godowns or split industrial bays across non-overlapping tenants with database triggers
                  blocking over-leased square footage.
                </p>
              </SpotlightCard>
            </div>
          </div>
        </section>

        {/* Settlement separation section */}
        <section id="settlements" className="border-t border-[#E2E8F0] bg-[#F8FAFC] py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-6 sm:px-8">
            <div className="grid gap-8 lg:grid-cols-2">
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-8">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0D9488]">
                  <ReceiptIndianRupee className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-xl font-semibold text-[#111827]">Flow A: Platform Subscription</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                  Owners subscribe to Aashrya Hub based on active property and unit limits. Subscription checkout settles
                  to Aashrya Hub and enforces unit limits strictly on the backend.
                </p>
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-8">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0D9488]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-xl font-semibold text-[#111827]">Flow B: Owner Rent Settlement</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#475569]">
                  Each Owner completes gateway onboarding (Cashfree Easy Split / Razorpay Route adapter architecture).
                  Tenant UPI Intent and QR rent payments route to that Owner’s approved settlement account.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Dynamic Plans from backend */}
        <section id="plans" className="border-t border-[#E2E8F0] bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-6 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0D9488]">
                Configurable Owner Subscriptions
              </p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#111827]">
                Transparent portfolio plans synced from platform config.
              </h2>
            </div>

            {plans.length > 0 ? (
              <div className="mt-10 grid gap-6 md:grid-cols-3">
                {plans.map((plan) => {
                  let features: string[] = [];
                  try {
                    features = JSON.parse(plan.featuresJson || '[]');
                  } catch {
                    features = [];
                  }
                  return (
                    <div
                      key={plan.id}
                      className="flex flex-col justify-between rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-6"
                    >
                      <div>
                        <h3 className="text-lg font-semibold text-[#111827]">{plan.name}</h3>
                        <p className="mt-1 text-sm text-[#475569]">{plan.description}</p>
                        <p className="mt-5 text-3xl font-semibold tabular-nums text-[#111827]">
                          {formatInrFromPaise(plan.monthlyPricePaise)}
                          <span className="text-sm font-normal text-[#475569]"> / month</span>
                        </p>
                        <p className="mt-2 text-xs font-medium text-[#0D9488]">
                          Up to {plan.maxUnits} units · {plan.maxProperties} properties
                        </p>
                        <ul className="mt-5 space-y-2 text-sm text-[#475569]">
                          {features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#16A34A]" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <Link
                        href="/register?role=OWNER"
                        className="mt-6 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#111827] px-4 py-2 text-sm font-medium text-white hover:bg-[#1F2937]"
                      >
                        Choose {plan.name}
                      </Link>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-8 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-sm text-[#475569]">
                Sign in or start the backend API server to view live subscription plans configured by Super Admin.
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white py-10">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-6 text-sm text-[#475569] sm:flex-row sm:items-center sm:px-8">
          <p>© {new Date().getFullYear()} Aashrya Hub. Built for multi-property rental operations.</p>
          <div className="flex items-center gap-6">
            <Link href="/login" className="hover:text-[#111827]">
              Owner & Tenant Sign In
            </Link>
            <Link href="/register" className="hover:text-[#111827]">
              Create Account
            </Link>
            <Link href="/admin-login" className="inline-flex items-center gap-1.5 hover:text-[#111827]">
              <Lock className="h-3.5 w-3.5" />
              Platform Admin
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
