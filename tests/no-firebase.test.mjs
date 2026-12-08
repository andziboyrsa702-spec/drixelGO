import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SCAN_DIRS = ['packages', 'apps', 'supabase', '.github'];
const FORBIDDEN_PATTERNS = [
  /from\s+['"]firebase\//,
  /require\(['"]firebase\//,
  /BOOTSTRAPPED_ADMIN_EMAIL/,
  /cloudfunctions\.net/,
  /firebaseApp/,
  /firebaseConfig/,
  /onAuthStateChanged/,
  /onSnapshot\s*\(/,
  /serverTimestamp\s*\(/,
  /runTransaction\s*\(/,
  /SUPABASE_SERVICE_ROLE_KEY/,
];

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(ts|tsx|js|mjs|cjs|yml|yaml|json)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('zero Firebase SDK dependencies in any workspace package.json', () => {
  const pkgPaths = [
    'package.json',
    'packages/shared/package.json',
    'apps/passenger/package.json',
    'apps/driver/package.json',
    'apps/control/package.json',
  ];
  for (const rel of pkgPaths) {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    assert.equal(pkg.dependencies?.firebase, undefined, `${rel} must not depend on firebase`);
    assert.equal(pkg.devDependencies?.firebase, undefined, `${rel} must not devDepend on firebase`);
  }
});

test('zero obsolete Firebase config or rules files remain in repository root', () => {
  const removed = [
    '.firebaserc',
    'firebase.json',
    'firebase-applet-config.json',
    'firebase-blueprint.json',
    'firestore.rules',
    'firestore.indexes.json',
    'storage.rules',
    'functions',
    'packages/shared/src/firebase.ts',
    'packages/shared/src/firebaseConfig.ts',
    'apps/passenger/src/firebase.ts',
    'apps/driver/src/firebase.ts',
  ];
  for (const rel of removed) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} should have been removed`);
  }
});

test('zero Firebase imports or service-role key exposure in client applications', () => {
  const violations = [];
  for (const dir of SCAN_DIRS) {
    for (const file of walkFiles(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      const content = fs.readFileSync(file, 'utf8');
      for (const pattern of FORBIDDEN_PATTERNS) {
        if (pattern.source === 'SUPABASE_SERVICE_ROLE_KEY' && rel.startsWith('supabase/functions/')) {
          continue; // Service-role key is server-only inside Supabase Edge Functions
        }
        if (pattern.test(content)) {
          violations.push(`${rel} matched ${pattern}`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], `Found forbidden Firebase or secret references:\n${violations.join('\n')}`);
});
