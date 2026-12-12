import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { reach, segmentOf, pcBandwidth } from '../js/core/netsim.js';
import { ptpStatus, PTP, angleOff } from '../js/core/ptp.js';
import { gradeModule, getModule } from '../js/core/grader.js';

const m06 = getModule('m06');

function lab() {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  store.update((d) => {
    d.moduleId = 'm06';
    for (const [a, b] of m06.cables) cfg.connectCable(d, a, b);
  });
  for (const c of m06.prerequisites) cli.exec(c);
  return { store, cli };
}

test('Modul 06: solusi lengkap = 100', () => {
  const { store, cli } = lab();
  assert.equal(ptpStatus(store.get()).connected, false);
  cli.exec('/ip address add address=192.168.20.1/24 interface=ether3 comment=GedungB');
  const { pc, ...c } = m06.pc;
  store.update((d) => {
    cfg.setPcConfig(d, pc, c);
    m06.applyExtra(d);
  });
  const p = ptpStatus(store.get());
  assert.equal(p.bridged, true);
  assert.ok(p.signal >= PTP.goodSignal);
  assert.ok(segmentOf(store.get(), 'pc3:eth0').has('router:ether3'));
  const g = gradeModule(store.get());
  assert.deepEqual(g.results.filter((r) => !r.pass).map((r) => r.id), []);
  assert.equal(g.score, 100);
});

function aligned(store, patch = {}) {
  store.update((d) => {
    m06.applyExtra(d);
    for (const [id, args] of Object.entries(patch)) cfg.setLhgWireless(d, id, args);
  });
}

test('alasan link gagal: mode, SSID, key, daya', () => {
  const { store } = lab();
  aligned(store, { lhgB: { mode: 'bridge' } });
  assert.match(ptpStatus(store.get()).reasons.join(), /mode tidak berpasangan/);
  aligned(store, { lhgB: { ssid: 'LAIN' } });
  assert.match(ptpStatus(store.get()).reasons.join(), /SSID berbeda/);
  aligned(store, { lhgB: { key: 'salahsalah' } });
  assert.match(ptpStatus(store.get()).reasons.join(), /pre-shared key/);
  aligned(store);
  const id = store.get().cables.find((c) => c.a === 'lhgB:ether1' || c.b === 'lhgB:ether1').id;
  store.update((d) => cfg.disconnectCable(d, id));
  assert.match(ptpStatus(store.get()).reasons.join(), /LHG-B mati/);
});

test('mode station tersambung tapi tidak bisa bridge L2', () => {
  const { store } = lab();
  aligned(store, { lhgB: { mode: 'station' } });
  const p = ptpStatus(store.get());
  assert.equal(p.connected, true);
  assert.equal(p.bridged, false);
  assert.match(p.reasons.join(), /station-bridge/);
  assert.equal(segmentOf(store.get(), 'pc3:eth0').has('router:ether3'), false);
});

test('penyelarasan antena memengaruhi sinyal & throughput', () => {
  const { store, cli } = lab();
  cli.exec('/ip address add address=192.168.20.1/24 interface=ether3');
  store.update((d) => {
    m06.applyExtra(d);
    cfg.setPcConfig(d, 'pc3', { mode: 'static', ip: '192.168.20.10', mask: '255.255.255.0', gateway: '192.168.20.1', dns: '192.168.20.1' });
  });
  const good = ptpStatus(store.get()).signal;
  store.update((d) => cfg.setLhgAzimuth(d, 'lhgA', PTP.bearing.lhgA + 5));
  const worse = ptpStatus(store.get());
  assert.ok(worse.signal < good - 5);
  store.update((d) => cfg.setLhgAzimuth(d, 'lhgA', PTP.bearing.lhgA + 11));
  const weak = ptpStatus(store.get());
  assert.ok(weak.connected && weak.throughput < 50);
  const b = pcBandwidth(store.get(), 'pc3');
  assert.ok(b.down <= weak.throughput * 1e6 && /PtP/.test(b.by.join()));
  store.update((d) => cfg.setLhgAzimuth(d, 'lhgA', PTP.bearing.lhgA + 30));
  assert.equal(ptpStatus(store.get()).connected, false);
  assert.equal(reach(store.get(), 'pc3', '8.8.8.8').ok, false);
  assert.equal(angleOff(355, 5), 10);
});

test('validasi wireless & normalisasi state lama', () => {
  const st = cfg.createInitialState();
  assert.throws(() => cfg.setLhgWireless(st, 'lhgA', { security: 'wpa2-psk', key: '123' }), /minimal 8/);
  assert.throws(() => cfg.setLhgWireless(st, 'lhgA', { frequency: 2412 }), /frequency/);
  delete st.lhg;
  delete st.pcs.pc3;
  const n = cfg.normalizeState(st);
  assert.ok(n.lhg.lhgA && n.pcs.pc3);
});
