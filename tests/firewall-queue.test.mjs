import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli, exportConfig } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { reach, resolveName, pcBandwidth, SERVICES, HOSTS } from '../js/core/netsim.js';
import { gradeModule, getModule } from '../js/core/grader.js';
import { winCmd } from '../js/ui/pc.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');

function lab(id) {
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
const run = (cli, cmds) => {
  for (const c of cmds) {
    const t = text(cli.exec(c));
    assert.ok(!/failure|invalid value|bad command|expected end/.test(t), `${c} -> ${t}`);
  }
};

test('Modul 04: solusi lengkap = 100', () => {
  const { store, cli, m } = lab('m04');
  run(cli, m.solution);
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  assert.match(text(winCmd(store, 'pc1', 'curl detik.com')), /Failed to connect[\s\S]*Diblokir firewall filter rule #0/);
  assert.match(text(winCmd(store, 'pc1', 'curl google.com')), /200 OK/);
});

test('drop input ether1 tanpa established memutus Internet router', () => {
  const { store, cli } = lab('m04');
  cli.exec('/ip firewall filter add chain=input action=drop in-interface=ether1');
  const r = reach(store.get(), 'router', '8.8.8.8');
  assert.equal(r.ok, false);
  assert.match(r.reason, /established,related/);
  // DNS dari PC lewat router juga gagal karena router tak bisa resolve upstream
  assert.equal(resolveName(store.get(), 'pc1', 'google.com').ok, false);
  // place-before memperbaiki urutan
  cli.exec('/ip firewall filter add chain=input action=accept connection-state=established,related place-before=0');
  assert.ok(reach(store.get(), 'router', '8.8.8.8').ok);
  const g = gradeModule(store.get());
  assert.ok(g.results.find((x) => x.id === 'input-est').pass);
});

test('drop forward semua tanpa established ditolak dengan petunjuk', () => {
  const { store, cli } = lab('m04');
  cli.exec('/ip firewall filter add chain=forward action=accept src-address=192.168.10.0/24 connection-state=new');
  cli.exec('/ip firewall filter add chain=forward action=drop');
  const r = reach(store.get(), 'pc1', '8.8.8.8');
  assert.equal(r.ok, false);
  assert.match(r.reason, /balasan/);
  cli.exec('/ip firewall filter add chain=forward action=accept connection-state=established,related');
  cli.exec('/ip firewall filter move 2 0');
  assert.ok(reach(store.get(), 'pc1', '8.8.8.8').ok);
});

test('filter per port & protokol; WinBocks lewat IP ikut firewall', () => {
  const { store, cli } = lab('m04');
  cli.exec('/ip firewall filter add chain=input action=drop protocol=tcp dst-port=8291 in-interface=ether2');
  assert.equal(reach(store.get(), 'pc1', '192.168.10.1', SERVICES.winbox).ok, false);
  assert.ok(reach(store.get(), 'pc1', '192.168.10.1').ok); // ping tetap boleh
  cli.exec('/ip firewall filter add chain=forward action=reject protocol=icmp');
  assert.equal(reach(store.get(), 'pc1', '8.8.8.8').code, 'reject');
  assert.ok(reach(store.get(), 'pc1', HOSTS['google.com'], SERVICES.http).ok);
  assert.match(text(cli.exec('/ip firewall filter add chain=input dst-port=80')), /dst-port can be used only/);
});

test('Modul 05: solusi lengkap = 100 & urutan queue berpengaruh', () => {
  const { store, cli, m } = lab('m05');
  assert.equal(pcBandwidth(store.get(), 'pc1').down, 50e6);
  // urutan salah dulu
  run(cli, ['/queue simple add name=lan target=192.168.10.0/24 max-limit=10M/20M', '/queue simple add name=pc1 target=192.168.10.100/32 max-limit=2M/5M']);
  assert.equal(pcBandwidth(store.get(), 'pc1').down, 20e6);
  assert.equal(gradeModule(store.get()).results.find((x) => x.id === 'order').pass, false);
  run(cli, ['/queue simple move pc1 0']);
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  assert.match(text(winCmd(store, 'pc1', 'speedtest')), /Download:\s+4\.80 Mbps[\s\S]*queue "pc1"/);
  assert.match(text(winCmd(store, 'pc2', 'speedtest')), /Download:\s+19\.20 Mbps/);
  assert.equal(m.id, 'm05');
});

test('validasi queue & export', () => {
  const { store, cli } = lab('m05');
  assert.match(text(cli.exec('/queue simple add target=bukan-ip')), /target/);
  assert.match(text(cli.exec('/queue simple add target=192.168.10.5 max-limit=5M')), /max-limit/);
  run(cli, ['/queue simple add name=pc1 target=192.168.10.100 max-limit=2M/5M', '/ip firewall address-list add list=blok address=detik.com', '/ip firewall filter add chain=forward action=drop dst-address-list=blok comment="Blokir situs"']);
  const e = exportConfig(store.get());
  assert.match(e, /\/queue simple\nadd max-limit=2M\/5M name=pc1 target=192\.168\.10\.100\/32/);
  assert.match(e, /\/ip firewall address-list\nadd address=detik\.com list=blok/);
  assert.match(e, /\/ip firewall filter\nadd action=drop chain=forward comment="Blokir situs" dst-address-list=blok/);
});

test('hotspot rate-limit & queue: yang paling kecil berlaku', () => {
  const { store, cli } = lab('m05');
  run(cli, ['/queue simple add name=pc1 target=192.168.10.100/32 max-limit=2M/5M']);
  const m3 = getModule('m03');
  run(cli, m3.solution.slice(0, 4));
  store.update((d) => {
    d.hotspotSessions = { pc1: { user: 'siswa1', since: Date.now() } };
  });
  const b = pcBandwidth(store.get(), 'pc1');
  assert.equal(b.down, 2e6); // hotspot 1M/2M lebih kecil dari queue 2M/5M
  assert.equal(b.up, 1e6);
});
