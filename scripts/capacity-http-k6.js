import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const base = (__ENV.LOAD_TEST_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const errors = new Rate('app_errors');
const healthLatency = new Trend('health_latency', true);
const apiLatency = new Trend('api_auth_latency', true);

export const options = {
  stages: [
    { duration: '1m', target: 100 },
    { duration: '2m', target: 250 },
    { duration: '2m', target: 500 },
    { duration: '2m', target: 750 },
    { duration: '3m', target: 1000 },
    { duration: '3m', target: 1000 },
    { duration: '1m', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
    app_errors: ['rate<0.01'],
    health_latency: ['p(95)<500'],
    api_auth_latency: ['p(95)<1000'],
  },
};

export default function () {
  const health = http.get(base + '/health', { timeout: '10s', tags: { endpoint: 'health' } });
  healthLatency.add(health.timings.duration);
  const healthOk = check(health, {
    'health HTTP 200': r => r.status === 200,
    'database connected': r => {
      try { return r.json('database') === 'connected'; } catch (_) { return false; }
    },
  });
  errors.add(!healthOk);

  const api = http.get(base + '/api/me', { timeout: '10s', tags: { endpoint: 'api-auth' } });
  apiLatency.add(api.timings.duration);
  const apiOk = check(api, {
    'API protégée répond sans erreur serveur': r => r.status >= 200 && r.status < 500,
    'API ne retourne pas 5xx': r => r.status < 500,
  });
  errors.add(!apiOk);
  sleep(1);
}
