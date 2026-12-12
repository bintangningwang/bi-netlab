// Titik masuk aplikasi: merangkai store, meja 3D, terminal, GUI, PC, dan modul.

import { createStore } from './core/store.js';
import { createCli, exportConfig, ROS_VERSION } from './core/routeros.js';
import { routerView } from './core/netsim.js';
import { gradeModule, getModule } from './core/grader.js';
import { el, toast, download, armButton } from './ui/dom.js';
import { createTerminal } from './ui/terminal.js';
import { mountCabling } from './ui/cabling.js';
import { mountWinbox, mountWebfig } from './ui/access.js';
import { mountPc } from './ui/pc.js';
import { mountModule } from './ui/module.js';
import { mountPtp } from './ui/ptp.js';
import { deviceStore } from './core/devstore.js';
import { mountSwitch } from './ui/switch.js';

const store = createStore();
const cli = createCli(store, { source: 'cli' });

// ---------------------------------------------------------------------------
// Tema
// ---------------------------------------------------------------------------
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem('netlab3d.theme', t);
  } catch {
    /* abaikan */
  }
}
let theme = 'light';
try {
  theme = localStorage.getItem('netlab3d.theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
} catch {
  /* abaikan */
}
applyTheme(theme);
document.getElementById('themeBtn').addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  applyTheme(theme);
});

// ---------------------------------------------------------------------------
// Tab panel kanan
// ---------------------------------------------------------------------------
const tabs = document.getElementById('tabs');
function openTab(name) {
  setPanelCollapsed(false);
  if (/^pc\d$/.test(name)) {
    selectPc(name);
    name = 'pcs';
  }
  for (const b of tabs.querySelectorAll('button')) b.classList.toggle('active', b.dataset.tab === name);
  for (const p of document.querySelectorAll('.tab-pane')) p.classList.toggle('active', p.dataset.pane === name);
  if (name === 'terminal') term.focus();
  if (name === 'terminal2') term2.focus();
}
// Panel bisa diciutkan ke samping supaya meja 3D lebih lega
const layout = document.getElementById('layout');
const panelToggle = document.getElementById('panelToggle');
function setPanelCollapsed(on) {
  if (layout.classList.contains('panel-collapsed') === on) return;
  layout.classList.toggle('panel-collapsed', on);
  panelToggle.setAttribute('aria-expanded', String(!on));
  panelToggle.title = on ? 'Tampilkan panel' : 'Ciutkan panel ke samping';
  panelToggle.setAttribute('aria-label', panelToggle.title);
  try {
    localStorage.setItem('netlab3d.panelCollapsed', on ? '1' : '0');
  } catch {}
}
panelToggle.addEventListener('click', () => setPanelCollapsed(!layout.classList.contains('panel-collapsed')));
try {
  if (localStorage.getItem('netlab3d.panelCollapsed') === '1') setPanelCollapsed(true);
} catch {}

const pcTabs = document.getElementById('pcTabs');
function selectPc(pc) {
  for (const b of pcTabs.querySelectorAll('button')) b.classList.toggle('active', b.dataset.pc === pc);
  for (const p of document.querySelectorAll('.pc-pane')) p.classList.toggle('active', p.dataset.pcpane === pc);
}
pcTabs.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pc]');
  if (b) selectPc(b.dataset.pc);
});
tabs.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (b) openTab(b.dataset.tab);
});

// ---------------------------------------------------------------------------
// Terminal RouterOZ
// ---------------------------------------------------------------------------
const paneTerminal = document.getElementById('paneTerminal');
const chips = el(
  'div',
  { class: 'chips' },
  ['/interface print', '/ip address print', '/ip dhcp-client print', '/ip route print', '/ip firewall nat print', '/ip dns print', 'ping 8.8.8.8 count=3', '/export'].map((c) =>
    el('button', { class: 'chip', onclick: () => term.run(c) }, c)
  )
);
const termToolbar = el(
  'div',
  { class: 'term-toolbar' },
  el('span', { class: 'title' }, 'Console hAPi mini (serial)'),
  el('button', { class: 'btn small', onclick: () => term.clear() }, 'Bersihkan'),
  el('button', { class: 'btn small', onclick: () => download(`${store.get().router.identity}.rsc`, exportConfig(store.get()) + '\n') }, 'Unduh .rsc')
);
const termWrap = el('div', { class: 'term-wrap' });
paneTerminal.append(termToolbar, chips, termWrap);

const banner = [
  '',
  '  MMM      MMM       KKK                          TTTTTTTTTTT       KKK',
  '  MMMM    MMMM       KKK                          TTTTTTTTTTT       KKK',
  '  MMM MMMM MMM  III  KKK  KKK  RRRRRR     OOOOOO      TTT     EEEE  KKK  KKK',
  '  MMM  MM  MMM  III  KKKKK     RRR  RRR  OOO  OOO     TTT     EEE   KKKKK',
  '  MMM      MMM  III  KKK KKK   RRRRRR    OOO  OOO     TTT     EEE   KKK KKK',
  '  MMM      MMM  III  KKK  KKK  RRR  RRR   OOOOOO      TTT     EEEE  KKK  KKK',
  '',
].map((t) => ({ text: t, cls: 'banner' }));
const term = createTerminal(termWrap, {
  prompt: () => cli.prompt(),
  exec: (line) => cli.exec(line),
  complete: (line) => cli.complete(line),
  banner: [
    ...banner,
    { text: `  MikroTek RouterOZ ${ROS_VERSION} — simulator NetLab 3D`, cls: 'ok' },
    { text: '  Model: hAPi mini (RB931-2nD) · ether1, ether2, ether3, wlan1', cls: 'hint' },
    { text: '  Ketik ? untuk bantuan, Tab untuk melengkapi perintah, ↑/↓ untuk riwayat.', cls: 'muted' },
    '',
  ],
});

// Perubahan dari WinBocks/WebFiq/modul ditampilkan sebagai "CLI Sync".
store.subscribe((st, meta) => {
  if (meta.reset) {
    term.clear();
    term.print([{ text: 'Lab direset: semua kabel UTP dicabut dan router kembali ke konfigurasi kosong.', cls: 'warn' }]);
  } else if (meta.cli && meta.source && meta.source !== 'cli' && !meta.device) {
    term.print([{ text: `# [${meta.source}] ${meta.cli}`, cls: 'sync' }]);
  }
  term.refreshPrompt();
});

// ---------------------------------------------------------------------------
// Panel lain
// ---------------------------------------------------------------------------
mountWinbox(document.getElementById('paneWinbox'), store);
mountWebfig(document.getElementById('paneWebfig'), store);
mountPc(document.getElementById('panePc1'), store, 'pc1');
mountPc(document.getElementById('panePc2'), store, 'pc2');
mountPc(document.getElementById('panePc3'), store, 'pc3');
mountPc(document.getElementById('panePc4'), store, 'pc4');

// ---------------------------------------------------------------------------
// Terminal R2 (router kedua di Gedung C)
// ---------------------------------------------------------------------------
const r2Store = deviceStore(store, 'r2');
const cli2 = createCli(r2Store, { source: 'cli' });
const term2Wrap = el('div', { class: 'term-wrap' });
document.getElementById('paneTerminal2').append(
  el(
    'div',
    { class: 'term-toolbar' },
    el('span', { class: 'title' }, 'Console R2 · Gedung C (hAPi mini kedua)'),
    el('button', { class: 'btn small', onclick: () => term2.clear() }, 'Bersihkan'),
    el('button', { class: 'btn small', onclick: () => download(`${store.get().r2.identity}.rsc`, exportConfig(r2Store.get()) + '\n') }, 'Unduh .rsc')
  ),
  el(
    'div',
    { class: 'chips' },
    ['/ip address print', '/ip route print', 'ping 10.10.10.1 count=3', 'ping 192.168.10.1 count=3', 'ping 8.8.8.8 count=3', '/export'].map((c) => el('button', { class: 'chip', onclick: () => term2.run(c) }, c))
  ),
  term2Wrap
);
const term2 = createTerminal(term2Wrap, {
  prompt: () => cli2.prompt(),
  exec: (line) => cli2.exec(line),
  complete: (line) => cli2.complete(line),
  banner: [
    { text: `  MikroTek RouterOZ ${ROS_VERSION} — router R2 (Gedung C)`, cls: 'ok' },
    { text: '  Router terpisah dari hAPi utama: punya IP, rute, NAT, dan firewall sendiri.', cls: 'hint' },
    { text: '  Sambungkan ether1 R2 ke ether3 router utama untuk Modul 09.', cls: 'muted' },
    '',
  ],
});
store.subscribe((st, meta) => {
  if (meta.reset) term2.clear();
  term2.refreshPrompt();
});
mountPtp(document.getElementById('panePtp'), store);
mountSwitch(document.getElementById('paneSwitch'), store);
mountModule(document.getElementById('paneModule'), store, { cli: createCli(store, { source: 'modul' }), cliR2: createCli(deviceStore(store, 'r2'), { source: 'modul' }), onOpenTab: openTab });

// ---------------------------------------------------------------------------
// Header: LED port & nilai
// ---------------------------------------------------------------------------
const scorePill = document.getElementById('scorePill');
const scoreValue = document.getElementById('scoreValue');
scorePill.addEventListener('click', () => openTab('module'));
let lastScore = null;
let lastModule = null;
function renderHeader(st) {
  const v = routerView(st);
  for (const chip of document.querySelectorAll('[data-led]')) {
    const n = chip.dataset.led;
    chip.classList.toggle('up', !!v.running[n]);
    chip.classList.toggle('disabled', !!st.router.interfaces[n]?.disabled);
    chip.title = `${n}: ${st.router.interfaces[n]?.disabled ? 'disabled' : v.running[n] ? 'link up' : 'no link'}`;
  }
  const g = gradeModule(st);
  const code = getModule(st.moduleId).code;
  scorePill.querySelector('span').textContent = code;
  scorePill.title = `Lihat penilaian ${code}`;
  scoreValue.textContent = `${g.score}/${g.max}`;
  scorePill.classList.toggle('full', g.score === g.max);
  if (lastScore !== null && lastModule === st.moduleId && g.score === g.max && lastScore < g.max) {
    toast(`Selamat! ${code} selesai dengan nilai 100.`, 'ok');
  }
  lastScore = g.score;
  lastModule = st.moduleId;
}
store.subscribe(renderHeader);
renderHeader(store.get());

armButton(document.getElementById('resetBtn'), 'Yakin reset? Klik lagi', () => store.reset());

// ---------------------------------------------------------------------------
// Splitter panel
// ---------------------------------------------------------------------------
const splitter = document.getElementById('splitter');
splitter.addEventListener('pointerdown', (e) => {
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add('drag');
  const move = (ev) => {
    const w = Math.min(Math.max(window.innerWidth - ev.clientX, 360), window.innerWidth * 0.75);
    document.documentElement.style.setProperty('--panel-w', `${w}px`);
  };
  const up = () => {
    splitter.classList.remove('drag');
    splitter.removeEventListener('pointermove', move);
    splitter.removeEventListener('pointerup', up);
  };
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', up);
});

// ---------------------------------------------------------------------------
// Meja 3D + pemasangan kabel
// ---------------------------------------------------------------------------
const hint = document.getElementById('stageHint');
let scene = null;
const cabling = mountCabling(document.getElementById('patchbar'), store, {
  setHint: (text, active) => {
    hint.textContent = text;
    hint.classList.toggle('active', !!active);
  },
  onPendingChange: (p) => scene?.setPending(p),
});

const DEVICE_TAB = { router: 'terminal', r2: 'terminal2', pc1: 'pc1', pc2: 'pc2', pc3: 'pc3', pc4: 'pc4', lhgA: 'ptp', lhgB: 'ptp', sw: 'switch', ont: 'module', ap: 'module' };
import('./ui/scene3d.js')
  .then(({ createScene }) => {
    scene = createScene(document.getElementById('stage'), store, {
      onPortClick: (p) => cabling.portClicked(p),
      onDeviceClick: (d) => DEVICE_TAB[d] && openTab(DEVICE_TAB[d]),
      onCameraChange: () => {
        for (const x of camButtons.children) x.classList.remove('active');
      },
    });
    window.__netlab = { store, scene };
  })
  .catch((err) => {
    console.error(err);
    document.getElementById('stage').append(
      el('div', { class: 'webgl-fallback' }, 'Meja 3D gagal dimuat (cek koneksi internet untuk library three.js). Pemasangan kabel tetap bisa lewat daftar di bawah.')
    );
  });

const camButtons = document.getElementById('camButtons');
camButtons.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-cam]');
  if (!b || !scene) return;
  for (const x of camButtons.children) x.classList.toggle('active', x === b);
  scene.setCamera(b.dataset.cam);
});
const navHelp = document.getElementById('navHelp');
document.getElementById('zoomCtl').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-zoom]');
  if (!b) return;
  const z = b.dataset.zoom;
  if (z === 'help') {
    navHelp.hidden = !navHelp.hidden;
    b.setAttribute('aria-expanded', String(!navHelp.hidden));
    return;
  }
  if (!scene) return;
  if (z === 'in') scene.zoomBy(0.7);
  if (z === 'out') scene.zoomBy(1.4);
  if (z === 'home') {
    scene.setCamera('iso');
    for (const x of camButtons.children) x.classList.toggle('active', x.dataset.cam === 'iso');
  }
});
const labelBtn = document.getElementById('labelBtn');
labelBtn.addEventListener('click', () => {
  const on = labelBtn.getAttribute('aria-pressed') !== 'true';
  labelBtn.setAttribute('aria-pressed', String(on));
  scene?.setLabels(on);
});

window.__netlab = { store };
term.focus();
