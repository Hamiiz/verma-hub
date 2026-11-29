const base = (process.env.API_BASE_URL ?? '').replace(/\/$/, '');
if (!base) {
  console.error('API_BASE_URL is required');
  process.exit(1);
}

const checks = [
  ['GET', '/health', 200],
  ['GET', '/openapi.json', 200],
  ['GET', '/docs/', 200],
  ['GET', '/app/', 200],
  ['GET', '/api/incentives/current', 401],
  ['GET', '/api/apps', 401],
];

let failed = false;
for (const [method, path, expected] of checks) {
  try {
    const response = await fetch(`${base}${path}`, { method });
    const ok = response.status === expected;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${method} ${path} -> ${response.status} (expected ${expected})`);
    if (!ok) failed = true;
  } catch (error) {
    console.error(`FAIL ${method} ${path} -> ${error.message}`);
    failed = true;
  }
}

const spec = await fetch(`${base}/openapi.json`).then((r) => r.json()).catch(() => null);
const requiredPaths = [
  '/health',
  '/auth/miniapp',
  '/api/incentives/current',
  '/api/incentives/import',
  '/api/feedback/reply-routes',
  '/api/apps',
];
for (const path of requiredPaths) {
  const ok = Boolean(spec?.paths?.[path]);
  console.log(`${ok ? 'PASS' : 'FAIL'} OpenAPI path ${path}`);
  if (!ok) failed = true;
}

const expectedVersion = process.env.EXPECTED_VERSION;
if (expectedVersion) {
  const health = await fetch(`${base}/health`).then((r) => r.json()).catch(() => null);
  const ok = health?.version === expectedVersion;
  console.log(`${ok ? 'PASS' : 'FAIL'} Deployed version -> ${health?.version ?? 'unknown'} (expected ${expectedVersion})`);
  if (!ok) failed = true;
}

process.exit(failed ? 1 : 0);
