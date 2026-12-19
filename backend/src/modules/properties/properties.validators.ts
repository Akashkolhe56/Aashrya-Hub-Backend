import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const propertyCategoryEnum = z.enum(['RESIDENTIAL', 'COMMERCIAL', 'WAREHOUSE']);
export const areaUnitEnum = z.enum(['SQFT', 'SQM']);

const residentialDetailsSchema = z.object({
  buildingType: z.string().trim().max(80).optional(),
  totalFloors: z.number().int().min(0).max(200).optional(),
  defaultElectricityRatePaise: z.number().int().min(0).default(0),
  defaultMaintenancePaise: z.number().int().min(0).default(0),
  houseRules: z.string().trim().max(2000).optional(),
  requiredDocuments: z.array(z.string().trim().min(1).max(60)).max(20).optional()
});

const commercialDetailsSchema = z.object({
  buildingGrade: z.string().trim().max(80).optional(),
  defaultElectricityRatePaise: z.number().int().min(0).default(0),
  defaultMaintenancePaise: z.number().int().min(0).default(0),
  commercialRules: z.string().trim().max(2000).optional(),
  requiredDocuments: z.array(z.string().trim().min(1).max(60)).max(20).optional()
});

const warehouseDetailsSchema = z.object({
  totalArea: z.number().positive('Warehouse total area must be greater than 0'),
  measurementUnit: areaUnitEnum.default('SQFT'),
  defaultRentRatePaise: z.number().int().min(0).default(0),
  defaultSecurityDepositPaise: z.number().int().min(0).default(0),
  powerAvailability: z.string().trim().max(250).optional(),
  loadingUnloadingFacilities: z.string().trim().max(500).optional(),
  accessDetails: z.string().trim().max(500).optional(),
  leaseConditions: z.string().trim().max(2000).optional(),
  requiredDocuments: z.array(z.string().trim().min(1).max(60)).max(20).optional()
});

export const createPropertySchema = z
  .object({
    category: propertyCategoryEnum,
    propertySubtype: z.string().trim().min(2).max(80),
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(2000).optional(),
    addressLine1: z.string().trim().min(2).max(250),
    addressLine2: z.string().trim().max(250).optional(),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(3).max(20),
    country: z.string().trim().min(2).max(10).default('IN'),
    totalAreaValue: z.number().positive().optional(),
    totalAreaUnit: areaUnitEnum.optional(),
    ownershipInfo: z.string().trim().max(500).optional(),
    residentialDetails: residentialDetailsSchema.optional(),
    commercialDetails: commercialDetailsSchema.optional(),
    warehouseDetails: warehouseDetailsSchema.optional()
  })
  .superRefine((data, ctx) => {
    if (data.category === 'WAREHOUSE' && !data.warehouseDetails && !data.totalAreaValue) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['warehouseDetails', 'totalArea'],
        message: 'Warehouse properties require warehouseDetails.totalArea (or totalAreaValue)'
      });
    }
  });

export const updatePropertySchema = z.object({
  propertySubtype: z.string().trim().min(2).max(80).optional(),
  name: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  addressLine1: z.string().trim().min(2).max(250).optional(),
  addressLine2: z.string().trim().max(250).nullable().optional(),
  city: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  postalCode: z.string().trim().min(3).max(20).optional(),
  country: z.string().trim().min(2).max(10).optional(),
  totalAreaValue: z.number().positive().nullable().optional(),
  totalAreaUnit: areaUnitEnum.nullable().optional(),
  ownershipInfo: z.string().trim().max(500).nullable().optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  residentialDetails: residentialDetailsSchema.partial().optional(),
  commercialDetails: commercialDetailsSchema.partial().optional(),
  warehouseDetails: warehouseDetailsSchema.partial().optional()
});

export const listPropertiesQuerySchema = paginationQuerySchema.extend({
  category: propertyCategoryEnum.optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'),
  city: z.string().trim().max(100).optional(),
  search: z.string().trim().max(100).optional()
});

export const portfolioFilterQuerySchema = z.object({
  category: propertyCategoryEnum.optional(),
  propertyId: z.string().trim().min(3).optional(),
  dateFrom: z.string().trim().optional(),
  dateTo: z.string().trim().optional()
});

export const propertyIdParamsSchema = z.object({
  propertyId: z.string().trim().min(3)
});

export const addWarehouseFacilitySchema = z.object({
  facilityType: z.string().trim().min(2).max(60),
  label: z.string().trim().min(2).max(120),
  details: z.string().trim().max(500).optional()
});

export const facilityParamsSchema = z.object({
  propertyId: z.string().trim().min(3),
  facilityId: z.string().trim().min(3)
});
