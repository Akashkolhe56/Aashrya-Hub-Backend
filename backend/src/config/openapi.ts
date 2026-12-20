import { env } from './env.js';

export function buildOpenApiSpec() {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Aashrya Hub REST API',
      version: '1.0.0',
      description:
        'Authoritative backend REST API for Aashrya Hub (Web & Native Flutter Mobile). All financial calculations are performed in integer paise and all access controls are enforced server-side.'
    },
    servers: [
      {
        url: env.API_PREFIX,
        description: `Active API v1 (${env.NODE_ENV})`
      }
    ],
    tags: [
      { name: 'System', description: 'Liveness, readiness, and platform metadata' },
      { name: 'Auth', description: 'Registration, OTP verification, login, password reset, and session management' },
      { name: 'SuperAdminAuth', description: 'Private Super Admin authentication endpoints' },
      { name: 'Properties', description: 'Unified Residential, Commercial, and Warehouse property engine & dashboards' },
      { name: 'Units', description: 'Rooms, commercial shops/units, and warehouse rentable areas' },
      { name: 'Invitations', description: 'Unit invitation ID generation, rotation, preview, and tenant joining' },
      { name: 'Tenancies', description: 'Tenancy approvals, rent cycles, revisions, lease renewals, and move-out settlements' },
      { name: 'Billing', description: 'Electricity meters, backend bill calculation, partial/offline payments, and PDF receipts' },
      { name: 'Subscriptions', description: 'Owner platform subscription plans, eligibility, Flow A checkout, usage limits, and invoices' },
      { name: 'PaymentCollection', description: 'Owner settlement bank/UPI onboarding, KYC status, and settlement ledger (Flow B)' },
      { name: 'Payments', description: 'Flow B Tenant rent orders (UPI Intent/QR), signed webhooks, idempotency, and refunds' },
      { name: 'Documents', description: 'Private encrypted/signed-URL document storage and access logs' },
      { name: 'Deposits', description: 'Security deposit liability ledger, transactions, and PDF statements' },
      { name: 'Notifications', description: 'Automated reminder engine, preferences, push tokens, and delivery logs' },
      { name: 'Maintenance', description: 'Tenant maintenance requests, status updates, and activity history' },
      { name: 'Messages', description: 'Authorized Owner-Tenant conversations, attachments, and read receipts' },
      { name: 'Expenses', description: 'Property and portfolio expense tracking and category summaries' },
      { name: 'Reports', description: 'Owner financial reports (PDF/CSV export) and Super Admin platform reports' },
      { name: 'AI', description: 'Permission-scoped AI property assistant with human approval & audit logging' },
      { name: 'AdminOps', description: 'Support tickets, Super Admin owner/tenant governance, settings, and audit logs' }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        },
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'ah_access_token'
        }
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          required: ['success', 'error'],
          properties: {
            success: { type: 'boolean', enum: [false] },
            error: {
              type: 'object',
              required: ['code', 'message', 'requestId'],
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string', example: 'Request validation failed' },
                details: { type: 'array', items: { type: 'object' } },
                requestId: { type: 'string', format: 'uuid' }
              }
            }
          }
        },
        PaginationMeta: {
          type: 'object',
          required: ['page', 'limit', 'total', 'totalPages', 'hasNextPage', 'hasPreviousPage'],
          properties: {
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            total: { type: 'integer', example: 42 },
            totalPages: { type: 'integer', example: 3 },
            hasNextPage: { type: 'boolean', example: true },
            hasPreviousPage: { type: 'boolean', example: false }
          }
        }
      }
    },
    paths: {
      '/health': {
        get: {
          tags: ['System'],
          summary: 'Liveness probe',
          responses: {
            '200': {
              description: 'Service process is alive'
            }
          }
        }
      },
      '/health/ready': {
        get: {
          tags: ['System'],
          summary: 'Readiness probe including Turso/libSQL connectivity check',
          responses: {
            '200': {
              description: 'Service and database are ready'
            },
            '503': {
              description: 'Database is unreachable',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/ErrorResponse' }
                }
              }
            }
          }
        }
      },
      '/meta': {
        get: {
          tags: ['System'],
          summary: 'Public API version and non-sensitive integration mode metadata',
          responses: {
            '200': {
              description: 'API metadata'
            }
          }
        }
      },
      '/auth/register': {
        post: {
          tags: ['Auth'],
          summary: 'Register an Owner or Tenant account and send verification OTP',
          responses: { '201': { description: 'User created, pending verification' }, '409': { description: 'Duplicate email or phone' } }
        }
      },
      '/auth/otp/send': {
        post: {
          tags: ['Auth'],
          summary: 'Send or resend an OTP with cooldown enforcement',
          responses: { '200': { description: 'OTP dispatched' }, '429': { description: 'Resend cooldown active' } }
        }
      },
      '/auth/otp/verify': {
        post: {
          tags: ['Auth'],
          summary: 'Verify an OTP and activate account / issue session',
          responses: { '200': { description: 'Verified' }, '400': { description: 'Invalid or expired OTP' } }
        }
      },
      '/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Authenticate Owner or Tenant (cookies for web, JWT + refresh token for mobile)',
          responses: { '200': { description: 'Authenticated' }, '401': { description: 'Invalid credentials' }, '429': { description: 'Account temporarily locked' } }
        }
      },
      '/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Rotate refresh token and issue a fresh access token',
          responses: { '200': { description: 'Session refreshed' }, '401': { description: 'Invalid or revoked refresh token' } }
        }
      },
      '/auth/forgot-password': {
        post: {
          tags: ['Auth'],
          summary: 'Request password reset OTP without leaking account existence',
          responses: { '200': { description: 'Reset flow initiated' } }
        }
      },
      '/auth/reset-password': {
        post: {
          tags: ['Auth'],
          summary: 'Reset password with verified OTP and revoke all active sessions',
          responses: { '200': { description: 'Password updated and sessions revoked' } }
        }
      },
      '/auth/logout': {
        post: {
          tags: ['Auth'],
          summary: 'Revoke current session and clear auth cookies',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Logged out' } }
        }
      },
      '/auth/logout-all': {
        post: {
          tags: ['Auth'],
          summary: 'Revoke all sessions across all devices for current user',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'All sessions revoked' } }
        }
      },
      '/auth/me': {
        get: {
          tags: ['Auth'],
          summary: 'Get authenticated user and role profile',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Authenticated user profile' } }
        }
      },
      '/auth/me/profile': {
        patch: {
          tags: ['Auth'],
          summary: 'Update permitted Owner or Tenant profile fields',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Profile updated' } }
        }
      },
      '/auth/sessions': {
        get: {
          tags: ['Auth'],
          summary: 'List active sessions/devices for the current user',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Active sessions list' } }
        }
      },
      '/auth/sessions/{sessionId}': {
        delete: {
          tags: ['Auth'],
          summary: 'Revoke a specific device session',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Session revoked' } }
        }
      },
      '/admin/auth/login': {
        post: {
          tags: ['SuperAdminAuth'],
          summary: 'Private Super Admin login (never exposed via public signup)',
          responses: { '200': { description: 'Admin authenticated' }, '401': { description: 'Invalid credentials' }, '403': { description: 'IP denied or inactive' } }
        }
      },
      '/admin/auth/me': {
        get: {
          tags: ['SuperAdminAuth'],
          summary: 'Get current Super Admin profile (SUPER_ADMIN role required)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Admin profile' }, '403': { description: 'Forbidden for non-admin roles' } }
        }
      },
      '/properties/portfolio/overview': {
        get: {
          tags: ['Properties'],
          summary: 'Consolidated Owner portfolio overview with category, property, and date filters',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Portfolio statistics' } }
        }
      },
      '/properties': {
        get: {
          tags: ['Properties'],
          summary: 'List properties owned by the authenticated Owner',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Paginated properties' } }
        },
        post: {
          tags: ['Properties'],
          summary: 'Create a Residential, Commercial, or Warehouse property',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Property created' } }
        }
      },
      '/properties/{propertyId}': {
        get: {
          tags: ['Properties'],
          summary: 'Get full property detail (Owner-scoped)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Property detail' }, '404': { description: 'Not found' } }
        },
        patch: {
          tags: ['Properties'],
          summary: 'Update property or category-specific details',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Property updated' } }
        },
        delete: {
          tags: ['Properties'],
          summary: 'Archive property (blocked if active tenancies exist)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Property archived' }, '409': { description: 'Active tenancies exist' } }
        }
      },
      '/properties/{propertyId}/dashboard': {
        get: {
          tags: ['Properties'],
          summary: 'Property-specific dashboard with unit cards and financial totals',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Property dashboard' } }
        }
      },
      '/properties/{propertyId}/facilities': {
        post: {
          tags: ['Properties'],
          summary: 'Add a facility to a warehouse property',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Facility added' } }
        }
      },
      '/units': {
        get: {
          tags: ['Units'],
          summary: 'List rental units (rooms, shops, warehouse areas) owned by the Owner',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Paginated units' } }
        },
        post: {
          tags: ['Units'],
          summary: 'Create a rental unit with auto-generated invitation code',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Unit created' }, '409': { description: 'Duplicate code or warehouse capacity exceeded' } }
        }
      },
      '/units/{unitId}': {
        get: {
          tags: ['Units'],
          summary: 'Get unit details and tenancy history',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Unit detail' } }
        },
        patch: {
          tags: ['Units'],
          summary: 'Update rental unit fields',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Unit updated' } }
        },
        delete: {
          tags: ['Units'],
          summary: 'Archive rental unit (blocked if active tenancy exists)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Unit archived' }, '409': { description: 'Active tenancy exists' } }
        }
      },
      '/invitations': {
        get: {
          tags: ['Invitations'],
          summary: 'List unit invitations for Owner',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Invitations list' } }
        }
      },
      '/invitations/rotate': {
        post: {
          tags: ['Invitations'],
          summary: 'Rotate unit invitation ID and revoke previous active code',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'New invitation created' } }
        }
      },
      '/invitations/preview/{invitationCode}': {
        get: {
          tags: ['Invitations'],
          summary: 'Tenant previews property/unit terms and required documents using invitation code',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Invitation preview' }, '404': { description: 'Invalid code' } }
        }
      },
      '/invitations/join': {
        post: {
          tags: ['Invitations'],
          summary: 'Tenant submits joining request by invitation code',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Joining request pending Owner approval' } }
        }
      },
      '/tenancies': {
        get: {
          tags: ['Tenancies'],
          summary: 'Owner lists active and historical tenancy records',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Paginated tenancies' } }
        }
      },
      '/tenancies/my': {
        get: {
          tags: ['Tenancies'],
          summary: 'Tenant lists own active and historical tenancies',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Tenant tenancies' } }
        }
      },
      '/tenancies/{tenancyId}': {
        get: {
          tags: ['Tenancies'],
          summary: 'Authorized tenancy detail (matching Owner or matching Tenant)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Tenancy detail' }, '403': { description: 'Forbidden' } }
        }
      },
      '/tenancies/{tenancyId}/approve': {
        post: {
          tags: ['Tenancies'],
          summary: 'Owner approves joining request, activates tenancy, creates lease & deposit liability',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Tenancy activated' } }
        }
      },
      '/tenancies/{tenancyId}/reject': {
        post: {
          tags: ['Tenancies'],
          summary: 'Owner rejects joining request and rotates a fresh invitation code',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Request rejected' } }
        }
      },
      '/tenancies/{tenancyId}/rent-revision': {
        post: {
          tags: ['Tenancies'],
          summary: 'Record an auditable rent revision for an active tenancy',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Rent revised' } }
        }
      },
      '/tenancies/{tenancyId}/lease-renewal': {
        post: {
          tags: ['Tenancies'],
          summary: 'Renew lease agreement and record renewal history',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Lease renewed' } }
        }
      },
      '/tenancies/{tenancyId}/move-out': {
        post: {
          tags: ['Tenancies'],
          summary: 'Finalize move-out settlement, preserve history, free unit, and rotate invitation code',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Move-out finalized' } }
        }
      },
      '/bills/meters': {
        get: {
          tags: ['Billing'],
          summary: 'List electricity meters for Owner units',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Meters list' } }
        },
        post: {
          tags: ['Billing'],
          summary: 'Register an electricity meter for a rental unit',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Meter created' } }
        }
      },
      '/bills/meters/{meterId}/readings': {
        post: {
          tags: ['Billing'],
          summary: 'Record meter reading and compute electricity charge in paise',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Reading recorded' } }
        }
      },
      '/bills/meters/{meterId}/readings/{readingId}/correct': {
        post: {
          tags: ['Billing'],
          summary: 'Record an audited correction to an existing meter reading',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Correction recorded' } }
        }
      },
      '/bills': {
        get: {
          tags: ['Billing'],
          summary: 'List Owner bills with filters',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Paginated bills' } }
        },
        post: {
          tags: ['Billing'],
          summary: 'Generate an individual bill (DRAFT or immediate PUBLISHED)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Bill created' } }
        }
      },
      '/bills/bulk-generate': {
        post: {
          tags: ['Billing'],
          summary: 'Bulk generate monthly draft/published bills for active tenancies',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Bulk generation summary' } }
        }
      },
      '/bills/my': {
        get: {
          tags: ['Billing'],
          summary: 'Tenant lists published/paid/overdue bills (DRAFT hidden)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Tenant bills' } }
        }
      },
      '/bills/{billId}/approve-publish': {
        post: {
          tags: ['Billing'],
          summary: 'Owner approves and publishes a DRAFT bill',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Bill published' } }
        }
      },
      '/bills/{billId}/offline-payments': {
        post: {
          tags: ['Billing'],
          summary: 'Tenant reports an offline payment for Owner verification',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Offline payment pending verification' } }
        }
      },
      '/bills/payments/{paymentId}/verify': {
        post: {
          tags: ['Billing'],
          summary: 'Owner approves or rejects a Tenant-reported offline payment',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Payment verified and bill ledger updated' } }
        }
      },
      '/bills/{billId}/pdf': {
        get: {
          tags: ['Billing'],
          summary: 'Download bill PDF (authorized Owner or Tenant)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'PDF binary stream' } }
        }
      },
      '/bills/payments/{paymentId}/receipt/pdf': {
        get: {
          tags: ['Billing'],
          summary: 'Download confirmed payment receipt PDF',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'PDF binary stream' } }
        }
      },
      '/subscriptions/plans': {
        get: {
          tags: ['Subscriptions'],
          summary: 'List visible active subscription plans and durations',
          responses: { '200': { description: 'Plans catalog' } }
        }
      },
      '/subscriptions/eligibility': {
        get: {
          tags: ['Subscriptions'],
          summary: 'Evaluate Owner property/unit usage against available plans',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Eligibility report' } }
        }
      },
      '/subscriptions/me': {
        get: {
          tags: ['Subscriptions'],
          summary: 'Get Owner active subscription, usage, orders, and invoices',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Subscription details' } }
        }
      },
      '/subscriptions/checkout': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Create a Flow A subscription checkout order (Aashrya Hub merchant)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Pending subscription order created' } }
        }
      },
      '/subscriptions/cancel': {
        post: {
          tags: ['Subscriptions'],
          summary: 'Cancel Owner subscription while preserving all customer data',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Subscription cancelled' } }
        }
      },
      '/admin/subscription-plans': {
        get: {
          tags: ['Subscriptions'],
          summary: 'Super Admin lists all subscription plans',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'All plans' } }
        },
        post: {
          tags: ['Subscriptions'],
          summary: 'Super Admin creates a configurable subscription plan',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Plan created' } }
        }
      },
      '/admin/subscription-plans/{planId}': {
        patch: {
          tags: ['Subscriptions'],
          summary: 'Super Admin updates plan pricing, durations, limits, or visibility',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Plan updated' } }
        }
      },
      '/payment-collection/status': {
        get: {
          tags: ['PaymentCollection'],
          summary: 'Get Owner gateway onboarding & settlement status (masked bank account)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Gateway status' } }
        }
      },
      '/payment-collection/setup': {
        post: {
          tags: ['PaymentCollection'],
          summary: 'Onboard Owner settlement bank/UPI details to active gateway adapter',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Gateway account updated' } }
        }
      },
      '/payment-collection/settlements': {
        get: {
          tags: ['PaymentCollection'],
          summary: 'List Owner rent settlement records',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Settlement records' } }
        }
      },
      '/payments/rent/orders': {
        post: {
          tags: ['Payments'],
          summary: 'Create Flow B Tenant rent checkout order (UPI_INTENT / UPI_QR / CHECKOUT) routed to Owner account',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Order created' }, '409': { description: 'Overpayment or Owner gateway unready' } }
        }
      },
      '/payments/rent/orders/{orderId}': {
        get: {
          tags: ['Payments'],
          summary: 'Inspect authorized rent order settlement status and updated bill balance',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Rent payment order & bill settlement status' }, '404': { description: 'Order not found' } }
        }
      },
      '/payments/webhooks/{provider}': {
        post: {
          tags: ['Payments'],
          summary: 'Verify HMAC-signed gateway webhook and atomically reconcile bill & settlement ledgers',
          responses: { '200': { description: 'Webhook processed idempotently' }, '401': { description: 'Invalid signature' } }
        }
      },
      '/payments/{paymentId}/refunds': {
        post: {
          tags: ['Payments'],
          summary: 'Owner initiates full or partial refund for a gateway payment',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Refund recorded' } }
        }
      },
      '/documents/upload': {
        post: {
          tags: ['Documents'],
          summary: 'Upload private document (PDF/JPEG/PNG/WebP) with magic-byte verification',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Document stored privately' } }
        }
      },
      '/documents/{documentId}/download-url': {
        get: {
          tags: ['Documents'],
          summary: 'Issue short-lived signed URL for an authorized user',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Signed URL issued' } }
        }
      },
      '/deposits': {
        get: {
          tags: ['Deposits'],
          summary: 'Owner lists security deposit liabilities across tenancies',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Deposit liabilities summary' } }
        }
      },
      '/deposits/{depositId}/transactions': {
        post: {
          tags: ['Deposits'],
          summary: 'Record audited deposit receipt, deduction, damage charge, or refund',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Deposit transaction recorded' } }
        }
      },
      '/deposits/{depositId}/statement/pdf': {
        get: {
          tags: ['Deposits'],
          summary: 'Download security deposit statement PDF',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'PDF stream' } }
        }
      },
      '/notifications': {
        get: {
          tags: ['Notifications'],
          summary: 'List in-app notifications and unread count',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Notifications list' } }
        }
      },
      '/notifications/preferences': {
        get: {
          tags: ['Notifications'],
          summary: 'Get notification channel preferences and reminder schedule',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Preferences' } }
        },
        put: {
          tags: ['Notifications'],
          summary: 'Update notification preferences, WhatsApp consent, and reminder days',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Updated preferences' } }
        }
      },
      '/notifications/reminders/run': {
        post: {
          tags: ['Notifications'],
          summary: 'Run automated rent/lease/subscription reminder sweep with deduplication',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Sweep summary' } }
        }
      },
      '/maintenance': {
        get: {
          tags: ['Maintenance'],
          summary: 'List maintenance requests (Owner or Tenant scoped)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Paginated requests' } }
        },
        post: {
          tags: ['Maintenance'],
          summary: 'Tenant submits a maintenance request',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Request created' } }
        }
      },
      '/maintenance/{requestId}': {
        patch: {
          tags: ['Maintenance'],
          summary: 'Owner updates status, assignee, or resolution notes',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Request updated' } }
        }
      },
      '/messages/conversations': {
        get: {
          tags: ['Messages'],
          summary: 'List Owner-Tenant conversations with unread counts',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Conversations list' } }
        },
        post: {
          tags: ['Messages'],
          summary: 'Create or open a tenancy conversation',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Conversation opened' } }
        }
      },
      '/messages/conversations/{conversationId}/messages': {
        post: {
          tags: ['Messages'],
          summary: 'Send message inside an authorized conversation',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Message sent' } }
        }
      },
      '/expenses': {
        get: {
          tags: ['Expenses'],
          summary: 'List Owner property & portfolio expenses',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Paginated expenses' } }
        },
        post: {
          tags: ['Expenses'],
          summary: 'Record a property or portfolio expense',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Expense recorded' } }
        }
      },
      '/reports/property-revenue': {
        get: {
          tags: ['Reports'],
          summary: 'Property-wise revenue, expenses, and net operating cashflow (excludes deposits)',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Property revenue breakdown' } }
        }
      },
      '/reports/export': {
        get: {
          tags: ['Reports'],
          summary: 'Export Owner financial report as CSV or PDF',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'CSV or PDF download' } }
        }
      },
      '/admin/reports/overview': {
        get: {
          tags: ['Reports'],
          summary: 'Private Super Admin platform analytics & subscription metrics',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Platform overview' } }
        }
      },
      '/ai/query': {
        post: {
          tags: ['AI'],
          summary: 'Run permission-scoped natural-language query or draft message/reminder',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'AI answer or drafted action awaiting approval' } }
        }
      },
      '/ai/interactions/{interactionId}/review': {
        post: {
          tags: ['AI'],
          summary: 'Human Owner approves or rejects an AI-drafted reminder/message',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Review recorded' } }
        }
      },
      '/support/tickets': {
        get: {
          tags: ['AdminOps'],
          summary: 'List current Owner/Tenant support tickets',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Tickets list' } }
        },
        post: {
          tags: ['AdminOps'],
          summary: 'Create a support ticket',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '201': { description: 'Ticket created' } }
        }
      },
      '/admin/owners/{userId}/suspend': {
        post: {
          tags: ['AdminOps'],
          summary: 'Super Admin suspends Owner account, revokes active sessions, and logs audit event',
          security: [{ bearerAuth: [] }, { cookieAuth: [] }],
          responses: { '200': { description: 'Account suspended' } }
        }
      }
    }
  };
}
