// Perutean kabel yang rapi: jalur tegak lurus di permukaan meja (A* di grid 1 cm),
// menghindari badan perangkat, meminimalkan belokan, dan menyebar kabel ke jalur
// sejajar. Kabel antar-meja turun dari tepi meja, merambat di lantai, lalu naik lagi.
// Modul ini murni (tanpa three.js) sehingga bisa diuji di Node.

const CELL = 0.01; // 1 cm
const TURN_COST = 10; // setara 10 cm jalur lurus: kabel lebih suka sedikit belokan
const OCC_COST = 6; // sel yang sudah dilewati kabel lain (dan tetangganya)
const EDGE_MARGIN = 0.03; // jarak minimum dari tepi meja

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * @param {object} o
 * @param {{id:string,x0:number,x1:number,z0:number,z1:number}[]} o.tables  area permukaan meja
 * @param {{x0:number,x1:number,z0:number,z1:number}[]} o.obstacles      tapak perangkat (sudah diperbesar)
 * @param {number} o.surfY   tinggi permukaan meja
 * @param {number} o.floorY  tinggi kabel di lantai
 */
export function createCableRouter({ tables, obstacles, surfY, floorY }) {
  const inObstacle = (x, z) => obstacles.some((o) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1);
  const tableOf = (x, z) => tables.find((t) => x >= t.x0 - 0.005 && x <= t.x1 + 0.005 && z >= t.z0 - 0.005 && z <= t.z1 + 0.005) || null;

  // Grid per meja
  const grids = new Map();
  for (const t of tables) {
    const nx = Math.round((t.x1 - t.x0) / CELL);
    const nz = Math.round((t.z1 - t.z0) / CELL);
    const blocked = new Uint8Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = t.x0 + (i + 0.5) * CELL;
        const z = t.z0 + (j + 0.5) * CELL;
        const nearEdge = x < t.x0 + EDGE_MARGIN || x > t.x1 - EDGE_MARGIN || z < t.z0 + EDGE_MARGIN || z > t.z1 - EDGE_MARGIN;
        blocked[j * nx + i] = nearEdge || inObstacle(x, z) ? 1 : 0;
      }
    }
    grids.set(t.id, { t, nx, nz, blocked });
  }

  const cellOf = (g, x, z) => [
    Math.min(g.nx - 1, Math.max(0, Math.floor((x - g.t.x0) / CELL))),
    Math.min(g.nz - 1, Math.max(0, Math.floor((z - g.t.z0) / CELL))),
  ];
  const centerOf = (g, i, j) => [g.t.x0 + (i + 0.5) * CELL, g.t.z0 + (j + 0.5) * CELL];

  /** Cari sel bebas terdekat (bila titik jatuh di sel terblokir). */
  function nearestFree(g, i, j) {
    if (!g.blocked[j * g.nx + i]) return [i, j];
    for (let r = 1; r < 40; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const a = i + di;
          const b = j + dj;
          if (a >= 0 && b >= 0 && a < g.nx && b < g.nz && !g.blocked[b * g.nx + a]) return [a, b];
        }
      }
    }
    return [i, j];
  }

  /** A* 4-arah dengan penalti belok dan biaya okupansi. Mengembalikan daftar sel [i,j]. */
  function astar(g, s, e, occ) {
    const N = g.nx * g.nz;
    const cost = new Float32Array(N * 4).fill(Infinity);
    const prev = new Int32Array(N * 4).fill(-1);
    const heap = new MinHeap();
    const h = (i, j) => Math.abs(i - e[0]) + Math.abs(j - e[1]);
    const sIdx = s[1] * g.nx + s[0];
    for (let d = 0; d < 4; d++) {
      cost[sIdx * 4 + d] = 0;
      heap.push(h(s[0], s[1]), sIdx * 4 + d);
    }
    const goal = e[1] * g.nx + e[0];
    let found = -1;
    while (heap.size) {
      const [f, state] = heap.pop();
      const cell = state >> 2;
      const d = state & 3;
      const c = cost[state];
      if (f - h(cell % g.nx, (cell / g.nx) | 0) > c + 1e-6) continue;
      if (cell === goal) {
        found = state;
        break;
      }
      const ci = cell % g.nx;
      const cj = (cell / g.nx) | 0;
      for (let nd = 0; nd < 4; nd++) {
        const ni = ci + DIRS[nd][0];
        const nj = cj + DIRS[nd][1];
        if (ni < 0 || nj < 0 || ni >= g.nx || nj >= g.nz) continue;
        const ncell = nj * g.nx + ni;
        if (g.blocked[ncell] && ncell !== goal) continue;
        const step = 1 + (nd !== d ? TURN_COST : 0) + (occ.get(ncell) || 0);
        const nc = c + step;
        const ns = ncell * 4 + nd;
        if (nc < cost[ns]) {
          cost[ns] = nc;
          prev[ns] = state;
          heap.push(nc + h(ni, nj), ns);
        }
      }
    }
    if (found < 0) return null;
    const cells = [];
    for (let st = found; st >= 0; st = prev[st]) {
      const cell = st >> 2;
      if (!cells.length || cells[cells.length - 1] !== cell) cells.push(cell);
    }
    cells.reverse();
    return cells.map((c) => [c % g.nx, (c / g.nx) | 0]);
  }

  function markOcc(g, cells, occ) {
    for (const [i, j] of cells) {
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const a = i + di;
          const b = j + dj;
          if (a < 0 || b < 0 || a >= g.nx || b >= g.nz) continue;
          const k = b * g.nx + a;
          occ.set(k, Math.max(occ.get(k) || 0, di === 0 && dj === 0 ? OCC_COST : OCC_COST / 2));
        }
      }
    }
  }

  /** Titik keluar port: maju searah normal sampai bebas dari perangkat. */
  function stubOf(port) {
    const n = port.normal;
    const len = Math.hypot(n.x, n.z) || 1;
    const dx = n.x / len;
    const dz = n.z / len;
    let d = 0.03;
    while (d < 0.4 && inObstacle(port.pos.x + dx * d, port.pos.z + dz * d)) d += 0.005;
    d += 0.02;
    return { x: port.pos.x + dx * d, z: port.pos.z + dz * d };
  }

  /** Sederhanakan jalur grid menjadi titik-titik sudut di bidang xz. */
  function corners(g, cells, start, end) {
    const pts = cells.map(([i, j]) => centerOf(g, i, j));
    const out = [];
    for (let k = 0; k < pts.length; k++) {
      if (k === 0 || k === pts.length - 1) {
        out.push(pts[k]);
        continue;
      }
      const [ax, az] = pts[k - 1];
      const [bx, bz] = pts[k];
      const [cx, cz] = pts[k + 1];
      const collinear = (Math.abs(ax - bx) < 1e-9 && Math.abs(bx - cx) < 1e-9) || (Math.abs(az - bz) < 1e-9 && Math.abs(bz - cz) < 1e-9);
      if (!collinear) out.push(pts[k]);
    }
    // Rapatkan ujung ke titik stub dengan menggeser ruas pertama/terakhir (tetap tegak lurus)
    snapEnd(out, start, 0);
    snapEnd(out, end, out.length - 1);
    return out;
  }

  function snapEnd(pts, p, idx) {
    if (!p || !pts.length) return;
    const other = idx === 0 ? 1 : pts.length - 2;
    if (pts.length >= 2) {
      const horizontal = Math.abs(pts[idx][1] - pts[other][1]) < 1e-9;
      if (horizontal) pts[other] = [pts[other][0], p.z];
      else pts[other] = [p.x, pts[other][1]];
    }
    pts[idx] = [p.x, p.z];
  }

  /** Jalur pada satu meja dari titik a ke titik b (xz). */
  function routeOnTable(g, a, b, occ) {
    const s = nearestFree(g, ...cellOf(g, a.x, a.z));
    const e = nearestFree(g, ...cellOf(g, b.x, b.z));
    const cells = astar(g, s, e, occ);
    if (!cells) return [[a.x, a.z], [b.x, b.z]];
    markOcc(g, cells, occ.get ? occ : occ);
    return corners(g, cells, a, b);
  }

  /**
   * Hitung jalur semua kabel. `cables` = [{ id, a: port, b: port }], port = { pos:{x,y,z}, normal:{x,y,z} }.
   * Mengembalikan Map id → daftar titik 3D [{x,y,z}].
   */
  function routeAll(cables) {
    const occ = new Map(); // per meja
    for (const t of tables) occ.set(t.id, new Map());
    const result = new Map();
    cables.forEach((c, idx) => {
      const lift = 0.0045 + (idx % 6) * 0.0012; // kabel yang bersilangan tidak saling tembus
      const y = surfY + lift;
      const sa = stubOf(c.a);
      const sb = stubOf(c.b);
      const ta = tableOf(sa.x, sa.z);
      const tb = tableOf(sb.x, sb.z);
      const head = [
        { x: c.a.pos.x, y: c.a.pos.y, z: c.a.pos.z },
        { x: sa.x, y: Math.max(c.a.pos.y, y), z: sa.z },
      ];
      const tail = [
        { x: sb.x, y: Math.max(c.b.pos.y, y), z: sb.z },
        { x: c.b.pos.x, y: c.b.pos.y, z: c.b.pos.z },
      ];
      let mid = [];
      if (ta && tb && ta === tb) {
        mid = routeOnTable(grids.get(ta.id), sa, sb, occ.get(ta.id)).map(([x, z]) => ({ x, y, z }));
      } else if (ta && tb) {
        const dir = (tb.x0 + tb.x1) / 2 > (ta.x0 + ta.x1) / 2 ? 1 : -1;
        const gA = grids.get(ta.id);
        const gB = grids.get(tb.id);
        const zPref = Math.min(Math.max(sb.z, Math.max(ta.z0, tb.z0) + 0.06), Math.min(ta.z1, tb.z1) - 0.06);
        const exitX = dir > 0 ? ta.x1 - EDGE_MARGIN - CELL : ta.x0 + EDGE_MARGIN + CELL;
        const entryX = dir > 0 ? tb.x0 + EDGE_MARGIN + CELL : tb.x1 - EDGE_MARGIN - CELL;
        const [ei, ej] = nearestFree(gA, ...cellOf(gA, exitX, zPref));
        const [ex, ez] = centerOf(gA, ei, ej);
        const [ni, nj] = nearestFree(gB, ...cellOf(gB, entryX, ez));
        const [nx, nz] = centerOf(gB, ni, nj);
        const edgeA = dir > 0 ? ta.x1 : ta.x0;
        const edgeB = dir > 0 ? tb.x0 : tb.x1;
        const pa = routeOnTable(gA, sa, { x: ex, z: ez }, occ.get(ta.id)).map(([x, z]) => ({ x, y, z }));
        const pb = routeOnTable(gB, { x: nx, z: nz }, sb, occ.get(tb.id)).map(([x, z]) => ({ x, y, z }));
        const out = 0.025 * dir;
        mid = [
          ...pa,
          { x: edgeA + out, y, z: ez },
          { x: edgeA + out, y: floorY, z: ez },
          { x: edgeB - out, y: floorY, z: nz },
          { x: edgeB - out, y, z: nz },
          ...pb,
        ];
      } else {
        // Salah satu ujung tidak di atas meja: tarik lurus di ketinggian aman.
        mid = [
          { x: sa.x, y, z: sa.z },
          { x: sb.x, y, z: sb.z },
        ];
      }
      result.set(c.id, dedupe([...head, { x: sa.x, y, z: sa.z }, ...mid, { x: sb.x, y, z: sb.z }, ...tail]));
    });
    return result;
  }

  return { routeAll, stubOf, tableOf, grids };
}

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (q && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-4) continue;
    out.push(p);
  }
  // buang titik tengah yang segaris
  const res = [];
  for (let k = 0; k < out.length; k++) {
    if (k > 0 && k < out.length - 1) {
      const a = out[k - 1];
      const b = out[k];
      const c = out[k + 1];
      const v1 = [b.x - a.x, b.y - a.y, b.z - a.z];
      const v2 = [c.x - b.x, c.y - b.y, c.z - b.z];
      const cr = [v1[1] * v2[2] - v1[2] * v2[1], v1[2] * v2[0] - v1[0] * v2[2], v1[0] * v2[1] - v1[1] * v2[0]];
      const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
      if (Math.hypot(...cr) < 1e-9 && dot > 0) continue;
    }
    res.push(out[k]);
  }
  return res;
}

class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  push(key, val) {
    const k = this.k;
    const v = this.v;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k;
    const v = this.v;
    const top = [k[0], v[0]];
    const lk = k.pop();
    const lv = v.pop();
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
