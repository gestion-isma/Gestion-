import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

// Test de lecture uniquement. Ne lancez jamais ce scénario sur la base de production.
const baseUrl = (__ENV.LOAD_TEST_BASE_URL || '').replace(/\\/$/, '');
const cookie = __ENV.LOAD_TEST_COOKIE || '';
const paths = (__ENV.LOAD_TEST_PATHS || '/api/me').split(',').map(x => x.trim()).filter(Boolean);
const full = __ENV.LOAD_TEST_PROFILE === 'full';
const vus = Number(__ENV.LOAD_TEST_VUS || (full ? 500 : 10));
const duration = __ENV.LOAD_TEST_DURATION || (full ? '10m' : '2m');
const errors = new Rate('http_errors');
const latency = new Trend('endpoint_latency', true);
const requests = new Counter('http_requests');

if (__ENV.ALLOW_LOAD_TEST !== 'true') throw new Error('Arrêt de sécurité : définissez ALLOW_LOAD_TEST=true après avoir vérifié que la cible est un environnement de test.');
if (!baseUrl) throw new Error('LOAD_TEST_BASE_URL est obligatoire.');
if (!cookie) throw new Error('LOAD_TEST_COOKIE est obligatoire : fournissez une session de test authentifiée.');
if (/gestion-p5z4\\.onrender\\.com/i.test(baseUrl)) throw new Error('La production ISMAGLOBAL est interdite comme cible de ce test.');
if (!/^https?:\\/\\//i.test(baseUrl)) throw new Error('LOAD_TEST_BASE_URL doit être une URL HTTP(S).');
if (paths.some(p => !p.startsWith('/api/') || p.includes('..'))) throw new Error('LOAD_TEST_PATHS doit contenir uniquement des chemins API absolus /api/... sans traversal.');

export const options = {
  stages: full
    ? [{ duration: '3m', target: 100 }, { duration: '3m', target: 250 }, { duration: '4m', target: 500 }, { duration: '3m', target: 500 }, { duration: '2m', target: 0 }]
    : [{ duration: '30s', target: Math.min(vus, 10) }, { duration, target: Math.min(vus, 10) }, { duration: '15s', target: 0 }],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
    http_errors: ['rate<0.01'],
  },
};

export default function () {
  const path = paths[(__ITER + __VU - 1) % paths.length];
  const response = http.get(baseUrl + path, {
    headers: { Cookie: cookie, Accept: 'application/json' },
    tags: { endpoint: path },
    timeout: '15s',
  });
  requests.add(1);
  latency.add(response.timings.duration, { endpoint: path });
  const ok = check(response, {
    'réponse HTTP 2xx': r => r.status >= 200 && r.status < 300,
    'pas de réponse serveur 5xx': r => r.status < 500,
  });
  errors.add(!ok);
  sleep(1);
}
