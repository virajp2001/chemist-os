import { config as loadEnv } from 'dotenv';
import { resolve } from 'path';

loadEnv({ path: resolve(process.cwd(), '.env') });

const apiBase = process.env.API_BASE_URL ?? 'http://localhost:8000/api/v1';

type TestResult = {
  name: string;
  status: number;
  ok: boolean;
  error?: string;
};

async function request(path: string, token?: string): Promise<Response> {
  return fetch(`${apiBase}${path}`, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  });
}

async function run() {
  const loginRes = await fetch(`${apiBase}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123', role: 'admin' })
  });

  if (!loginRes.ok) {
    const text = await loginRes.text();
    throw new Error(`Login failed (${loginRes.status}): ${text}`);
  }

  const loginData = (await loginRes.json()) as { accessToken: string };
  const token = loginData.accessToken;

  const endpointList = [
    '/users',
    '/medicines',
    '/medicines/low-stock',
    '/medicines/near-expiry?days=30',
    '/alerts',
    '/sales',
    '/payments',
    '/returns',
    '/customers',
    '/suppliers',
    '/purchase-orders',
    '/reports/sales',
    '/reports/purchases',
    '/reports/profit-loss',
    '/reports/expiry',
    '/reports/stock',
    '/reports/top-selling',
    '/reports/gst',
    '/reports/customers',
    '/reports/user-activity',
    '/dashboard/summary',
    '/dashboard/stats',
    '/dashboard/sales-chart?period=7d',
    '/dashboard/alerts',
    '/dashboard/recent-sales',
    '/dashboard/top-medicines',
    '/dashboard/stock-entries',
    '/settings',
    '/expenses',
    '/prescriptions'
  ];

  const results: TestResult[] = [];

  for (const path of endpointList) {
    try {
      const res = await request(path, token);
      results.push({ name: `GET ${path}`, status: res.status, ok: res.ok });
    } catch (err) {
      results.push({
        name: `GET ${path}`,
        status: 0,
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  }

  const customerRes = await request('/customers', token);
  if (customerRes.ok) {
    const customers = (await customerRes.json()) as Array<{ id: string }>;
    if (customers[0]?.id) {
      const history = await request(`/customers/${customers[0].id}/history`, token);
      results.push({ name: `GET /customers/${customers[0].id}/history`, status: history.status, ok: history.ok });
    }
  }

  const medicineRes = await request('/medicines', token);
  if (medicineRes.ok) {
    const meds = (await medicineRes.json()) as Array<{ id: string }>;
    if (meds[0]?.id) {
      const sub = await request(`/medicines/substitute/${meds[0].id}`, token);
      results.push({ name: `GET /medicines/substitute/${meds[0].id}`, status: sub.status, ok: sub.ok });
    }
  }

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;

  for (const r of results) {
    if (r.ok) {
      console.log(`PASS  ${r.name} -> ${r.status}`);
    } else {
      console.log(`FAIL  ${r.name} -> ${r.status}${r.error ? ` (${r.error})` : ''}`);
    }
  }

  console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((error) => {
  console.error('Smoke test failed:', error);
  process.exit(1);
});
