import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli } from '../js/core/routeros.js';
import { deviceStore } from '../js/core/devstore.js';
import * as cfg from '../js/core/config.js';
import { reach, resolveName, pcView } from '../js/core/netsim.js';
import { gradeModule, getModule } from '../js/core/grader.js';
import { winCmd } from '../js/ui/pc.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');

function lab(id) {
  const m = getModule(id);
  const store = createStore({ persist: false });
  const cli = createCli(store);
  const cli2 = createCli(deviceStore(store, 'r2'));
  store.update((d) => {
    d.moduleId = id;
    for (const [a, b] of m.cables) cfg.connectCable(d, a, b);
    for (const p of ['pc1', 'pc2']) cfg.setPcConfig(d, p, m.prereqPc);
  });
  if (m.resetFirst) cli.exec('/system reset-configuration');
  for (const c of m.prerequisites) cli.exec(c);
  return { store, cli, cli2, m };
}
const ok = (cli, cmds) => {
  for (const c of cmds) assert.doesNotMatch(text(cli.exec(c)), /failure|invalid value|bad command|expected end/, c);
};

test('Modul 09: solusi lengkap = 100', () => {
  const { store, cli, cli2, m } = lab('m09');
  const { pc, ...c } = m.pc;
  store.update((d) => cfg.setPcConfig(d, pc, c));
  ok(cli, m.solution);
  ok(cli2, m.solutionR2);
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  assert.match(text(winCmd(store, 'pc4', 'tracert 8.8.8.8')), /192\.168\.30\.1[\s\S]*10\.10\.10\.1[\s\S]*192\.168\.100\.1/);
});

test('Modul 09: rute satu arah saja → balasan tidak kembali', () => {
  const { store, cli, cli2, m } = lab('m09');
  const { pc, ...c } = m.pc;
  store.update((d) => cfg.setPcConfig(d, pc, c));
  ok(cli, [m.solution[0]]);
  ok(cli2, m.solutionR2);
  const ip1 = pcView(store.get(), 'pc1').ip;
  const r = reach(store.get(), 'pc4', ip1);
  assert.equal(r.ok, false);
  assert.match(r.reason, /balasannya tidak bisa kembali/);
  assert.equal(reach(store.get(), 'pc4', '8.8.8.8').ok, false);
  assert.equal(gradeModule(store.get()).score < 100, true);
  ok(cli, [m.solution[1]]);
  assert.ok(reach(store.get(), 'pc4', ip1).ok);
});

test('Modul 09: R2 punya konfigurasi & identity sendiri, terpisah dari R1', () => {
  const { store, cli2 } = lab('m09');
  ok(cli2, ['/system identity set name=R2-Lab', '/ip address add address=10.10.10.2/30 interface=ether1']);
  assert.equal(store.get().r2.identity, 'R2-Lab');
  assert.equal(store.get().router.identity, 'MikroTek');
  assert.match(cli2.prompt(), /R2-Lab/);
  assert.equal(store.get().router.addresses.some((a) => a.address.startsWith('10.10.10')), false);
  // DHCP server di R2 ikut bekerja
  store.update((d) => cfg.setPcConfig(d, 'pc4', { mode: 'dhcp' }));
  ok(cli2, ['/ip address add address=192.168.30.1/24 interface=ether2', '/ip pool add name=p30 ranges=192.168.30.50-192.168.30.60', '/ip dhcp-server add interface=ether2 address-pool=p30 disabled=no', '/ip dhcp-server network add address=192.168.30.0/24 gateway=192.168.30.1 dns-server=8.8.8.8']);
  assert.equal(pcView(store.get(), 'pc4').ip, '192.168.30.50');
  assert.equal(pcView(store.get(), 'pc4').dhcpServer, '192.168.30.1');
});

test('Modul 10: skenario rusak bernilai 0 dan solusi = 100', () => {
  const { store, cli, m } = lab('m10');
  const g0 = gradeModule(store.get());
  assert.equal(g0.score, 0);
  assert.match(pcView(store.get(), 'pc1').ip, /^169\.254/);
  ok(cli, m.solution);
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
});

test('Modul 10: perbaikan bertahap menaikkan nilai', () => {
  const { store, cli, m } = lab('m10');
  let prev = 0;
  for (const c of m.solution) {
    cli.exec(c);
    const sc = gradeModule(store.get()).score;
    assert.ok(sc >= prev, `${c}: ${sc} < ${prev}`);
    prev = sc;
  }
  assert.equal(prev, 100);
  assert.ok(resolveName(store.get(), 'pc1', 'google.com').ok);
});
