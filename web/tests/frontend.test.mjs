import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const webRoot = path.resolve(import.meta.dirname, '..');

test('all 7 React Bits adapted components exist and contain zero violet/purple styling', () => {
  const expected = [
    'BlurText.tsx',
    'CountUp.tsx',
    'SpotlightCard.tsx',
    'Stepper.tsx',
    'AnimatedList.tsx',
    'StatusMark.tsx',
    'PromptBar.tsx',
  ];

  for (const file of expected) {
    const full = path.join(webRoot, 'src', 'components', 'react-bits', file);
    assert.equal(fs.existsSync(full), true, `Missing adapted React Bit component: ${file}`);
    const content = fs.readFileSync(full, 'utf8');
    assert.equal(/#b39dff|violet-|purple-/i.test(content), false, `${file} contains forbidden violet/purple token`);
  }
});

test('public registration and login pages never expose SUPER_ADMIN role option', () => {
  const registerPage = fs.readFileSync(path.join(webRoot, 'src', 'app', '(auth)', 'register', 'page.tsx'), 'utf8');
  const loginPage = fs.readFileSync(path.join(webRoot, 'src', 'app', '(auth)', 'login', 'page.tsx'), 'utf8');
  assert.equal(registerPage.includes('SUPER_ADMIN'), false);
  assert.equal(loginPage.includes('SUPER_ADMIN'), false);
});

test('all required portal route entry points exist', () => {
  const routes = [
    'src/app/page.tsx',
    'src/app/(auth)/login/page.tsx',
    'src/app/(auth)/register/page.tsx',
    'src/app/(auth)/verify-otp/page.tsx',
    'src/app/(auth)/forgot-password/page.tsx',
    'src/app/(auth)/admin-login/page.tsx',
    'src/app/owner/page.tsx',
    'src/app/owner/properties/page.tsx',
    'src/app/owner/properties/[propertyId]/page.tsx',
    'src/app/owner/tenants/page.tsx',
    'src/app/owner/tenancies/[tenancyId]/page.tsx',
    'src/app/owner/billing/page.tsx',
    'src/app/owner/payments/page.tsx',
    'src/app/owner/subscriptions/page.tsx',
    'src/app/owner/deposits/page.tsx',
    'src/app/owner/maintenance/page.tsx',
    'src/app/owner/expenses/page.tsx',
    'src/app/owner/reports/page.tsx',
    'src/app/owner/notifications/page.tsx',
    'src/app/owner/messages/page.tsx',
    'src/app/owner/ai/page.tsx',
    'src/app/owner/settings/page.tsx',
    'src/app/tenant/page.tsx',
    'src/app/tenant/join/page.tsx',
    'src/app/tenant/bills/page.tsx',
    'src/app/tenant/payments/page.tsx',
    'src/app/tenant/deposit/page.tsx',
    'src/app/tenant/documents/page.tsx',
    'src/app/tenant/maintenance/page.tsx',
    'src/app/tenant/messages/page.tsx',
    'src/app/tenant/notifications/page.tsx',
    'src/app/tenant/profile/page.tsx',
    'src/app/admin/page.tsx',
    'src/app/admin/owners/page.tsx',
    'src/app/admin/plans/page.tsx',
    'src/app/admin/webhooks/page.tsx',
    'src/app/admin/support/page.tsx',
    'src/app/admin/audit-logs/page.tsx',
    'src/app/admin/settings/page.tsx',
  ];

  for (const rel of routes) {
    assert.equal(fs.existsSync(path.join(webRoot, rel)), true, `Missing route file: ${rel}`);
  }
});
