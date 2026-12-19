import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';
import { areaUnitEnum } from '../properties/properties.validators.js';

export const unitStatusEnum = z.enum(['VACANT', 'OCCUPIED', 'PARTIALLY_LEASED', 'MAINTENANCE', 'ARCHIVED']);

export const createUnitSchema = z.object({
  propertyId: z.string().trim().min(3),
  unitCode: z.string().trim().min(1).max(60),
  floorLabel: z.string().trim().max(40).optional(),
  areaValue: z.number().positive().optional(),
  areaUnit: areaUnitEnum.optional(),
  monthlyRentPaise: z.number().int().min(0),
  securityDepositPaise: z.number().int().min(0).default(0),
  electricityRatePaise: z.number().int().min(0).default(0),
  maintenanceChargePaise: z.number().int().min(0).default(0),
  occupancyCapacity: z.number().int().min(1).max(100).default(1),
  commercialUsageCategory: z.string().trim().max(100).optional(),
  amenities: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  description: z.string().trim().max(1000).optional(),
  isDivisible: z.boolean().default(false)
});

export const updateUnitSchema = z.object({
  unitCode: z.string().trim().min(1).max(60).optional(),
  floorLabel: z.string().trim().max(40).nullable().optional(),
  areaValue: z.number().positive().nullable().optional(),
  areaUnit: areaUnitEnum.nullable().optional(),
  monthlyRentPaise: z.number().int().min(0).optional(),
  securityDepositPaise: z.number().int().min(0).optional(),
  electricityRatePaise: z.number().int().min(0).optional(),
  maintenanceChargePaise: z.number().int().min(0).optional(),
  occupancyCapacity: z.number().int().min(1).max(100).optional(),
  commercialUsageCategory: z.string().trim().max(100).nullable().optional(),
  amenities: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  occupancyStatus: unitStatusEnum.optional()
});

export const listUnitsQuerySchema = paginationQuerySchema.extend({
  propertyId: z.string().trim().min(3).optional(),
  category: z.enum(['RESIDENTIAL_ROOM', 'COMMERCIAL_UNIT', 'WAREHOUSE_UNIT']).optional(),
  occupancyStatus: unitStatusEnum.optional(),
  search: z.string().trim().max(100).optional()
});

export const unitIdParamsSchema = z.object({
  unitId: z.string().trim().min(3)
});
