import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

// Charge HTTP en lecture seule. Cible de préproduction uniquement, jamais la production.
const baseUrl = (__ENV.LOAD_TEST_BASE_URL || '').replace(/\/$/, '');
const singleCookie = __ENV.LOAD_TEST_COOKIE || '';
const cookies = __ENV.LOAD_TEST_COOKIES
  ? JSON.parse(__ENV.LOAD_TEST_COOKIES)
  : (singleCookie ? [singleCookie] : []);
const paths = (__ENV.LOAD_TEST_PATHS || '/api/me').split(',').map(x => x.trim()).filter(Boolean);
const full = __ENV.LOAD_TEST_PROFILE === 'full';
const maxVus = full ? 1000 : Math.min(Number(__ENV.LOAD_TEST_VUS || 10), 10);
const duration = __ENV.LOAD_TEST_DURATION || '2m';
const errors = new Rate('http_errors');
const latency = new Trend('endpoint_latency', true);
const requests = new Counter('http_requests');

if (__ENV.ALLOW_LOAD_TEST !== 'true') throw new Error('Arrêt de sécurité : définissez ALLOW_LOAD_TEST=true après avoir vérifié que la cible est un environnement de test.');
if (!baseUrl) throw new Error('LOAD_TEST_BASE_URL est obligatoire.');
if (/gestion-p5z4\.onrender\.com/i.test(baseUrl)) throw new Error('La production ISMAGLOBAL est interdite comme cible de ce test.');
if (!/^https?:\/\//i.test(baseUrl)) throw new Error('LOAD_TEST_BASE_URL doit être une URL HTTP(S).');
if (paths.length === 0 || paths.some(p => !p.startsWith('/api/') || p.includes('..'))) throw new Error('LOAD_TEST_PATHS doit contenir uniquement des chemins API absolus /api/... sans traversal.');
if (!Array.isArray(cookies) || cookies.some(c => typeof c !== 'string' || !c.trim())) throw new Error('LOAD_TEST_COOKIES doit être un tableau JSON de cookies de session valides.');
if (full && cookies.length < 1000) throw new Error('Le profil 1 000 VU exige 1 000 sessions de test distinctes dans LOAD_TEST_COOKIES.');
if (!full && cookies.length < 1) throw new Error('Fournissez LOAD_TEST_COOKIE ou LOAD_TEST_COOKIES avec une session de test.');

export const options = {
  stages: full
    ? [
        { duration: '3m', target: 100 },
        { duration: '3m', target: 250 },
        { duration: '4m', target: 500 },
        { duration: '3m', target: 750 },
        { duration: '3m', target: 1000 },
        { duration: '3m', target: 1000 },
        { duration: '2m', target: 0 },
      ]
    : [
        { duration: '30s', target: maxVus },
        { duration, target: maxVus },
        { duration: '15s', target: 0 },
      ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000', 'p(99)<2500'],
    http_errors: ['rate<0.01'],
  },
};

export default function () {
  const path = paths[(__ITER + __VU - 1) % paths.length];
  const cookie = cookies[(__VU - 1) % cookies.length];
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
