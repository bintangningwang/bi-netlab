import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli, exportConfig } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { reach, resolveName, routerView, pcView } from '../js/core/netsim.js';
import { gradeModule, MODULES } from '../js/core/grader.js';

const text = (r) => r.lines.concat(r.stream || []).map((l) => l.text).join('\n');

function lab({ cables = true, pc = true } = {}) {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  if (cables) {
    store.update((d) => {
      for (const [a, b] of MODULES[0].cables) cfg.connectCable(d, a, b);
    });
  }
  if (pc) {
    const { pc: id, ...c } = MODULES[0].pc;
    store.update((d) => cfg.setPcConfig(d, id, { mode: 'static', ...c }));
  }
  return { store, cli };
}

test('lab kosong bernilai 0', () => {
  const { store } = lab({ cables: false, pc: false });
  assert.equal(gradeModule(store.get()).score, 0);
});

test('solusi lengkap Modul 01 lewat CLI = 100 poin', () => {
  const { store, cli } = lab();
  for (const c of MODULES[0].solution) {
    const r = cli.exec(c);
    assert.ok(!r.lines.some((l) => l.cls === 'err'), `${c} -> ${text(r)}`);
  }
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
  assert.equal(g.max, 100);
});

test('tanpa NAT: router bisa ke Internet, PC tidak', () => {
  const { store, cli } = lab();
  cli.exec('/ip dhcp-client add interface=ether1 disabled=no');
  cli.exec('/ip address add address=192.168.10.1/24 interface=ether2');
  assert.ok(reach(store.get(), 'router', '8.8.8.8').ok);
  const r = reach(store.get(), 'pc1', '8.8.8.8');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'nonat');
  // ping ke ONT dari PC juga gagal tanpa NAT (ONT tidak tahu jalan balik)
  assert.equal(reach(store.get(), 'pc1', '192.168.100.1').ok, false);
  cli.exec('/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade');
  assert.ok(reach(store.get(), 'pc1', '8.8.8.8').ok);
  assert.ok(reach(store.get(), 'pc1', '192.168.100.1').ok);
});

test('DNS ke router butuh allow-remote-requests', () => {
  const { store, cli } = lab();
  cli.exec('/ip dhcp-client add interface=ether1 disabled=no');
  cli.exec('/ip address add address=192.168.10.1/24 interface=ether2');
  cli.exec('/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade');
  let r = resolveName(store.get(), 'pc1', 'google.com');
  assert.equal(r.ok, false);
  assert.match(r.reason, /allow-remote-requests/);
  cli.exec('/ip dns set allow-remote-requests=yes');
  r = resolveName(store.get(), 'pc1', 'google.com'); // pakai dynamic server dari ONT
  assert.equal(r.ok, true);
});

test('dhcp-client default disabled=yes seperti RouterOZ v6', () => {
  const { store, cli } = lab();
  cli.exec('/ip dhcp-client add interface=ether1');
  assert.equal(routerView(store.get()).dhcp[0].status, 'stopped');
  cli.exec('/ip dhcp-client enable 0');
  assert.equal(routerView(store.get()).dhcp[0].status, 'bound');
});

test('kabel dicabut → dhcp searching, interface tidak running', () => {
  const { store, cli } = lab();
  cli.exec('/ip dhcp-client add interface=ether1 disabled=no');
  const id = store.get().cables.find((c) => c.b === 'router:ether1').id;
  store.update((d) => cfg.disconnectCable(d, id));
  const v = routerView(store.get());
  assert.equal(v.dhcp[0].status, 'searching...');
  assert.equal(v.running.ether1, false);
});

test('gateway PC salah subnet terdeteksi', () => {
  const { store, cli } = lab();
  for (const c of MODULES[0].solution) cli.exec(c);
  store.update((d) => cfg.setPcConfig(d, 'pc1', { gateway: '192.168.1.1' }));
  const r = reach(store.get(), 'pc1', '8.8.8.8');
  assert.equal(r.ok, false);
  assert.match(r.reason, /tidak satu subnet/);
});

test('navigasi menu, print, remove dinamis ditolak', () => {
  const { cli } = lab();
  cli.exec('/ip dhcp-client add interface=ether1 disabled=no');
  cli.exec('/ip address');
  assert.equal(cli.prompt(), '[admin@MikroTek] /ip address> ');
  cli.exec('add address=192.168.10.1/24 interface=ether2');
  const p = text(cli.exec('print'));
  assert.match(p, /192\.168\.10\.1\/24\s+192\.168\.10\.0\s+ether2/);
  assert.match(p, /D 192\.168\.100\.2\/24/);
  const rm = cli.exec('remove 1');
  assert.match(text(rm), /dynamic/);
  cli.exec('..');
  cli.exec('..');
  assert.equal(cli.prompt(), '[admin@MikroTek] > ');
});

test('error RouterOZ untuk input salah', () => {
  const { cli } = lab();
  assert.match(text(cli.exec('/ip address add address=300.1.1.1/24 interface=ether2')), /invalid value/);
  assert.match(text(cli.exec('/ip address add address=10.0.0.1/24 interface=ether9')), /interface/);
  assert.match(text(cli.exec('/ip address foo')), /bad command name/);
  assert.match(text(cli.exec('/ip address add address=10.0.0.1/24 interface=ether2 warna=biru')), /expected end of command/);
});

test('tab completion', () => {
  const { cli } = lab();
  assert.equal(cli.complete('/ip addr').line, '/ip address ');
  assert.equal(cli.complete('/ip address add inter').line, '/ip address add interface=');
  assert.equal(cli.complete('/ip address add interface=ether').options.length, 3);
  assert.equal(cli.complete('/ip firewall nat add action=masq').line, '/ip firewall nat add action=masquerade ');
});

test('ping dari router & nama domain', () => {
  const { cli } = lab();
  cli.exec('/ip dhcp-client add interface=ether1 disabled=no');
  const r = cli.exec('ping google.com count=3');
  assert.match(text(r), /sent=3 received=3 packet-loss=0%/);
  const r2 = cli.exec('ping 8.8.8.8');
  assert.match(text(r2), /received=4/);
});

test('ping tanpa rute', () => {
  const { cli } = lab();
  const r = cli.exec('ping 8.8.8.8 count=2');
  assert.match(text(r), /packet-loss=100%/);
});

test('export memuat konfigurasi', () => {
  const { store, cli } = lab();
  for (const c of MODULES[0].solution) cli.exec(c);
  const e = exportConfig(store.get());
  assert.match(e, /\/ip address\nadd address=192\.168\.10\.1\/24 comment=LAN interface=ether2 network=192\.168\.10\.0/);
  assert.match(e, /add action=masquerade chain=srcnat out-interface=ether1/);
  assert.match(e, /set allow-remote-requests=yes servers=8\.8\.8\.8,1\.1\.1\.1/);
  assert.match(e, /set \[ find default-name=ether1 \] comment=Internet/);
});

test('PC mode DHCP langsung ke ONT dapat 192.168.100.x', () => {
  const store = createStore({ persist: false });
  store.update((d) => {
    cfg.connectCable(d, 'ont:LAN2', 'pc2:eth0');
    cfg.setPcConfig(d, 'pc2', { mode: 'dhcp' });
  });
  const v = pcView(store.get(), 'pc2');
  assert.equal(v.ip, '192.168.100.11');
  assert.ok(reach(store.get(), 'pc2', '8.8.8.8').ok);
});

test('validasi kabel', () => {
  const store = createStore({ persist: false });
  assert.throws(() => store.update((d) => cfg.connectCable(d, 'router:ether1', 'router:ether2')));
  store.update((d) => cfg.connectCable(d, 'router:ether1', 'pc1:eth0'));
  assert.throws(() => store.update((d) => cfg.connectCable(d, 'router:ether1', 'pc2:eth0')), /terpakai/);
  assert.throws(() => store.update((d) => cfg.disconnectCable(d, 'fiber')));
});
