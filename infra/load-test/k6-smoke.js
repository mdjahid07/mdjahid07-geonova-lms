// k6 load smoke test for the critical read paths (arch 14.3 gate).
// Run: k6 run -e API=http://localhost:4000 infra/load-test/k6-smoke.js
import http from 'k6/http';
import { check, sleep } from 'k6';

const API = __ENV.API || 'http://localhost:4000';

export const options = {
  stages: [
    { duration: '30s', target: 50 },
    { duration: '1m', target: 200 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    // MVP success criterion: p95 API < 300 ms.
    http_req_duration: ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  const health = http.get(`${API}/health`);
  check(health, { 'health ok': (r) => r.status === 200 });

  const courses = http.get(`${API}/v1/courses?sort=popular&limit=12`);
  check(courses, { 'catalog 200': (r) => r.status === 200 });

  const cats = http.get(`${API}/v1/categories`);
  check(cats, { 'categories 200': (r) => r.status === 200 });

  sleep(1);
}
