import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-props-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');

async function registerAndVerify(
  app: ReturnType<typeof createApp>,
  email: string,
  role: 'OWNER' | 'TENANT',
  fullName: string
) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Password123!',
    fullName,
    role,
    clientType: 'mobile'
  });
  const verify = await request(app).post('/api/v1/auth/otp/verify').send({
    targetType: 'EMAIL',
    targetValue: email,
    purpose: 'REGISTER',
    code: reg.body.data.verification.demoOtp,
    clientType: 'mobile'
  });
  return verify.body.data.session.accessToken as string;
}

describe('Unified Property & Unit Management (Milestone 5)', () => {
  const app = createApp();
  let ownerAToken = '';
  let ownerBToken = '';
  let tenantToken = '';

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerAToken = await registerAndVerify(app, 'ownera.prop@aashryahub.example', 'OWNER', 'Owner Alpha');
    ownerBToken = await registerAndVerify(app, 'ownerb.prop@aashryahub.example', 'OWNER', 'Owner Beta');
    tenantToken = await registerAndVerify(app, 'tenant.prop@aashryahub.example', 'TENANT', 'Tenant User');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('creates Residential, Commercial, and Warehouse properties + units, enforces warehouse area cap, and blocks cross-owner/tenant access', async () => {
    // 1. Tenant cannot create or list Owner properties
    const tenantBlocked = await request(app)
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${tenantToken}`);
    expect(tenantBlocked.status).toBe(403);

    // 2. Owner A creates Residential property + Room
    const resProp = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'PG_ACCOMMODATION',
        name: 'Aashrya Heights',
        addressLine1: 'Kothrud Main Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411038',
        residentialDetails: {
          buildingType: 'PG',
          totalFloors: 4,
          defaultElectricityRatePaise: 800,
          defaultMaintenancePaise: 50000
        }
      });
    expect(resProp.status).toBe(201);
    const resPropId = resProp.body.data.property.id as string;

    const room1 = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        propertyId: resPropId,
        unitCode: 'Room 201',
        floorLabel: '2nd Floor',
        monthlyRentPaise: 850000,
        securityDepositPaise: 1700000,
        electricityRatePaise: 800,
        maintenanceChargePaise: 50000,
        occupancyCapacity: 2,
        amenities: ['WiFi', 'Attached Bath']
      });
    expect(room1.status).toBe(201);
    expect(room1.body.data.unit.unitCategory).toBe('RESIDENTIAL_ROOM');
    expect(room1.body.data.unit.activeInvitationCode).toMatch(/^ASH-/);

    // 3. Owner A creates Commercial property + Shop
    const comProp = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        category: 'COMMERCIAL',
        propertySubtype: 'SHOWROOM',
        name: 'Lotus Plaza',
        addressLine1: 'MG Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001',
        commercialDetails: { buildingGrade: 'A' }
      });
    expect(comProp.status).toBe(201);
    const comPropId = comProp.body.data.property.id as string;

    const shop1 = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        propertyId: comPropId,
        unitCode: 'Shop G-04',
        floorLabel: 'Ground',
        areaValue: 450,
        areaUnit: 'SQFT',
        monthlyRentPaise: 3000000,
        securityDepositPaise: 12000000,
        commercialUsageCategory: 'Cafe & Bakery'
      });
    expect(shop1.status).toBe(201);
    expect(shop1.body.data.unit.unitCategory).toBe('COMMERCIAL_UNIT');

    // 4. Owner A creates Divisible Warehouse (5,000 sqft) + Facility + 2 zones (3000 + 2000 = 5000 ok; extra 1000 blocked)
    const whProp = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        category: 'WAREHOUSE',
        propertySubtype: 'DIVISIBLE_WAREHOUSE',
        name: 'Ranjangaon Cold & Dry Godown',
        addressLine1: 'MIDC Plot 14',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '412220',
        warehouseDetails: {
          totalArea: 5000,
          measurementUnit: 'SQFT',
          powerAvailability: '100 kVA 3-Phase',
          loadingUnloadingFacilities: '2 Dock Bays'
        }
      });
    expect(whProp.status).toBe(201);
    const whPropId = whProp.body.data.property.id as string;

    const fac = await request(app)
      .post(`/api/v1/properties/${whPropId}/facilities`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ facilityType: 'POWER', label: '125 kVA DG Backup' });
    expect(fac.status).toBe(201);

    const whZoneA = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        propertyId: whPropId,
        unitCode: 'Bay A',
        areaValue: 3000,
        areaUnit: 'SQFT',
        monthlyRentPaise: 7500000,
        isDivisible: true
      });
    expect(whZoneA.status).toBe(201);

    const whZoneB = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        propertyId: whPropId,
        unitCode: 'Bay B',
        areaValue: 2000,
        areaUnit: 'SQFT',
        monthlyRentPaise: 5000000,
        isDivisible: true
      });
    expect(whZoneB.status).toBe(201);

    const whOverflow = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        propertyId: whPropId,
        unitCode: 'Bay C Overflow',
        areaValue: 500,
        areaUnit: 'SQFT',
        monthlyRentPaise: 1500000,
        isDivisible: true
      });
    expect(whOverflow.status).toBe(409);
    expect(whOverflow.body.error.code).toBe('WAREHOUSE_AREA_CAPACITY_EXCEEDED');

    // 5. Portfolio overview & property dashboard
    const portfolio = await request(app)
      .get('/api/v1/properties/portfolio/overview')
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(portfolio.status).toBe(200);
    expect(portfolio.body.data.totalProperties).toBe(3);
    expect(portfolio.body.data.totalUnits).toBe(4);
    expect(portfolio.body.data.vacantUnits).toBe(4);

    const whDash = await request(app)
      .get(`/api/v1/properties/${whPropId}/dashboard`)
      .set('Authorization', `Bearer ${ownerAToken}`);
    expect(whDash.status).toBe(200);
    expect(whDash.body.data.units.length).toBe(2);
    expect(whDash.body.data.property.facilities.length).toBe(1);

    // 6. Strict cross-Owner isolation: Owner B cannot view, edit, or add units to Owner A's properties
    const crossPropGet = await request(app)
      .get(`/api/v1/properties/${resPropId}`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossPropGet.status).toBe(404);

    const crossPropDash = await request(app)
      .get(`/api/v1/properties/${whPropId}/dashboard`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(crossPropDash.status).toBe(404);

    const crossUnitCreate = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({
        propertyId: resPropId,
        unitCode: 'Hijack Room',
        monthlyRentPaise: 100000
      });
    expect(crossUnitCreate.status).toBe(404);

    const ownerBPortfolio = await request(app)
      .get('/api/v1/properties/portfolio/overview')
      .set('Authorization', `Bearer ${ownerBToken}`);
    expect(ownerBPortfolio.status).toBe(200);
    expect(ownerBPortfolio.body.data.totalProperties).toBe(0);
  });
});
