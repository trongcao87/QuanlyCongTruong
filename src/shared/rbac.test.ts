import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasPermission,
  hasEffectivePermission,
  getDefaultPermissionsForRole,
  canAccessSite,
  hasTeamTab,
  canViewWorkerPii,
  normalizeVietnamesePhone,
  maskCccd,
  maskBankAccount,
} from './rbac';
import { pinSchema, phoneSchema } from './types';
import {
  SEED_HOLIDAYS_2026,
  SEED_WORKERS,
  SEED_TEAMS,
  SEED_SITES,
  SEED_MANAGEMENT_ACCOUNTS,
  SEED_OT_POLICIES,
} from './seedData';

test('RBAC role permissions match Section 2 specification', () => {
  assert.equal(hasPermission('WORKER', 'attendance:self'), true);
  assert.equal(hasPermission('WORKER', 'web_admin:access'), false);
  assert.equal(hasPermission('WORKER', 'approval:level1'), false);

  assert.equal(hasPermission('TEAM_LEADER', 'approval:level1'), true);
  assert.equal(hasPermission('TEAM_LEADER', 'approval:final'), false);

  assert.equal(hasPermission('ENGINEER', 'web_admin:access'), true);
  assert.equal(hasPermission('ENGINEER', 'timesheet:edit_lock'), false);

  assert.equal(hasPermission('COMMANDER', 'approval:final'), true);
  assert.equal(hasPermission('COMMANDER', 'timesheet:edit_lock'), true);
  assert.equal(hasPermission('COMMANDER', 'payroll:manage'), false);

  assert.equal(hasPermission('ACCOUNTANT', 'payroll:manage'), true);
  assert.equal(hasPermission('ACCOUNTANT', 'documents:pii_view'), true);
  assert.equal(hasPermission('ACCOUNTANT', 'sites:configure'), false);

  assert.equal(hasPermission('ADMIN', 'sites:configure'), true);
  assert.equal(hasPermission('ADMIN', 'accounts:manage'), true);
  assert.equal(hasPermission('ADMIN', 'audit:view'), true);
});

test('Per-account granular permission overrides take precedence over role defaults', () => {
  // Commander granted custom payroll:manage permission
  const upgradedCommander = {
    role: 'COMMANDER' as const,
    permissions: [...getDefaultPermissionsForRole('COMMANDER'), 'payroll:manage' as const],
  };
  assert.equal(hasEffectivePermission(upgradedCommander, 'payroll:manage'), true);
  assert.equal(hasEffectivePermission(upgradedCommander, 'accounts:manage'), false);

  // Sub-admin restricted from accounts:manage
  const restrictedAdmin = {
    role: 'ADMIN' as const,
    permissions: getDefaultPermissionsForRole('ADMIN').filter((p) => p !== 'accounts:manage'),
  };
  assert.equal(hasEffectivePermission(restrictedAdmin, 'sites:configure'), true);
  assert.equal(hasEffectivePermission(restrictedAdmin, 'accounts:manage'), false);
});

test('Site scope supports all-sites flag, multi-site assignment, and role fallback', () => {
  assert.equal(canAccessSite({ role: 'ADMIN', siteId: 'site-ct01' }, 'site-ct02'), true);
  assert.equal(canAccessSite({ role: 'ACCOUNTANT', siteId: 'site-ct01' }, 'site-ct02'), true);
  assert.equal(canAccessSite({ role: 'COMMANDER', siteId: 'site-ct01' }, 'site-ct01'), true);
  assert.equal(canAccessSite({ role: 'COMMANDER', siteId: 'site-ct01' }, 'site-ct02'), false);
  assert.equal(canAccessSite({ role: 'WORKER', siteId: 'site-ct01' }, 'site-ct02'), false);

  // Explicit multi-site assignment for cross-site engineer
  assert.equal(
    canAccessSite({ role: 'ENGINEER', allSitesAccess: false, assignedSiteIds: ['site-ct01', 'site-ct02'] }, 'site-ct02'),
    true
  );
  assert.equal(
    canAccessSite({ role: 'ENGINEER', allSitesAccess: false, assignedSiteIds: ['site-ct01'] }, 'site-ct02'),
    false
  );
  // Explicit single-site restricted admin
  assert.equal(
    canAccessSite({ role: 'ADMIN', allSitesAccess: false, assignedSiteIds: ['site-ct02'] }, 'site-ct01'),
    false
  );
  assert.equal(
    canAccessSite({ role: 'ADMIN', allSitesAccess: false, assignedSiteIds: ['site-ct02'] }, 'site-ct02'),
    true
  );
});

test('Mobile Team Tab visibility and PII access rules', () => {
  assert.equal(hasTeamTab('WORKER'), false);
  assert.equal(hasTeamTab('TEAM_LEADER'), true);
  assert.equal(hasTeamTab('ENGINEER'), true);

  assert.equal(canViewWorkerPii({ id: 'u1', role: 'WORKER' }, 'u1'), true);
  assert.equal(canViewWorkerPii({ id: 'u1', role: 'WORKER' }, 'u2'), false);
  assert.equal(canViewWorkerPii({ id: 'cmd1', role: 'COMMANDER' }, 'u2'), false);
  assert.equal(
    canViewWorkerPii({ id: 'cmd1', role: 'COMMANDER', permissions: ['documents:pii_view'] }, 'u2'),
    true
  );
  assert.equal(canViewWorkerPii({ id: 'acc1', role: 'ACCOUNTANT' }, 'u2'), true);
  assert.equal(canViewWorkerPii({ id: 'adm1', role: 'ADMIN' }, 'u2'), true);
});

test('Vietnamese phone normalization, masking, and PIN strength rules', () => {
  assert.equal(normalizeVietnamesePhone('+84 901.234-567'), '0901234567');
  assert.equal(normalizeVietnamesePhone('0987 654 321'), '0987654321');
  assert.equal(normalizeVietnamesePhone('12345'), null);

  assert.equal(phoneSchema.safeParse('+84 901 000 006').success, true);
  assert.equal(phoneSchema.safeParse('0901').success, false);

  assert.equal(pinSchema.safeParse('000000').success, false);
  assert.equal(pinSchema.safeParse('123456').success, false);
  assert.equal(pinSchema.safeParse('246810').success, true);

  assert.equal(maskCccd('079092004512'), '079******512');
  assert.equal(maskBankAccount('19034567891234'), '**********1234');
});

test('Multi-site seed dataset includes 2 sites (CT-01 & CT-02), 4 teams, 29 workers including test worker CN-099, 11 holidays, and management accounts', () => {
  assert.equal(SEED_SITES.length, 2);
  assert.equal(SEED_TEAMS.length, 4);
  assert.equal(SEED_WORKERS.length, 29);
  assert.ok(SEED_WORKERS.some((w) => w.phone === '0909888999' && w.role === 'WORKER'));
  assert.equal(SEED_HOLIDAYS_2026.length, 11);
  assert.equal(SEED_OT_POLICIES.length, 2);
  assert.ok(SEED_MANAGEMENT_ACCOUNTS.length >= 5);
});
