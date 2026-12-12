// Meja lab 3D (three.js): perangkat, port yang bisa diklik, kabel, LED link, layar laptop.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { portUp, pcView, reach, routerView } from '../core/netsim.js';
import { splitPort, FTTH } from '../core/config.js';
import { ptpStatus, PTP } from '../core/ptp.js';
import { createCableRouter } from './cableRouter.js';

const TOP = 0.75; // tinggi permukaan meja (meter)

const CAMS = {
  iso: { pos: [1.15, 1.72, 1.95], target: [0, 0.74, -0.02] },
  top: { pos: [0, 2.75, 0.02], target: [0, 0.75, 0] },
  router: { pos: [0.0, 1.02, 0.32], target: [-0.15, 0.77, -0.32] },
  ont: { pos: [-0.66, 1.05, 0.38], target: [-0.82, 0.77, -0.34] },
  pc1: { pos: [-0.22, 1.12, 1.15], target: [-0.42, 0.86, 0.4] },
  ptp: { pos: [0.75, 2.5, 4.4], target: [0.75, 0.95, -0.2] },
  gedungC: { pos: [-2.75, 1.45, 1.55], target: [-2.35, 0.8, -0.05] },
  switch: { pos: [0.25, 1.15, 0.85], target: [0.1, 0.77, 0.02] },
  fiber: { pos: [0.15, 1.32, 0.7], target: [-1.3, 1.02, -1.9] },
  poster: { pos: [0, 1.6, 0.1], target: [0, 1.72, -1.6] },
};

export function createScene(container, store, { onPortClick, onDeviceClick, onCameraChange }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    container.append(
      Object.assign(document.createElement('div'), {
        className: 'webgl-fallback',
        textContent: 'Browser ini tidak mendukung WebGL, jadi meja 3D tidak bisa ditampilkan. Pemasangan kabel tetap bisa lewat daftar di bawah.',
      })
    );
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.02, 50);
  camera.position.set(...CAMS.iso.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...CAMS.iso.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.minDistance = 0.12;
  controls.maxDistance = 5.5;
  controls.zoomToCursor = true; // scroll memperbesar ke arah kursor
  controls.zoomSpeed = 1.1;
  controls.screenSpacePanning = true;
  controls.maxPolarAngle = Math.PI * 0.49;

  // ---- Cahaya: environment ruangan (pantulan halus) + matahari untuk bayangan ----
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a96a3, 0.45));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(1.4, 3, 1.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 3;
  Object.assign(sun.shadow.camera, { left: -3.1, right: 3.1, top: 1.6, bottom: -1.6, near: 0.5, far: 7 });
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  // ---- Material ----
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, ...extra });
  const M = {
    white: mat(0xf4f5f6, { roughness: 0.45 }),
    black: mat(0x23282d, { roughness: 0.5 }),
    wood: mat(0xb88a5a, { roughness: 0.6 }),
    mat: mat(0x2b3440, { roughness: 0.9 }),
    floor: mat(0x9aa3ad, { roughness: 0.95 }),
    wall: mat(0xe7ebef, { roughness: 1 }),
    leg: mat(0x3b4652, { metalness: 0.4, roughness: 0.4 }),
    port: mat(0x15191d, { roughness: 0.3 }),
    ledOff: mat(0x3a3f44),
    ledOn: new THREE.MeshStandardMaterial({ color: 0x35e06f, emissive: 0x2bd462, emissiveIntensity: 1.4 }),
    ledAmber: new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xff9f1a, emissiveIntensity: 1.2 }),
  };

  const box = (w, h, d, m) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  const rbox = (w, h, d, m, r = 0.006) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)), m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  /** Tekstur dari kanvas (stiker merek, label port, alas meja). */
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  /** Bidang tipis bertekstur yang ditempel di permukaan perangkat. */
  function decal(group, w, h, px, draw, { pos, rot = [0, 0, 0], rough = 0.45 }) {
    const ratio = h / w;
    const tex = canvasTex(px, Math.max(8, Math.round(px * ratio)), draw);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: rough, metalness: 0 }));
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.receiveShadow = true;
    group.add(m);
    return m;
  }
  const TOP_ROT = [-Math.PI / 2, 0, 0];
  const FONT = (wt, px) => `${wt} ${px}px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif`;
  const MONO = (px) => `600 ${px}px "JetBrains Mono", Consolas, monospace`;

  /** Label kecil di atas/bawah deretan port (posisi x dalam satuan lokal perangkat). */
  function portStrip(group, width, y, z, xs, texts, { color = '#4b5560', px = 1024, height = 0.009 } = {}) {
    decal(group, width, height, px, (ctx, W, H) => {
      ctx.fillStyle = color;
      ctx.font = MONO(Math.round(H * 0.72));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      xs.forEach((x, i) => ctx.fillText(texts[i], ((x + width / 2) / width) * W, H / 2));
    }, { pos: [0, y, z] });
  }

  // ---- Ruangan & meja ----
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), M.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // Dinding belakang dengan lubang jendela (kabel fiber ISP masuk dari luar rumah)
  const WALL_Z = -1.6;
  const WIN = { x0: -2.15, x1: -1.3, y0: 1.0, y1: 1.85 };
  M.wall.side = THREE.DoubleSide;
  for (const [x0, x1, y0, y1] of [
    [-6, WIN.x0, 0, 4],
    [WIN.x1, 6, 0, 4],
    [WIN.x0, WIN.x1, 0, WIN.y0],
    [WIN.x0, WIN.x1, WIN.y1, 4],
  ]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0), M.wall);
    w.position.set((x0 + x1) / 2, (y0 + y1) / 2, WALL_Z);
    w.receiveShadow = true;
    scene.add(w);
  }
  {
    // Kusen, kaca, dan ambang jendela
    const frameM = mat(0xf7f8f9, { roughness: 0.4 });
    const t = 0.035;
    const d = 0.12;
    const ww = WIN.x1 - WIN.x0;
    const wh = WIN.y1 - WIN.y0;
    const cx = (WIN.x0 + WIN.x1) / 2;
    const cy = (WIN.y0 + WIN.y1) / 2;
    for (const [w, h, x, y] of [
      [ww + t * 2, t, cx, WIN.y0 - t / 2],
      [ww + t * 2, t, cx, WIN.y1 + t / 2],
      [t, wh, WIN.x0 - t / 2, cy],
      [t, wh, WIN.x1 + t / 2, cy],
    ]) {
      const f = box(w, h, d, frameM);
      f.position.set(x, y, WALL_Z);
      scene.add(f);
    }
    const sill = box(ww + 0.14, 0.025, 0.1, frameM);
    sill.position.set(cx, WIN.y0 - t, WALL_Z + 0.06);
    scene.add(sill);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(ww, wh),
      new THREE.MeshStandardMaterial({ color: 0xcfeaf5, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false })
    );
    glass.position.set(cx, cy, WALL_Z - 0.01);
    scene.add(glass);
  }

  // ---- Luar rumah: langit, rumput, tiang & ODP Telkon ----
  {
    const sky = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 7),
      new THREE.MeshBasicMaterial({
        map: canvasTex(1024, 448, (ctx, W, H) => {
          const g = ctx.createLinearGradient(0, 0, 0, H);
          g.addColorStop(0, '#7fbfe8');
          g.addColorStop(0.75, '#d5ecf7');
          g.addColorStop(1, '#e9f3ea');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
          // siluet rumah tetangga
          ctx.fillStyle = '#9fb3a6';
          for (let x = -20; x < W; x += 92) {
            const h = 40 + ((x * 37) % 50);
            ctx.fillRect(x, H * 0.86 - h, 74, h + 80);
            ctx.beginPath();
            ctx.moveTo(x - 8, H * 0.86 - h);
            ctx.lineTo(x + 37, H * 0.86 - h - 26);
            ctx.lineTo(x + 82, H * 0.86 - h);
            ctx.fill();
          }
        }),
      })
    );
    sky.position.set(0, 3.2, -6.5);
    scene.add(sky);
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(16, 5), mat(0x86a86a, { roughness: 1 }));
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, 0.004, WALL_Z - 2.5);
    grass.receiveShadow = true;
    scene.add(grass);
  }

  const tableTop = box(2.4, 0.04, 1.25, M.wood);
  tableTop.position.set(0, TOP - 0.02, 0);
  scene.add(tableTop);
  const deskMat = box(2.2, 0.004, 1.08, M.mat);
  deskMat.position.set(0, TOP + 0.002, 0);
  scene.add(deskMat);
  // Alas meja bergaris dengan zona berlabel
  const matDecal = decal(scene, 2.2, 1.08, 2048, (ctx, W, H) => {
    ctx.fillStyle = '#26303b';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 2;
    for (let x = 0; x < W; x += W / 44) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y < H; y += H / 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#e8b923';
    ctx.lineWidth = 6;
    roundRect(ctx, 18, 18, W - 36, H - 36, 30);
    ctx.stroke();
    const zone = (x, y, w, h, title, col) => {
      ctx.setLineDash([22, 14]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4;
      roundRect(ctx, x, y, w, h, 18);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = col;
      ctx.font = FONT(700, 30);
      ctx.fillText(title, x + 22, y + h - 20);
    };
    // koordinat kanvas: x = (X + 1.1) / 2.2 * W, y = (Z + 0.54) / 1.08 * H
    const cx = (X) => ((X + 1.1) / 2.2) * W;
    const cz = (Z) => ((Z + 0.54) / 1.08) * H;
    zone(cx(-1.08), cz(-0.52), cx(-0.48) - cx(-1.08), cz(-0.1) - cz(-0.52), 'ZONA 1 · ISP / ONT', '#e0565b');
    zone(cx(-0.42), cz(-0.52), cx(0.2) - cx(-0.42), cz(-0.1) - cz(-0.52), 'ZONA 2 · ROUTER', '#2f9be1');
    zone(cx(0.24), cz(-0.52), cx(1.08) - cx(0.24), cz(-0.1) - cz(-0.52), 'ZONA 3 · AKSES POINT', '#2fa84f');
    zone(cx(-1.08), cz(-0.06), cx(1.08) - cx(-1.08), cz(0.52) - cz(-0.06), 'ZONA 4 · KLIEN & SWITCH', '#a98be8');
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = FONT(700, 34);
    ctx.textAlign = 'right';
    ctx.fillText('NetLab 3D · Meja Praktikum Jaringan', W - 50, 64);
  }, { pos: [0, TOP + 0.0045, 0], rot: TOP_ROT, rough: 0.95 });
  matDecal.castShadow = false;

  // Poster di dinding
  decal(scene, 1.4, 0.7, 1400, (ctx, W, H) => {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0e7c86');
    g.addColorStop(1, '#0a3f52');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.font = FONT(800, 92);
    ctx.fillText('biNetLab', 70, 150);
    ctx.font = FONT(500, 40);
    ctx.fillStyle = '#cfeef0';
    ctx.fillText('Laboratorium Jaringan Komputer', 74, 215);
    // diagram topologi mini
    const nodes = [['ISP', 120], ['ONT', 390], ['ROUTER', 660], ['SWITCH', 930], ['KLIEN', 1200]];
    ctx.strokeStyle = '#8fe3e9';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(150, 440);
    ctx.lineTo(1230, 440);
    ctx.stroke();
    for (const [t, x] of nodes) {
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, x - 100, 390, 200, 100, 22);
      ctx.fill();
      ctx.fillStyle = '#0a3f52';
      ctx.font = FONT(700, 34);
      ctx.textAlign = 'center';
      ctx.fillText(t, x, 452);
      ctx.textAlign = 'left';
    }
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.font = FONT(500, 30);
    ctx.fillText('Pasang kabel · Konfigurasi · Uji · Dinilai otomatis', 74, 600);
  }, { pos: [0, 1.75, -1.595] });
  for (const [x, z] of [[-1.12, -0.55], [1.12, -0.55], [-1.12, 0.55], [1.12, 0.55]]) {
    const leg = box(0.05, TOP - 0.04, 0.05, M.leg);
    leg.position.set(x, (TOP - 0.04) / 2, z);
    scene.add(leg);
  }
  const SURF = TOP + 0.004;

  // ---- Registri port ----
  const ports = new Map(); // portId -> { mesh, led, normal(world), pos(world) }
  const pickables = [];

  function addPort(group, dev, name, local, normalLocal, color = null) {
    const id = `${dev}:${name}`;
    const g = new THREE.Group();
    const body = box(0.022, 0.016, 0.012, M.port.clone());
    body.userData = { port: id };
    g.add(body);
    if (color) {
      const lip = box(0.024, 0.003, 0.013, mat(color));
      lip.position.y = -0.0095;
      g.add(lip);
    }
    const led = box(0.005, 0.003, 0.004, M.ledOff);
    led.position.set(0.007, 0.0115, 0.002);
    g.add(led);
    g.position.copy(local);
    g.lookAt(local.clone().add(normalLocal));
    group.add(g);
    pickables.push(body);
    ports.set(id, { mesh: body, led, group: g, normalLocal });
    return g;
  }

  function label(text, sub = '') {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
    sp.scale.set(0.15, 0.0375, 1);
    sp.renderOrder = 10;
    sp.userData.draw = (t, s) => {
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 512, 128);
      ctx.fillStyle = 'rgba(15,23,32,0.82)';
      roundRect(ctx, 8, 14, 496, 100, 22);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '600 38px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t, 256, s ? 58 : 76);
      if (s) {
        ctx.fillStyle = '#8ad7df';
        ctx.font = '28px "JetBrains Mono", monospace';
        ctx.fillText(s, 256, 96);
      }
      tex.needsUpdate = true;
    };
    sp.userData.draw(text, sub);
    return sp;
  }
  const labels = {};

  // ---- Perangkat ----
  const devices = {};
  function device(dev, x, z) {
    const g = new THREE.Group();
    g.position.set(x, SURF, z);
    g.userData.device = dev;
    scene.add(g);
    devices[dev] = g;
    return g;
  }
  const tagDevice = (g) => g.traverse((o) => o.isMesh && !o.userData.port && (o.userData.device = g.userData.device));

  // Internet ISP Telkon: ODP di tiang luar rumah → drop cable → roset FO di dinding → patch cord → ONT
  const FIBER = {
    odp: new THREE.Vector3(-2.2, 1.58, -2.07), // keluaran adaptor di bawah ODP
    hole: new THREE.Vector3(-1.14, 1.62, -1.6), // lubang dinding (grommet)
    roset: new THREE.Vector3(-1.14, 0.42, -1.585),
  };
  {
    const concrete = mat(0x9c9a94, { roughness: 0.95 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.2, 16), concrete);
    pole.position.set(-2.2, 2.1, -2.2);
    pole.castShadow = true;
    scene.add(pole);
    const odp = new THREE.Group();
    odp.position.set(-2.2, 1.78, -2.11);
    const body = rbox(0.26, 0.34, 0.1, mat(0xdfe2e4, { roughness: 0.5 }), 0.015);
    odp.add(body);
    for (const y of [0.1, -0.1]) {
      const strap = box(0.3, 0.02, 0.16, M.black);
      strap.position.set(0, y, -0.05);
      odp.add(strap);
    }
    decal(odp, 0.22, 0.27, 512, (ctx, W, H) => {
      ctx.fillStyle = '#c8161f';
      ctx.fillRect(0, 0, W, 90);
      ctx.fillStyle = '#fff';
      ctx.font = FONT(800, 60);
      ctx.textAlign = 'center';
      ctx.fillText('TELKON', W / 2, 66);
      ctx.fillStyle = '#2c333a';
      ctx.font = FONT(800, 52);
      ctx.fillText('ODP', W / 2, 190);
      ctx.font = MONO(30);
      ctx.fillText(FTTH.odp, W / 2, 250);
      ctx.fillText(`port ${FTTH.odpPort}/8`, W / 2, 300);
      ctx.fillStyle = '#7a828c';
      ctx.font = FONT(600, 26);
      ctx.fillText('JANGAN DIBUKA · Fiber optik', W / 2, 420);
    }, { pos: [0, 0, 0.0505] });
    scene.add(odp);

    // Grommet lubang dinding (dua sisi)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.005, 8, 20), M.black);
    ring.position.set(FIBER.hole.x, FIBER.hole.y, WALL_Z + 0.004);
    scene.add(ring);

    // Roset FO (terminal box) di dinding
    const roset = new THREE.Group();
    roset.position.copy(FIBER.roset);
    const rb = rbox(0.1, 0.11, 0.03, M.white, 0.008);
    roset.add(rb);
    decal(roset, 0.09, 0.05, 256, (ctx, W, H) => {
      ctx.fillStyle = '#2c333a';
      ctx.font = FONT(800, 44);
      ctx.textAlign = 'center';
      ctx.fillText('ROSET FO', W / 2, 58);
      ctx.fillStyle = '#c8161f';
      ctx.font = FONT(700, 30);
      ctx.fillText('Telkon', W / 2, 108);
    }, { pos: [0, 0.018, 0.0152] });
    const sc = box(0.012, 0.016, 0.012, mat(0x2f6fd6));
    sc.position.set(0, -0.06, 0.004);
    roset.add(sc);
    scene.add(roset);

    const lb = label('Internet · ISP Telkon', `${FTTH.odp} (luar rumah)`);
    lb.position.set(-2.2, 2.08, -2.11);
    scene.add(lb);
    labels.internet = lb;
    ports.set('internet:fiber', { pos: FIBER.odp.clone(), normal: new THREE.Vector3(0, -1, 0) });
  }

  // ONT HuaWay EchoLive HG8245
  {
    const g = device('ont', -0.82, -0.34);
    g.scale.setScalar(1.35);
    const b = rbox(0.3, 0.05, 0.19, M.white, 0.012);
    b.position.y = 0.025;
    g.add(b);
    decal(g, 0.28, 0.17, 1024, (ctx, W, H) => {
      // logo kelopak merah (plesetan)
      ctx.save();
      ctx.translate(110, 150);
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 8);
        ctx.fillStyle = i % 2 ? '#d9232d' : '#b5121b';
        ctx.beginPath();
        ctx.ellipse(0, -42, 14, 44, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.fillStyle = '#c8161f';
      ctx.font = FONT(800, 92);
      ctx.fillText('HuaWay', 210, 182);
      ctx.fillStyle = '#5c6470';
      ctx.font = FONT(600, 40);
      ctx.fillText('EchoLive HG8245 · GPON', 214, 240);
      // deretan LED
      const leds = ['PWR', 'PON', 'LOS', 'LAN1', 'LAN2', 'LAN3', 'LAN4', 'WLAN'];
      leds.forEach((t, i) => {
        const x = 70 + i * 118;
        ctx.fillStyle = i === 2 ? '#d1d5da' : '#3bd16f';
        ctx.beginPath();
        ctx.arc(x, 520, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#7a828c';
        ctx.font = MONO(26);
        ctx.textAlign = 'center';
        ctx.fillText(t, x, 568);
        ctx.textAlign = 'left';
      });
    }, { pos: [0, 0.0506, 0], rot: TOP_ROT });
    const z = 0.095 + 0.006;
    addPort(g, 'ont', 'PON', new THREE.Vector3(-0.115, 0.024, z), new THREE.Vector3(0, 0, 1), 0x2fa84f);
    ['LAN1', 'LAN2', 'LAN3', 'LAN4'].forEach((p, i) => addPort(g, 'ont', p, new THREE.Vector3(-0.055 + i * 0.038, 0.024, z), new THREE.Vector3(0, 0, 1), 0xe8b923));
    portStrip(g, 0.3, 0.041, 0.0956, [-0.115, -0.055, -0.017, 0.021, 0.059], ['PON', 'LAN1', 'LAN2', 'LAN3', 'LAN4']);
    tagDevice(g);
    const lb = label('ONT HuaWay HG8245', '192.168.100.1');
    lb.position.set(-0.82, SURF + 0.16, -0.34);
    scene.add(lb);
    labels.ont = lb;
  }

  // MikroTek hAPi mini (R1 di meja utama, R2 di Gedung C)
  function hap(dev, x, z) {
    const g = device(dev, x, z);
    g.scale.setScalar(1.5);
    const b = rbox(0.16, 0.035, 0.115, M.white, 0.01);
    b.position.y = 0.0175;
    g.add(b);
    decal(g, 0.15, 0.105, 768, (ctx, W, H) => {
      ctx.fillStyle = '#1d2a36';
      ctx.font = FONT(800, 96);
      ctx.fillText('MikroTek', 46, 150);
      ctx.fillStyle = '#2f7de1';
      ctx.fillRect(48, 172, 300, 8);
      ctx.fillStyle = '#5c6470';
      ctx.font = FONT(600, 46);
      ctx.fillText(dev === 'r2' ? 'hAPi mini · R2' : 'hAPi mini', 48, 250);
      ctx.font = MONO(28);
      ctx.fillStyle = '#8b939c';
      ctx.fillText('RouterOZ · 2.4GHz · 3x LAN', 48, 300);
      ['PWR', 'USR', 'WLAN'].forEach((t, i) => {
        const xx = 470 + i * 95;
        ctx.fillStyle = i === 0 ? '#3bd16f' : '#cfd4d9';
        ctx.beginPath();
        ctx.arc(xx, 450, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8b939c';
        ctx.font = MONO(24);
        ctx.textAlign = 'center';
        ctx.fillText(t, xx, 495);
        ctx.textAlign = 'left';
      });
    }, { pos: [0, 0.0354, 0], rot: TOP_ROT });
    const pz = 0.0575 + 0.006;
    ['ether1', 'ether2', 'ether3'].forEach((p, i) => addPort(g, dev, p, new THREE.Vector3(-0.04 + i * 0.04, 0.016, pz), new THREE.Vector3(0, 0, 1), i === 0 ? 0x2f7de1 : null));
    portStrip(g, 0.16, 0.0295, 0.0581, [-0.04, 0, 0.04], ['1·Internet', '2', '3'], { height: 0.008 });
    const pwr = box(0.006, 0.004, 0.004, M.ledOn);
    pwr.position.set(0.068, 0.012, 0.058);
    g.add(pwr);
    tagDevice(g);
    const lb = label(dev === 'r2' ? 'R2 · Gedung C' : 'MikroTek hAPi mini', 'RB931-2nD');
    lb.position.set(x, SURF + 0.15, z);
    scene.add(lb);
    labels[dev] = lb;
  }
  hap('router', -0.15, -0.32);

  // TePe-Link TL-WR840 (mode AP)
  {
    const g = device('ap', 0.52, -0.33);
    g.scale.setScalar(1.35);
    const b = rbox(0.26, 0.04, 0.17, M.white, 0.014);
    b.position.y = 0.02;
    g.add(b);
    decal(g, 0.24, 0.15, 1024, (ctx, W, H) => {
      ctx.fillStyle = '#0f9b8e';
      ctx.font = FONT(800, 104);
      ctx.fillText('tepe-link', 70, 190);
      ctx.fillStyle = '#5c6470';
      ctx.font = FONT(600, 44);
      ctx.fillText('TL-WR840 · 300Mbps Wireless N', 74, 260);
      const icons = ['⏻', 'WLAN', 'LAN', 'WAN', 'WPS'];
      icons.forEach((t, i) => {
        const x = 110 + i * 190;
        ctx.fillStyle = i < 3 ? '#3bd16f' : '#cfd4d9';
        ctx.beginPath();
        ctx.arc(x, 500, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#8b939c';
        ctx.font = MONO(30);
        ctx.textAlign = 'center';
        ctx.fillText(t, x, 552);
        ctx.textAlign = 'left';
      });
    }, { pos: [0, 0.0405, 0], rot: TOP_ROT });
    const antMat = mat(0x1f2428, { roughness: 0.4 });
    for (const x of [-0.1, 0.1]) {
      const ant = new THREE.Mesh(new THREE.CapsuleGeometry(0.0065, 0.15, 6, 12), antMat);
      ant.position.set(x, 0.12, -0.08);
      ant.rotation.z = x < 0 ? 0.12 : -0.12;
      ant.castShadow = true;
      g.add(ant);
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.016, 16), antMat);
      hinge.rotation.z = Math.PI / 2;
      hinge.position.set(x, 0.042, -0.08);
      g.add(hinge);
    }
    const z = 0.085 + 0.006;
    addPort(g, 'ap', 'WAN', new THREE.Vector3(-0.09, 0.018, z), new THREE.Vector3(0, 0, 1), 0x2f7de1);
    ['LAN1', 'LAN2', 'LAN3', 'LAN4'].forEach((p, i) => addPort(g, 'ap', p, new THREE.Vector3(-0.04 + i * 0.036, 0.018, z), new THREE.Vector3(0, 0, 1), 0xe8b923));
    portStrip(g, 0.26, 0.033, 0.0856, [-0.09, -0.04, -0.004, 0.032, 0.068], ['WAN', '1', '2', '3', '4']);
    tagDevice(g);
    const lb = label('TePe-Link TL-WR840', 'mode AP / switch');
    lb.position.set(0.52, SURF + 0.31, -0.33);
    scene.add(lb);
    labels.ap = lb;
  }

  // TePe-Link TL-SG108M — switch managed 8-port (Modul 11: VLAN)
  {
    const g = device('sw', 0.1, 0.02);
    const b = rbox(0.34, 0.04, 0.14, mat(0x2e3742, { roughness: 0.45, metalness: 0.35 }), 0.008);
    b.position.y = 0.02;
    g.add(b);
    decal(g, 0.32, 0.12, 1024, (ctx, W, H) => {
      ctx.fillStyle = '#7fd6cc';
      ctx.font = FONT(800, 78);
      ctx.fillText('tepe-link', 50, 120);
      ctx.fillStyle = '#e8edf2';
      ctx.font = FONT(600, 40);
      ctx.fillText('TL-SG108M  ·  8-Port Gigabit Managed Switch', 54, 190);
      ctx.fillStyle = '#2f7de1';
      roundRect(ctx, 54, 238, 250, 62, 14);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = FONT(700, 34);
      ctx.fillText('802.1Q VLAN', 76, 281);
    }, { pos: [0, 0.0405, 0], rot: TOP_ROT });
    const xs = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'].map((p, i) => -0.13 + i * 0.037);
    ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'].forEach((p, i) => addPort(g, 'sw', p, new THREE.Vector3(xs[i], 0.017, 0.076), new THREE.Vector3(0, 0, 1)));
    portStrip(g, 0.34, 0.0325, 0.0706, xs, ['1', '2', '3', '4', '5', '6', '7', '8'], { color: '#c9d2db' });
    tagDevice(g);
    const lb = label('TePe-Link TL-SG108M', 'switch managed VLAN');
    lb.position.set(0.1, SURF + 0.06, 0.2);
    scene.add(lb);
    labels.sw = lb;
  }

  // Laptop
  const screens = {};
  function laptop(dev, x, z) {
    const g = device(dev, x, z);
    const body = mat(0x22272d, { roughness: 0.35, metalness: 0.45 });
    const base = rbox(0.36, 0.022, 0.25, body, 0.01);
    base.position.y = 0.011;
    g.add(base);
    // keyboard + touchpad
    decal(g, 0.33, 0.22, 1024, (ctx, W, H) => {
      ctx.fillStyle = '#1b1f24';
      roundRect(ctx, 30, 30, W - 60, 370, 22);
      ctx.fill();
      const rows = [14, 14, 13, 12, 11];
      rows.forEach((n, r) => {
        const kw = (W - 100) / 14.5;
        for (let i = 0; i < n; i++) {
          ctx.fillStyle = r === 4 && i === 5 ? '#353c45' : '#2d333b';
          roundRect(ctx, 50 + i * kw + r * 6, 46 + r * 68, kw - 8, 56, 8);
          ctx.fill();
        }
      });
      ctx.fillStyle = '#e8b923';
      ctx.fillRect(50, 46, 4, 56); // aksen WASD ala laptop gaming
      ctx.strokeStyle = '#3a414a';
      ctx.lineWidth = 4;
      roundRect(ctx, W / 2 - 150, 430, 300, 200, 18);
      ctx.stroke();
    }, { pos: [0, 0.0222, 0.005], rot: TOP_ROT, rough: 0.7 });
    const lid = new THREE.Group();
    lid.position.set(0, 0.022, -0.122);
    lid.rotation.x = -0.32;
    const shell = rbox(0.36, 0.24, 0.012, body, 0.008);
    shell.position.y = 0.12;
    lid.add(shell);
    // logo di punggung layar
    decal(lid, 0.2, 0.08, 1024, (ctx, W, H) => {
      ctx.fillStyle = '#c9d0d8';
      ctx.font = FONT(800, 150);
      ctx.textAlign = 'center';
      ctx.fillText('AZUS', W / 2, 230);
      ctx.fillStyle = '#e8b923';
      ctx.font = FONT(700, 70);
      ctx.fillText('TUFF GAMING', W / 2, 340);
    }, { pos: [0, 0.14, -0.0065], rot: [0, Math.PI, 0] });
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 320;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.206), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    scr.position.set(0, 0.12, 0.0065);
    lid.add(scr);
    g.add(lid);
    addPort(g, dev, 'eth0', new THREE.Vector3(0.186, 0.011, -0.06), new THREE.Vector3(1, 0, 0), 0x2fa84f);
    tagDevice(g);
    screens[dev] = { canvas: c, tex };
  }
  laptop('pc1', -0.42, 0.4);
  laptop('pc2', 0.62, 0.4);

  // ---- Gedung B: meja kecil + laptop PC3 ----
  {
    const top = box(0.9, 0.04, 0.7, M.wood);
    top.position.set(2.35, TOP - 0.02, 0.05);
    scene.add(top);
    for (const [x, z] of [[1.94, -0.26], [2.76, -0.26], [1.94, 0.36], [2.76, 0.36]]) {
      const leg = box(0.04, TOP - 0.04, 0.04, M.leg);
      leg.position.set(x, (TOP - 0.04) / 2, z);
      scene.add(leg);
    }
    const sign = label('Gedung B', 'jarak 1.5 km (simulasi)');
    sign.position.set(2.2, SURF + 0.5, 0.35);
    scene.add(sign);
    labels.gedungB = sign;
  }
  laptop('pc3', 2.35, 0.18);

  // ---- Gedung C: router R2 + laptop PC4 (Modul 09: routing statis) ----
  {
    const top = box(0.9, 0.04, 0.7, M.wood);
    top.position.set(-2.35, TOP - 0.02, 0.05);
    scene.add(top);
    for (const [x, z] of [[-2.76, -0.26], [-1.94, -0.26], [-2.76, 0.36], [-1.94, 0.36]]) {
      const leg = box(0.04, TOP - 0.04, 0.04, M.leg);
      leg.position.set(x, (TOP - 0.04) / 2, z);
      scene.add(leg);
    }
    const sign = label('Gedung C', 'router R2 + PC4');
    sign.position.set(-2.62, SURF + 0.45, 0.32);
    scene.add(sign);
    labels.gedungC = sign;
  }
  hap('r2', -2.6, -0.17);
  laptop('pc4', -2.12, 0.2);

  // ---- LHG Lima di tiang: A di meja utama, B di Gedung B ----
  const dishes = {};
  function lhg(dev, x, z) {
    const g = device(dev, x, z);
    const base = box(0.12, 0.02, 0.1, M.black);
    base.position.y = 0.01;
    g.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.75, 12), M.leg);
    pole.position.y = 0.39;
    pole.castShadow = true;
    g.add(pole);
    const head = new THREE.Group();
    head.position.y = 0.78;
    const dish = new THREE.Mesh(new THREE.SphereGeometry(0.17, 32, 12, 0, Math.PI * 2, 0, 0.55), new THREE.MeshStandardMaterial({ color: 0xf2f3f4, roughness: 0.5, side: THREE.DoubleSide }));
    dish.rotation.x = -Math.PI / 2; // cekung menghadap +z
    dish.position.z = 0.09;
    dish.castShadow = true;
    head.add(dish);
    const feed = rbox(0.05, 0.05, 0.07, M.white, 0.008);
    feed.position.z = 0.03;
    head.add(feed);
    decal(head, 0.048, 0.03, 256, (ctx, W, H) => {
      ctx.fillStyle = '#1d2a36';
      ctx.font = FONT(800, 52);
      ctx.textAlign = 'center';
      ctx.fillText('MikroTek', W / 2, 70);
      ctx.fillStyle = '#2f7de1';
      ctx.font = FONT(700, 40);
      ctx.fillText('LHG Lima', W / 2, 130);
    }, { pos: [0, 0.0255, 0.03], rot: TOP_ROT });
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 8), M.black);
    arm.rotation.x = Math.PI / 2;
    arm.position.z = 0.1;
    head.add(arm);
    g.add(head);
    addPort(g, dev, 'ether1', new THREE.Vector3(0, 0.012, 0.056), new THREE.Vector3(0, 0, 1), 0x9aa3ad);
    tagDevice(g);
    dishes[dev] = head;
    const lb = label(dev === 'lhgA' ? 'LHG Lima · Gedung A' : 'LHG Lima · Gedung B', 'PoE lewat ether1');
    lb.position.set(x, SURF + 1.05, z);
    scene.add(lb);
    labels[dev] = lb;
    return g;
  }
  lhg('lhgA', -1.05, -0.5);
  lhg('lhgB', 2.55, -0.18);
  const beamMat = new THREE.LineDashedMaterial({ color: 0x35e06f, dashSize: 0.06, gapSize: 0.04, transparent: true, opacity: 0.85 });
  const beam = new THREE.Line(new THREE.BufferGeometry(), beamMat);
  scene.add(beam);
  function aimDishes(st) {
    const pa = new THREE.Vector3();
    const pb = new THREE.Vector3();
    dishes.lhgA.getWorldPosition(pa);
    dishes.lhgB.getWorldPosition(pb);
    const toB = Math.atan2(pb.x - pa.x, pb.z - pa.z);
    const toA = Math.atan2(pa.x - pb.x, pa.z - pb.z);
    const rad = Math.PI / 180;
    dishes.lhgA.rotation.y = toB - (st.lhg.lhgA.azimuth - PTP.bearing.lhgA) * rad;
    dishes.lhgB.rotation.y = toA - (st.lhg.lhgB.azimuth - PTP.bearing.lhgB) * rad;
    const p = ptpStatus(st);
    beam.visible = p.connected;
    beamMat.color.setHex(p.bridged ? 0x35e06f : 0xffb347);
    beam.geometry.setFromPoints([pa, pb]);
    beam.computeLineDistances();
  }

  // ---- Posisi dunia port ----
  scene.updateMatrixWorld(true);
  for (const [, p] of ports) {
    if (!p.mesh) continue;
    p.pos = p.mesh.getWorldPosition(new THREE.Vector3());
    const q = p.group.parent.getWorldQuaternion(new THREE.Quaternion());
    p.normal = p.normalLocal.clone().applyQuaternion(q).normalize();
  }

  // ---- Kabel ----
  const cableGroup = new THREE.Group();
  scene.add(cableGroup);

  // Rintangan = tapak tiap perangkat di meja (diperbesar sedikit)
  const obstacles = [];
  for (const [dev, g] of Object.entries(devices)) {
    const bb = new THREE.Box3().setFromObject(g);
    const pad = dev.startsWith('pc') ? 0.02 : 0.018;
    obstacles.push({ dev, x0: bb.min.x - pad, x1: bb.max.x + pad, z0: bb.min.z - pad, z1: bb.max.z + pad });
  }
  const router3d = createCableRouter({
    tables: [
      { id: 'main', x0: -1.1, x1: 1.1, z0: -0.54, z1: 0.54 },
      { id: 'B', x0: 1.92, x1: 2.78, z0: -0.28, z1: 0.38 },
      { id: 'C', x0: -2.78, x1: -1.92, z0: -0.28, z1: 0.38 },
    ],
    obstacles,
    surfY: SURF,
    floorY: 0.012,
  });

  /** Kurva dari polyline dengan sudut membulat (radius r). */
  function roundedPath(pts, r = 0.022) {
    const V = pts.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const path = new THREE.CurvePath();
    let cur = V[0].clone();
    for (let i = 1; i < V.length - 1; i++) {
      const a = V[i - 1];
      const b = V[i];
      const c = V[i + 1];
      const lin = b.distanceTo(a);
      const lout = c.distanceTo(b);
      const rr = Math.min(r, lin / 2, lout / 2);
      const p1 = b.clone().add(a.clone().sub(b).normalize().multiplyScalar(rr));
      const p2 = b.clone().add(c.clone().sub(b).normalize().multiplyScalar(rr));
      if (cur.distanceTo(p1) > 1e-5) path.add(new THREE.LineCurve3(cur.clone(), p1));
      if (rr > 1e-5) path.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2));
      cur = p2;
    }
    const last = V[V.length - 1];
    if (cur.distanceTo(last) > 1e-5) path.add(new THREE.LineCurve3(cur.clone(), last.clone()));
    return path;
  }

  /** Jalur fiber ISP: drop cable hitam (ODP → lubang dinding → roset), lalu patch cord kuning (roset → PON). */
  function fiberPaths(a, b) {
    const pa = a.pos.clone();
    const pb = b.pos.clone();
    const { hole, roset } = FIBER;
    // Drop cable melengkung (sag) dari ODP ke sisi luar lubang dinding
    const outside = new THREE.Vector3(hole.x, hole.y, WALL_Z - 0.04);
    const sag = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const p = new THREE.Vector3().lerpVectors(pa, outside, t);
      p.y -= Math.sin(Math.PI * t) * 0.14;
      sag.push(p);
    }
    const drop = new THREE.CatmullRomCurve3(sag);
    const inside = roundedPath(
      [outside, new THREE.Vector3(hole.x, hole.y, WALL_Z + 0.015), new THREE.Vector3(roset.x, roset.y + 0.055, WALL_Z + 0.015)],
      0.03
    );
    const out = pb.clone().add(b.normal.clone().multiplyScalar(0.05));
    const y = SURF + 0.006;
    const side = -1.07; // lewat sisi kiri ONT
    const patch = roundedPath(
      [
        new THREE.Vector3(roset.x, roset.y - 0.066, roset.z + 0.004),
        new THREE.Vector3(roset.x, roset.y - 0.12, roset.z + 0.02),
        new THREE.Vector3(roset.x, 0.012, roset.z + 0.03),
        new THREE.Vector3(roset.x, 0.012, -0.645),
        new THREE.Vector3(roset.x, y, -0.645),
        new THREE.Vector3(roset.x, y, -0.585),
        new THREE.Vector3(side, y, -0.585),
        new THREE.Vector3(side, y, out.z + 0.02),
        new THREE.Vector3(out.x, y, out.z + 0.02),
        new THREE.Vector3(out.x, pb.y, out.z),
        pb,
      ],
      0.03
    );
    return [
      { curve: drop, color: 0x1f2326, r: 0.0034 },
      { curve: inside, color: 0x1f2326, r: 0.0034 },
      { curve: patch, color: 0xf5d142, r: 0.0028 },
    ];
  }

  const cableMats = new Map();
  const cableMat = (color) => {
    if (!cableMats.has(color)) cableMats.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05 }));
    return cableMats.get(color);
  };
  let lastCableKey = '';

  function rebuildCables(st) {
    const key = st.cables.map((c) => `${c.id}:${c.a}:${c.b}:${c.color}`).join('|');
    if (key === lastCableKey) return;
    lastCableKey = key;
    for (const c of [...cableGroup.children]) {
      c.geometry.dispose();
      cableGroup.remove(c);
    }
    const normal = st.cables.filter((c) => !c.fiber && ports.get(c.a) && ports.get(c.b));
    const routes = router3d.routeAll(normal.map((c) => ({ id: c.id, a: ports.get(c.a), b: ports.get(c.b) })));
    for (const c of st.cables) {
      const a = ports.get(c.a);
      const b = ports.get(c.b);
      if (!a || !b) continue;
      const parts = c.fiber ? fiberPaths(a, b) : [{ curve: roundedPath(routes.get(c.id)), color: c.color, r: 0.0042 }];
      for (const part of parts) {
        const segs = Math.min(600, Math.max(40, Math.round(part.curve.getLength() * 140)));
        const geo = new THREE.TubeGeometry(part.curve, segs, part.r, 8, false);
        const m = new THREE.Mesh(geo, cableMat(part.color));
        m.castShadow = true;
        cableGroup.add(m);
      }
      // Konektor RJ45 bening di kedua ujung
      if (!c.fiber) {
        for (const p of [a, b]) {
          const plug = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.011, 0.02), plugMat);
          plug.position.copy(p.pos).add(p.normal.clone().multiplyScalar(0.012));
          plug.lookAt(p.pos.clone().add(p.normal.clone().multiplyScalar(1)));
          cableGroup.add(plug);
        }
      }
    }
  }
  const plugMat = new THREE.MeshStandardMaterial({ color: 0xdfe9f0, transparent: true, opacity: 0.75, roughness: 0.2 });

  // ---- Status: LED, label, layar ----
  let pending = null;
  let hovered = null;

  function updateStatus(st) {
    for (const [id, p] of ports) {
      if (!p.led) continue;
      p.led.material = portUp(st, id) ? M.ledOn : M.ledOff;
      const body = p.mesh;
      const color = id === pending ? 0x0e7c86 : id === hovered ? 0x55606b : 0x15191d;
      body.material.color.setHex(color);
      body.material.emissive.setHex(id === pending ? 0x0b5d64 : 0x000000);
    }
    const view = routerView(st);
    const lan = view.addresses.find((a) => a.interface === 'ether2' && !a.disabled) || view.addresses.find((a) => a.interface !== 'ether1' && !a.dynamic && !a.disabled);
    labels.router.userData.draw(`hAPi mini · ${st.router.identity}`, lan ? lan.address : 'belum ada IP LAN');
    if (st.r2) {
      const v2 = routerView(st, 'r2');
      const a2 = v2.addresses.find((a) => !a.disabled);
      labels.r2.userData.draw(`R2 · ${st.r2.identity}`, a2 ? a2.address : 'belum ada IP');
    }
    aimDishes(st);
    for (const pc of ['pc1', 'pc2', 'pc3', 'pc4']) {
      drawScreen(st, pc);
    }
  }

  function drawScreen(st, pc) {
    const { canvas, tex } = screens[pc];
    const ctx = canvas.getContext('2d');
    const v = pcView(st, pc);
    const net = v.up && v.ip && reach(st, pc, '8.8.8.8').ok;
    // Wallpaper "Jendela 11"
    const g = ctx.createLinearGradient(0, 0, 512, 320);
    g.addColorStop(0, '#13355a');
    g.addColorStop(1, '#0e6f7a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 320);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(430, 60, 140, 0, Math.PI * 2);
    ctx.fill();
    // jendela status jaringan
    ctx.fillStyle = 'rgba(12,20,28,0.78)';
    roundRect(ctx, 22, 18, 468, 238, 14);
    ctx.fill();
    ctx.fillStyle = '#e9f2f5';
    ctx.font = FONT(700, 26);
    ctx.fillText(`${pc.toUpperCase()} · Pengaturan Jaringan`, 42, 56);
    ctx.font = MONO(22);
    const rows = [
      ['Ethernet', v.up ? 'Terhubung' : 'Kabel dicabut', v.up ? '#6fdc8c' : '#ff8b8b'],
      ['IPv4', v.ip ? `${v.ip}/${v.prefix}` : '—', '#cfe3ea'],
      ['Gateway', v.gateway || '—', '#cfe3ea'],
      ['Internet', net ? 'OK' : 'Tidak ada', net ? '#6fdc8c' : '#f0b35a'],
    ];
    rows.forEach(([k, val, col], i) => {
      ctx.fillStyle = '#8fa6b2';
      ctx.fillText(k, 42, 100 + i * 38);
      ctx.fillStyle = col;
      ctx.fillText(val, 190, 100 + i * 38);
    });
    // taskbar
    ctx.fillStyle = 'rgba(20,26,34,0.92)';
    ctx.fillRect(0, 280, 512, 40);
    const icons = ['#4aa3ff', '#ffd166', '#6fdc8c', '#ef476f'];
    icons.forEach((c2, i) => {
      ctx.fillStyle = c2;
      roundRect(ctx, 196 + i * 32, 288, 24, 24, 6);
      ctx.fill();
    });
    ctx.fillStyle = '#cfe3ea';
    ctx.font = MONO(16);
    ctx.fillText(net ? '⇅ online' : '⇅ offline', 418, 305);
    tex.needsUpdate = true;
  }

  // ---- Interaksi ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let downAt = null;

  function pick(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(scene.children, true);
    for (const h of hits) {
      if (h.object.userData.port) return { port: h.object.userData.port };
      if (h.object.userData.device) return { device: h.object.userData.device };
      if (h.object.isSprite) continue;
      if (h.object.isMesh) break;
    }
    return null;
  }

  /** Titik permukaan pertama di bawah kursor (abaikan label & kaca). */
  function surfacePoint(ev) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    for (const h of ray.intersectObjects(scene.children, true)) {
      if (h.object.isSprite || h.object.material?.opacity < 0.3) continue;
      return h;
    }
    return null;
  }

  let clickTimer = null;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    downAt = [e.clientX, e.clientY];
    tween = null; // pengguna mengambil alih kamera
  });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || e.button !== 0) return (downAt = null);
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
    downAt = null;
    if (moved > 5) return;
    const hit = pick(e);
    if (hit?.port) onPortClick(hit.port);
    else if (hit?.device) {
      // tunda sebentar: klik ganda dipakai untuk fokus kamera, bukan membuka panel
      clearTimeout(clickTimer);
      clickTimer = setTimeout(() => onDeviceClick?.(hit.device), 260);
    }
  });
  renderer.domElement.addEventListener('dblclick', (e) => {
    clearTimeout(clickTimer);
    const hit = pick(e);
    if (hit?.device && devices[hit.device]) return focusDevice(hit.device);
    const h = surfacePoint(e);
    if (h) focusPoint(h.point, Math.max(0.28, camera.position.distanceTo(controls.target) * 0.5));
    else setCamera('iso');
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const hit = pick(e);
    const h = hit?.port || null;
    renderer.domElement.style.cursor = hit ? 'pointer' : '';
    renderer.domElement.title = h ? portTitle(h) : hit?.device ? 'Klik untuk membuka panel perangkat' : '';
    if (h !== hovered) {
      hovered = h;
      updateStatus(store.get());
      needsRender = true;
    }
  });

  function portTitle(id) {
    const [dev, name] = splitPort(id);
    const names = { ont: 'ONT', router: 'hAPi mini', ap: 'AP', pc1: 'PC1', pc2: 'PC2', pc3: 'PC3', lhgA: 'LHG-A', lhgB: 'LHG-B', r2: 'R2', pc4: 'PC4', sw: 'Switch' };
    return `${names[dev]} ${name}${portUp(store.get(), id) ? ' — link UP' : ''}`;
  }

  // ---- Kamera ----
  let tween = null;
  function setCamera(name) {
    const c = CAMS[name];
    if (!c) return;
    tween = {
      t0: performance.now(),
      fromPos: camera.position.clone(),
      fromTarget: controls.target.clone(),
      toPos: new THREE.Vector3(...c.pos),
      toTarget: new THREE.Vector3(...c.target),
    };
  }

  function flyTo(toPos, toTarget) {
    tween = { t0: performance.now(), fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos, toTarget };
    onCameraChange?.(null);
  }
  /** Arahkan kamera ke sebuah titik, tetap dari arah pandang sekarang. */
  function focusPoint(point, dist) {
    const dir = camera.position.clone().sub(controls.target).normalize();
    flyTo(point.clone().add(dir.multiplyScalar(dist)), point.clone());
  }
  function focusDevice(dev) {
    const bb = new THREE.Box3().setFromObject(devices[dev]);
    const c = bb.getCenter(new THREE.Vector3());
    const size = bb.getSize(new THREE.Vector3()).length();
    focusPoint(c, Math.max(0.3, size * 1.6));
  }
  function zoomBy(f) {
    const dir = camera.position.clone().sub(controls.target);
    const d = THREE.MathUtils.clamp(dir.length() * f, controls.minDistance, controls.maxDistance);
    flyTo(controls.target.clone().add(dir.setLength(d)), controls.target.clone());
  }
  // Jaga titik pusat tetap di sekitar ruangan supaya kamera tidak "hilang"
  const BOUNDS = new THREE.Box3(new THREE.Vector3(-3.6, 0, -3.4), new THREE.Vector3(3.6, 2.6, 2.4));
  controls.addEventListener('change', () => {
    if (!BOUNDS.containsPoint(controls.target)) {
      const before = controls.target.clone();
      BOUNDS.clampPoint(controls.target, controls.target);
      camera.position.add(controls.target.clone().sub(before));
    }
  });
  controls.addEventListener('start', () => onCameraChange?.(null));

  // ---- Loop render on-demand ----
  let needsRender = true;
  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = `${w}px`;
    renderer.domElement.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    needsRender = true;
  }
  new ResizeObserver(resize).observe(container);
  resize();

  function frame(now) {
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / 650);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
      if (k >= 1) tween = null;
      needsRender = true;
    }
    if (controls.update() || needsRender) {
      renderer.render(scene, camera);
      needsRender = false;
    }
    requestAnimationFrame(frame);
  }

  function sync(st) {
    rebuildCables(st);
    updateStatus(st);
    needsRender = true;
  }
  store.subscribe(sync);
  sync(store.get());
  requestAnimationFrame(frame);
  // Font web mungkin baru siap setelah gambar pertama.
  document.fonts?.ready.then(() => sync(store.get()));

  return {
    setCamera,
    zoomBy,
    focusDevice,
    setPending(p) {
      pending = p;
      updateStatus(store.get());
      needsRender = true;
    },
    setLabels(on) {
      for (const l of Object.values(labels)) l.visible = on;
      needsRender = true;
    },
    renderNow() {
      renderer.render(scene, camera);
    },
    /** Posisi layar (px, relatif kanvas) sebuah port — berguna untuk uji otomatis. */
    portScreenPos(id) {
      const p = ports.get(id);
      if (!p?.pos) return null;
      const v = p.pos.clone().project(camera);
      const r = renderer.domElement.getBoundingClientRect();
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    },
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
