import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli, exportConfig } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { MODULES, getModule, gradeModule as gradeModuleFor } from '../js/core/grader.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');
const body = (s) => s.split('\n').filter((l) => !l.startsWith('#')).join('\n');

function bigConfig() {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  const cmds = [
    ...getModule('m02').prerequisites,
    ...getModule('m02').solution.filter((c) => !c.includes('print')),
    ...getModule('m03').solution.filter((c) => !c.includes('print')),
    ...getModule('m04').solution.filter((c) => !c.includes('print')),
    ...getModule('m05').solution.filter((c) => !c.includes('print')),
    '/ip hotspot profile set default dns-name=wifi.lab',
    '/interface set ether3 comment=GedungB',
    '/ip route add dst-address=10.10.0.0/16 gateway=192.168.10.254',
    '/ip service set telnet disabled=yes',
    '/ip service set winbox address=192.168.10.0/24',
    '/system identity set name=R-Lab',
  ];
  for (const c of cmds) {
    const t = text(cli.exec(c));
    assert.ok(!/failure|invalid|bad command|expected/.test(t), `${c} -> ${t}`);
  }
  return { store, cli };
}

test('export file → reset → import menghasilkan konfigurasi identik', () => {
  const { store, cli } = bigConfig();
  const before = body(exportConfig(store.get()));
  cli.exec('/export file=konfig');
  assert.ok(store.get().files.some((f) => f.name === 'konfig.rsc' && f.type === 'script'));
  cli.exec('/system reset-configuration');
  assert.equal(store.get().router.addresses.length, 0);
  assert.ok(store.get().files.some((f) => f.name === 'konfig.rsc'), 'file bertahan setelah reset');
  const r = cli.exec('/import file-name=konfig.rsc');
  assert.match(text(r), /executed successfully/, text(r));
  assert.equal(body(exportConfig(store.get())), before);
  assert.equal(store.get().events.restores.at(-1).type, 'import');
});

test('import berhenti di baris pertama yang error', () => {
  const { cli } = bigConfig();
  cli.exec('/export file=konfig');
  const r = cli.exec('/import konfig.rsc'); // belum di-reset → duplikat
  assert.match(text(r), /Script Error: import dihentikan di baris \d+/);
});

test('backup menyimpan user & password, export tidak', () => {
  const { store, cli } = bigConfig();
  cli.exec('/user set admin password=Rahasia#1');
  cli.exec('/user add name=monitor group=read password=lihat123');
  assert.doesNotMatch(exportConfig(store.get()), /monitor|Rahasia/);
  assert.match(text(cli.exec('/system backup save name=harian')), /harian\.backup/);
  cli.exec('/system reset-configuration');
  assert.equal(store.get().router.users.length, 1);
  assert.equal(store.get().router.users[0].password, '');
  cli.exec('/system backup load name=harian.backup');
  assert.equal(store.get().router.users.length, 2);
  assert.equal(store.get().router.users[0].password, 'Rahasia#1');
  assert.equal(store.get().router.identity, 'R-Lab');
  assert.match(text(cli.exec('/import harian.backup')), /not a script/);
  assert.match(text(cli.exec('/file print')), /harian\.backup\s+backup/);
});

test('login: password, grup read, service & address', () => {
  const { store, cli } = bigConfig();
  const st = () => store.get();
  assert.ok(cfg.checkLogin(st(), { user: 'admin', password: '' }).ok);
  assert.match(text(cli.exec('/password old-password="" new-password=Lab#2026 confirm-new-password=Lab#2026')), /password changed/);
  assert.equal(cfg.checkLogin(st(), { user: 'admin', password: '' }).ok, false);
  assert.ok(cfg.checkLogin(st(), { user: 'admin', password: 'Lab#2026' }).ok);
  cli.exec('/user add name=guru group=read password=guru1234');
  assert.equal(cfg.checkLogin(st(), { user: 'guru', password: 'guru1234' }).readOnly, true);
  // winbox dibatasi 192.168.10.0/24
  assert.ok(cfg.checkLogin(st(), { user: 'admin', password: 'Lab#2026', srcIp: '192.168.10.100', service: 'winbox' }).ok);
  assert.match(cfg.checkLogin(st(), { user: 'admin', password: 'Lab#2026', srcIp: '192.168.20.10', service: 'winbox' }).error, /tidak termasuk/);
  cli.exec('/ip service disable www');
  assert.match(cfg.checkLogin(st(), { user: 'admin', password: 'Lab#2026', srcIp: '192.168.10.100', service: 'www' }).error, /disabled/);
  // user read tidak bisa mengubah
  const ro = createCli(store, { readOnly: true, user: 'guru' });
  assert.match(text(ro.exec('/ip address add address=1.1.1.1/32 interface=ether3')), /not enough permissions/);
  assert.match(text(ro.exec('/ip address print')), /192\.168\.10\.1/);
  // tidak boleh menghapus user full terakhir
  assert.match(text(cli.exec('/user remove admin')), /at least one enabled user in group full/);
});

test('semua modul berjumlah 100 poin dan 8 modul', () => {
  assert.equal(MODULES.length, 11);
  for (const m of MODULES) assert.equal(m.steps.reduce((a, s) => a + s.points, 0), 100, m.id);
});

function modLab(id) {
  const m = getModule(id);
  const store = createStore({ persist: false });
  const cli = createCli(store);
  store.update((d) => {
    d.moduleId = id;
    for (const [a, b] of m.cables) cfg.connectCable(d, a, b);
    for (const p of ['pc1', 'pc2']) cfg.setPcConfig(d, p, m.prereqPc);
  });
  for (const c of m.prerequisites) cli.exec(c);
  return { store, cli, m };
}

test('Modul 07: solusi lengkap = 100', () => {
  const { store, cli, m } = modLab('m07');
  for (const c of m.solution) assert.doesNotMatch(text(cli.exec(c)), /failure|invalid value|bad command/, c);
  const g = gradeModuleFor(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
});

test('Modul 08: solusi lengkap = 100 (backup load) dan juga lewat import', () => {
  for (const via of ['backup', 'import']) {
    const { store, cli, m } = modLab('m08');
    const cmds = via === 'backup' ? m.solution : ['/export file=konfig-lab', '/system backup save name=harian', '/system reset-configuration', '/import file-name=konfig-lab.rsc'];
    for (const c of cmds) assert.doesNotMatch(text(cli.exec(c)), /failure|invalid value|bad command|Script Error/, c);
    const g = gradeModuleFor(store.get());
    assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), [], via);
    assert.equal(g.score, 100);
  }
});

test('Modul 08: restore sebelum reset tidak dihitung', () => {
  const { store, cli } = modLab('m08');
  cli.exec('/system backup save name=harian');
  cli.exec('/system backup load name=harian.backup');
  const g = gradeModuleFor(store.get());
  assert.equal(g.results.find((r) => r.id === 'reset').pass, false);
  assert.equal(g.results.find((r) => r.id === 'restore').pass, false);
});
