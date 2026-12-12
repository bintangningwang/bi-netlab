import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli, exportConfig } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { reach, resolveName, pcHotspot, hotspotLogin, hotspotView } from '../js/core/netsim.js';
import { gradeModule, getModule } from '../js/core/grader.js';
import { winCmd } from '../js/ui/pc.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');
const m03 = getModule('m03');

function lab() {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  store.update((d) => {
    d.moduleId = 'm03';
    for (const [a, b] of m03.cables) cfg.connectCable(d, a, b);
    for (const p of ['pc1', 'pc2']) cfg.setPcConfig(d, p, m03.prereqPc);
  });
  for (const c of m03.prerequisites) cli.exec(c);
  return { store, cli };
}
const login = (store, pc, u, p) => store.update((d) => hotspotLogin(d, pc, u, p));

test('Modul 03: solusi lengkap = 100', () => {
  const { store, cli } = lab();
  for (const c of m03.solution) assert.ok(!text(cli.exec(c)).match(/failure|invalid|bad command/), c);
  const before = reach(store.get(), 'pc1', '8.8.8.8');
  assert.equal(before.ok, false);
  assert.equal(before.code, 'hotspot');
  // sebelum login DNS & router tetap bisa dijangkau
  assert.ok(reach(store.get(), 'pc1', '192.168.10.1').ok);
  assert.ok(resolveName(store.get(), 'pc1', 'google.com').ok);
  assert.equal(resolveName(store.get(), 'pc1', 'login.lab').ip, '192.168.10.1');
  login(store, 'pc1', 'siswa1', 'lab123');
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  assert.match(text(cli.exec('/ip hotspot active print')), /siswa1\s+192\.168\.10\.100/);
});

test('password salah & shared-users', () => {
  const { store, cli } = lab();
  for (const c of m03.solution) cli.exec(c);
  assert.throws(() => login(store, 'pc1', 'siswa1', 'salah'), /invalid username or password/);
  login(store, 'pc1', 'siswa1', 'lab123');
  assert.throws(() => login(store, 'pc2', 'siswa1', 'lab123'), /no more sessions/);
  cli.exec('/ip hotspot user profile set siswa shared-users=2');
  login(store, 'pc2', 'siswa1', 'lab123');
  assert.ok(reach(store.get(), 'pc2', '8.8.8.8').ok);
});

test('logout lewat /ip hotspot active remove memblokir lagi', () => {
  const { store, cli } = lab();
  for (const c of m03.solution) cli.exec(c);
  login(store, 'pc1', 'siswa1', 'lab123');
  cli.exec('/ip hotspot active remove 0');
  assert.equal(pcHotspot(store.get(), 'pc1').loggedIn, false);
  assert.equal(reach(store.get(), 'pc1', '8.8.8.8').ok, false);
  assert.match(text(winCmd(store, 'pc1', 'ping 8.8.8.8 -n 1')), /belum login/);
});

test('hotspot default disabled=yes dan invalid tanpa IP', () => {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  cli.exec('/ip hotspot add interface=ether3');
  const h = hotspotView(store.get())[0];
  assert.equal(h.disabled, true);
  assert.equal(h.status, 'invalid');
  assert.match(text(cli.exec('/ip hotspot print')), /\d X hotspot1/);
});

test('validasi hotspot', () => {
  const { cli } = lab();
  assert.match(text(cli.exec('/ip hotspot user profile add name=x rate-limit=cepat')), /rate-limit/);
  assert.match(text(cli.exec('/ip hotspot user add name=a profile=tidakada')), /profile/);
  assert.match(text(cli.exec('/ip hotspot add interface=ether2 profile=tidakada')), /profile/);
  assert.match(text(cli.exec('/ip hotspot user profile remove 0')), /default/);
  for (const c of m03.solution) cli.exec(c);
  assert.match(text(cli.exec('/ip hotspot user profile remove siswa')), /used by user/);
});

test('export hotspot', () => {
  const { store, cli } = lab();
  for (const c of m03.solution) cli.exec(c);
  const e = exportConfig(store.get());
  assert.match(e, /\/ip hotspot profile\nadd dns-name=login\.lab name=hsprof-lab/);
  assert.match(e, /\/ip hotspot user profile\nadd name=siswa rate-limit=1M\/2M/);
  assert.match(e, /\/ip hotspot\nadd address-pool=dhcp-lan disabled=no interface=ether2 name=hs-lab profile=hsprof-lab/);
  assert.match(e, /\/ip hotspot user\nadd name=siswa1 password=lab123 profile=siswa/);
});
