import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules enforces all Eight Pillars and covers every blueprint collection', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

  assert.match(rules, /rules_version\s*=\s*'2'/);
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /email_verified == true/);
  assert.match(rules, /function isValidId\(/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /existing\(\)\.status != 'completed'/);
  assert.match(rules, /allow update, delete: if false;/);

  const requiredMatches = [
    'match /users/{userId}',
    'match /private/{docId}',
    'match /organizations/{orgId}',
    'match /members/{memberId}',
    'match /vehicles/{vehicleId}',
    'match /inspections/{inspectionId}',
    'match /referenceScans/{refId}',
    'match /damages/{damageId}',
    'match /testRuns/{runId}',
    'match /annotations/{annotationId}',
    'match /auditLogs/{logId}',
    'match /settings/{settingId}',
  ];

  for (const m of requiredMatches) {
    assert.ok(rules.includes(m), `Missing rules match block: ${m}`);
  }

  assert.ok(Object.keys(blueprint.firestore).length >= 12);
});

test('Dirty Dozen security invariants are structurally guarded in rules', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // 1. Cross-tenant isolation via active member gate
  assert.match(rules, /isActiveMember\(orgId\)/);
  // 2. Unverified email write blocked
  assert.match(rules, /function isVerified\(\)/);
  // 3. Identity spoofing blocked
  assert.match(rules, /incoming\(\)\.createdBy == request\.auth\.uid/);
  // 4. Shadow field injection blocked via hasOnly
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
  // 5. Path ID poisoning blocked
  assert.match(rules, /isValidId\(vehicleId\)/);
  // 6. Value poisoning blocked via size bounds
  assert.match(rules, /data\.plate\.size\(\) <= 20/);
  // 7. Timestamp forgery blocked
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  // 8. Immutability enforced
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  // 9. Terminal state locked
  assert.match(rules, /existing\(\)\.status != 'completed'/);
  // 10. PII isolated to owner/admin
  assert.match(rules, /match \/private\/\{docId\}[\s\S]*?isOwner\(userId\)/);
  // 11. Audit logs append-only
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/);
  // 12. Role escalation blocked via admin/manager check on members update
  assert.match(rules, /match \/members\/\{memberId\}[\s\S]*?isOrgAdminOrManager\(orgId\)/);
});
