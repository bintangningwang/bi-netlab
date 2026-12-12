import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli, exportConfig } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { reach, pcView, segmentOf } from '../js/core/netsim.js';
import { gradeModule, getModule } from '../js/core/grader.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');
const m11 = getModule('m11');

function lab() {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  store.update((d) => {
    d.moduleId = 'm11';
    for (const [a, b] of m11.cables) cfg.connectCable(d, a, b);
    for (const p of ['pc1', 'pc2']) cfg.setPcConfig(d, p, m11.prereqPc);
  });
  for (const c of m11.prerequisites) cli.exec(c);
  return { store, cli };
}
const run = (cli, cmds) => {
  for (const c of cmds.filter((x) => !x.startsWith('#'))) assert.doesNotMatch(text(cli.exec(c)), /failure|invalid value|bad command|expected end/, c);
};

test('Modul 11: solusi lengkap = 100', () => {
  const { store, cli } = lab();
  run(cli, m11.solution);
  store.update((d) => m11.applyExtra(d));
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  // Guru masih bisa ke Siswa? Balasan Siswa→Guru ikut di-drop (tanpa established) — sesuai kenyataan.
  assert.equal(reach(store.get(), 'pc1', pcView(store.get(), 'pc2').ip).ok, false);
});

test('tanpa konfigurasi switch, frame bertag tidak sampai ke laptop', () => {
  const { store, cli } = lab();
  run(cli, m11.solution);
  assert.match(pcView(store.get(), 'pc1').ip, /^169\.254/);
  // PVID default 1 di semua port: laptop satu segmen dengan ether2 untagged, bukan dengan VLAN
  assert.ok(segmentOf(store.get(), 'router:ether2').has('pc1:eth0'));
  assert.equal(segmentOf(store.get(), 'router:vlan10').has('pc1:eth0'), false);
});

test('VLAN yang tidak di-tag di trunk terputus', () => {
  const { store, cli } = lab();
  run(cli, m11.solution);
  store.update((d) => {
    m11.applyExtra(d);
    cfg.setSwitchPort(d, 'P1', { tagged: '10' });
  });
  assert.ok(pcView(store.get(), 'pc1').ip.startsWith('192.168.11.'));
  assert.match(pcView(store.get(), 'pc2').ip, /^169\.254/);
  // port access salah VLAN
  store.update((d) => {
    m11.applyExtra(d);
    cfg.setSwitchPort(d, 'P3', { pvid: 10 });
  });
  assert.ok(pcView(store.get(), 'pc2').ip.startsWith('192.168.11.'));
});

test('validasi & export VLAN', () => {
  const { store, cli } = lab();
  assert.match(text(cli.exec('/interface vlan add name=v vlan-id=5000 interface=ether2')), /vlan-id/);
  assert.match(text(cli.exec('/interface vlan add vlan-id=10 interface=wlan1')), /interface/);
  run(cli, ['/interface vlan add vlan-id=10 interface=ether2']);
  assert.match(text(cli.exec('/interface vlan add vlan-id=10 interface=ether2 name=lain')), /already exists/);
  assert.match(text(cli.exec('/ip address add address=1.1.1.1/24 interface=vlan99')), /interface/);
  run(cli, ['/ip address add address=192.168.11.1/24 interface=vlan10']);
  assert.match(exportConfig(store.get()), /\/interface vlan\nadd interface=ether2 name=vlan10 vlan-id=10\n[\s\S]*interface=vlan10/);
  assert.throws(() => store.update((d) => cfg.setSwitchPort(d, 'P1', { tagged: 'abc' })), /VLAN tagged/);
  assert.match(text(cli.exec('/interface print')), /vlan10\s+vlan/);
});
