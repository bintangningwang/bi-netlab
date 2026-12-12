import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli, exportConfig } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { pcView, reach, dhcpServerView } from '../js/core/netsim.js';
import { gradeModule, getModule } from '../js/core/grader.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');
const m02 = getModule('m02');

function lab() {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  store.update((d) => {
    d.moduleId = 'm02';
    for (const [a, b] of m02.cables) cfg.connectCable(d, a, b);
  });
  for (const c of m02.prerequisites) cli.exec(c);
  return { store, cli };
}
const setDhcp = (store, pc = 'pc1') => store.update((d) => cfg.setPcConfig(d, pc, { mode: 'dhcp' }));

test('Modul 02: solusi lengkap = 100', () => {
  const { store, cli } = lab();
  assert.equal(gradeModule(store.get()).results.find((r) => r.id === 'base').pass, true);
  for (const c of m02.solution) assert.ok(!text(cli.exec(c)).includes('failure'), c);
  setDhcp(store);
  setDhcp(store, 'pc2');
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  assert.equal(pcView(store.get(), 'pc1').ip, '192.168.10.100');
  assert.equal(pcView(store.get(), 'pc2').ip, '192.168.10.101');
  assert.ok(reach(store.get(), 'pc2', '8.8.8.8').ok);
  const leases = text(cli.exec('/ip dhcp-server lease print'));
  assert.match(leases, /192\.168\.10\.100\s+04:42:1A:84:45:E6/);
});

test('dhcp-server default disabled=yes → PC dapat APIPA', () => {
  const { store, cli } = lab();
  cli.exec('/ip pool add name=p ranges=192.168.10.100-192.168.10.110');
  cli.exec('/ip dhcp-server add interface=ether2 address-pool=p');
  setDhcp(store);
  assert.match(pcView(store.get(), 'pc1').ip, /^169\.254\./);
  assert.match(text(cli.exec('/ip dhcp-server print')), /\d X dhcp1/);
  cli.exec('/ip dhcp-server enable dhcp1');
  assert.equal(pcView(store.get(), 'pc1').ip, '192.168.10.100');
});

test('tanpa network: PC dapat IP tapi tanpa gateway', () => {
  const { store, cli } = lab();
  cli.exec('/ip pool add name=p ranges=192.168.10.100-192.168.10.110');
  cli.exec('/ip dhcp-server add interface=ether2 address-pool=p disabled=no');
  setDhcp(store);
  const v = pcView(store.get(), 'pc1');
  assert.equal(v.ip, '192.168.10.100');
  assert.equal(v.gateway, '');
  assert.equal(reach(store.get(), 'pc1', '8.8.8.8').ok, false);
});

test('pool beda subnet → server invalid', () => {
  const { store, cli } = lab();
  cli.exec('/ip pool add name=p ranges=10.0.0.10-10.0.0.20');
  cli.exec('/ip dhcp-server add interface=ether2 address-pool=p disabled=no');
  const s = dhcpServerView(store.get())[0];
  assert.equal(s.status, 'invalid');
  assert.match(text(cli.exec('/ip dhcp-server print')), /\d I dhcp1[\s\S]*tidak satu subnet/);
});

test('validasi pool & server', () => {
  const { cli } = lab();
  assert.match(text(cli.exec('/ip pool add name=x ranges=192.168.10.200-192.168.10.100')), /invalid value for argument ranges/);
  assert.match(text(cli.exec('/ip dhcp-server add interface=ether2 address-pool=tidakada')), /address-pool/);
  cli.exec('/ip pool add name=p ranges=192.168.10.100-192.168.10.110');
  cli.exec('/ip dhcp-server add interface=ether2 address-pool=p');
  assert.match(text(cli.exec('/ip dhcp-server add interface=ether2 address-pool=p')), /already is a dhcp server/);
  assert.match(text(cli.exec('/ip pool remove p')), /used by dhcp-server/);
});

test('IP statis di dalam pool tidak dibagikan ulang', () => {
  const { store, cli } = lab();
  for (const c of m02.solution) cli.exec(c);
  store.update((d) => cfg.setPcConfig(d, 'pc2', { mode: 'static', ip: '192.168.10.100', mask: '255.255.255.0', gateway: '192.168.10.1', dns: '192.168.10.1' }));
  setDhcp(store);
  assert.equal(pcView(store.get(), 'pc1').ip, '192.168.10.101');
});

test('export DHCP server', () => {
  const { store, cli } = lab();
  for (const c of m02.solution) cli.exec(c);
  const e = exportConfig(store.get());
  assert.match(e, /\/ip pool\nadd name=dhcp-lan ranges=192\.168\.10\.100-192\.168\.10\.200/);
  assert.match(e, /\/ip dhcp-server\nadd address-pool=dhcp-lan disabled=no interface=ether2 name=dhcp-lan/);
  assert.match(e, /\/ip dhcp-server network\nadd address=192\.168\.10\.0\/24 dns-server=192\.168\.10\.1 gateway=192\.168\.10\.1/);
  // export per-menu
  assert.doesNotMatch(text(cli.exec('/ip dhcp-server network export')), /\/ip pool/);
});

test('state lama tanpa field DHCP dinormalisasi', () => {
  const old = cfg.createInitialState();
  delete old.router.pools;
  delete old.router.dhcpServers;
  delete old.moduleId;
  const n = cfg.normalizeState(old);
  assert.deepEqual(n.router.pools, []);
  assert.equal(n.moduleId, 'm01');
});
