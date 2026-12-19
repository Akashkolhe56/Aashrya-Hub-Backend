export type UserRole = 'OWNER' | 'TENANT' | 'SUPER_ADMIN';

export type PropertyCategory = 'RESIDENTIAL' | 'COMMERCIAL' | 'WAREHOUSE';

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export interface AuthUser {
  id: string;
  role: UserRole;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  avatarUrl?: string | null;
}

export interface SessionRecord {
  id: string;
  clientType: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  lastActiveAt: string | null;
  isCurrent?: boolean;
}

export interface PortfolioOverview {
  totalProperties: number;
  byCategory?: {
    residential: number;
    commercial: number;
    warehouse: number;
  };
  totalUnits: number;
  occupiedUnits: number;
  vacantUnits: number;
  activeTenants?: number;
  activeTenantsCount?: number;
  totalBilledPaise?: number;
  totalCollectedPaise?: number;
  totalOutstandingPaise?: number;
  overdueRentPaise?: number;
  partiallyPaidBillsCount?: number;
  upcomingLeaseExpiries?: unknown[];
  financials?: {
    totalBilledPaise: number;
    totalCollectedPaise: number;
    totalOutstandingPaise: number;
    overdueAmountPaise: number;
    partialBillsCount: number;
    upcomingBillsCount?: number;
  };
  expiringLeasesCount?: number;
  recentPayments: PaymentRecord[];
}

export interface PropertyRecord {
  id: string;
  ownerId: string;
  name: string;
  category: PropertyCategory;
  propertyType: string;
  description: string | null;
  addressLine1: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  totalAreaSqft: number | null;
  status: string;
  createdAt: string;
  unitCount?: number;
  occupiedCount?: number;
}

export interface UnitRecord {
  id: string;
  propertyId: string;
  ownerId: string;
  unitType: string;
  unitNumber: string;
  floor: string | null;
  areaSqft: number | null;
  measurementUnit: string | null;
  monthlyRentPaise: number;
  securityDepositPaise: number;
  maintenanceChargePaise: number;
  electricityRatePaisePerUnit: number;
  occupancyCapacity: number | null;
  occupancyStatus: string;
  isDivisibleSpace: boolean;
  commercialUsageCategory: string | null;
  amenitiesJson: string | null;
  description: string | null;
  status: string;
  currentTenancy?: {
    id: string;
    tenantName: string;
    status: string;
    outstandingPaise?: number;
    nextDueDate?: string;
  } | null;
}

export interface InvitationRecord {
  id: string;
  unitId: string;
  propertyId: string;
  invitationCode: string;
  status: string;
  expiresAt: string | null;
  createdAt: string;
  unitNumber?: string;
  propertyName?: string;
}

export interface TenancyRecord {
  id: string;
  propertyId: string;
  unitId: string;
  ownerId: string;
  tenantId: string;
  status: string;
  joiningDate: string;
  leaseStartDate: string | null;
  leaseEndDate: string | null;
  monthlyRentPaise: number;
  securityDepositPaise: number;
  leasedAreaSqft: number | null;
  occupantsCount: number | null;
  billingCycleDay: number | null;
  nextDueDate: string | null;
  propertyName?: string;
  unitNumber?: string;
  tenantName?: string;
  tenantEmail?: string;
  tenantPhone?: string;
  outstandingPaise?: number;
}

export interface BillItemRecord {
  id: string;
  itemType: string;
  description: string;
  quantity: number;
  unitRatePaise: number;
  amountPaise: number;
}

export interface BillRecord {
  id: string;
  tenancyId: string;
  propertyId: string;
  unitId: string;
  ownerId: string;
  tenantId: string;
  billNumber: string;
  billingPeriodStart: string;
  billingPeriodEnd: string;
  dueDate: string;
  status: string;
  subtotalPaise: number;
  previousOutstandingPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalAmountPaise: number;
  paidAmountPaise: number;
  outstandingAmountPaise: number;
  currency: string;
  propertyName?: string;
  unitNumber?: string;
  tenantName?: string;
  items?: BillItemRecord[];
}

export interface MeterRecord {
  id: string;
  propertyId: string;
  unitId: string | null;
  meterNumber: string;
  meterType: string;
  ratePaisePerUnit: number;
  latestReading: number | null;
  status: string;
}

export interface PaymentRecord {
  id: string;
  billId: string;
  tenancyId: string;
  ownerId: string;
  tenantId: string;
  amountPaise: number;
  currency: string;
  paymentMode: string;
  paymentChannel: string;
  verificationStatus: string;
  status: string;
  gatewayProvider: string | null;
  gatewayPaymentId: string | null;
  referenceNumber: string | null;
  paidAt: string | null;
  createdAt: string;
  isDemoMode?: boolean;
  tenantName?: string;
  billNumber?: string;
  propertyName?: string;
}

export interface SubscriptionPlan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  monthlyPricePaise: number;
  maxUnits: number;
  maxProperties: number;
  isVisible: boolean;
  durationsMonthsJson: string;
  featuresJson: string;
}

export interface OwnerSubscription {
  id: string;
  planId: string;
  planName: string;
  planCode: string;
  status: string;
  durationMonths: number;
  startAt: string;
  endAt: string;
  graceEndsAt: string | null;
  usage: {
    unitsUsed: number;
    maxUnits: number;
    propertiesUsed: number;
    maxProperties: number;
  };
}

export interface GatewayCollectionAccount {
  id: string;
  gatewayProvider: string;
  onboardingStatus: string;
  settlementStatus: string;
  accountHolderName: string;
  maskedAccountNumber: string;
  ifscCode: string;
  upiId: string | null;
  isDemoMode: boolean;
  directQrEnabled: boolean;
}

export interface DepositRecord {
  id: string;
  tenancyId: string;
  propertyId: string;
  unitId: string;
  ownerId: string;
  tenantId: string;
  expectedAmountPaise: number;
  heldAmountPaise: number;
  refundedAmountPaise: number;
  deductedAmountPaise: number;
  status: string;
  propertyName?: string;
  unitNumber?: string;
  tenantName?: string;
}

export interface MaintenanceRecord {
  id: string;
  propertyId: string;
  unitId: string | null;
  tenancyId: string | null;
  title: string;
  category: string;
  priority: string;
  description: string;
  status: string;
  assignedTo: string | null;
  estimatedCostPaise: number | null;
  actualCostPaise: number | null;
  createdAt: string;
  propertyName?: string;
  unitNumber?: string;
}

export interface ExpenseRecord {
  id: string;
  propertyId: string;
  categoryId: string;
  categoryName?: string;
  propertyName?: string;
  amountPaise: number;
  expenseDate: string;
  paymentMethod: string;
  description: string;
}

export interface DocumentRecord {
  id: string;
  ownerId: string;
  propertyId: string | null;
  tenancyId: string | null;
  documentCategory: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  isSensitive: boolean;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  title: string;
  body: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  subject: string;
  category: string;
  priority: string;
  status: string;
  description: string;
  createdAt: string;
  ownerEmail?: string;
}
