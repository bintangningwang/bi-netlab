import test from 'node:test';
import assert from 'node:assert/strict';
import { createCableRouter } from '../js/ui/cableRouter.js';

const SURF = 0.754;
const tables = [
  { id: 'main', x0: -1.1, x1: 1.1, z0: -0.54, z1: 0.54 },
  { id: 'B', x0: 1.92, x1: 2.78, z0: -0.28, z1: 0.38 },
];
// Dua perangkat & satu penghalang di tengah
const obstacles = [
  { x0: -0.6, x1: -0.3, z0: -0.4, z1: -0.2 }, // A
  { x0: 0.3, x1: 0.6, z0: -0.4, z1: -0.2 }, // B
  { x0: -0.15, x1: 0.15, z0: -0.45, z1: 0.1 }, // penghalang
];
const port = (x, z, nx = 0, nz = 1) => ({ pos: { x, y: SURF + 0.02, z }, normal: { x: nx, y: 0, z: nz } });
const r = createCableRouter({ tables, obstacles, surfY: SURF, floorY: 0.012 });
const inside = (p) => obstacles.some((o) => p.x > o.x0 && p.x < o.x1 && p.z > o.z0 && p.z < o.z1);

function sampleSegments(pts, step = 0.004) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

test('jalur di meja menghindari perangkat dan tegak lurus', () => {
  const routes = r.routeAll([{ id: 'k1', a: port(-0.45, -0.195), b: port(0.45, -0.195) }]);
  const pts = routes.get('k1');
  // Tanpa ujung port (yang memang menempel di perangkat), tidak ada titik yang menembus rintangan
  const body = sampleSegments(pts.slice(1, -1)).filter((p) => p.y < SURF + 0.02);
  assert.ok(body.every((p) => !inside(p)), 'kabel menembus perangkat');
  // Semua ruas horizontal sejajar sumbu x atau z
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const flat = Math.abs(a.y - b.y) < 1e-6;
    if (flat) assert.ok(Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.z - b.z) < 1e-6, `ruas miring ${JSON.stringify([a, b])}`);
  }
});

test('kabel kedua mengambil jalur sejajar, tidak menumpuk', () => {
  const routes = r.routeAll([
    { id: 'k1', a: port(-0.45, -0.195), b: port(0.45, -0.195) },
    { id: 'k2', a: port(-0.4, -0.195), b: port(0.4, -0.195) },
  ]);
  const a = sampleSegments(routes.get('k1').slice(2, -2));
  const b = sampleSegments(routes.get('k2').slice(2, -2));
  let overlap = 0;
  for (const p of b) if (a.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 0.004)) overlap++;
  assert.ok(overlap / b.length < 0.15, `tumpang tindih ${overlap}/${b.length}`);
});

test('kabel antar-meja turun ke lantai lalu naik', () => {
  const routes = r.routeAll([{ id: 'x', a: port(0.45, -0.195), b: port(2.3, 0.1, -1, 0) }]);
  const pts = routes.get('x');
  assert.ok(pts.some((p) => Math.abs(p.y - 0.012) < 1e-6), 'tidak lewat lantai');
  const floor = pts.filter((p) => Math.abs(p.y - 0.012) < 1e-6);
  assert.ok(floor.every((p) => p.x > 1.1 && p.x < 1.92), 'ruas lantai harus di celah antar-meja');
});
