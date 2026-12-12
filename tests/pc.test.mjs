import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/core/store.js';
import { createCli } from '../js/core/routeros.js';
import * as cfg from '../js/core/config.js';
import { MODULES } from '../js/core/grader.js';
import { winCmd } from '../js/ui/pc.js';

const text = (r) => [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');

function solved() {
  const store = createStore({ persist: false });
  const cli = createCli(store);
  store.update((d) => {
    for (const [a, b] of MODULES[0].cables) cfg.connectCable(d, a, b);
    const { pc, ...c } = MODULES[0].pc;
    cfg.setPcConfig(d, pc, { mode: 'static', ...c });
  });
  for (const c of MODULES[0].solution) cli.exec(c);
  return store;
}

test('ipconfig tanpa kabel = media disconnected', () => {
  const store = createStore({ persist: false });
  assert.match(text(winCmd(store, 'pc1', 'ipconfig')), /Media disconnected/);
});

test('ping, nslookup, tracert dari PC1 setelah solusi', () => {
  const store = solved();
  assert.match(text(winCmd(store, 'pc1', 'ping 8.8.8.8')), /Received = 4, Lost = 0/);
  assert.match(text(winCmd(store, 'pc1', 'ping google.com -n 2')), /Pinging google\.com \[142\.251\.10\.100\][\s\S]*Received = 2/);
  assert.match(text(winCmd(store, 'pc1', 'nslookup mikrotik.com')), /Address:  159\.148\.147\.196/);
  assert.match(text(winCmd(store, 'pc1', 'tracert 8.8.8.8')), /192\.168\.10\.1[\s\S]*192\.168\.100\.1[\s\S]*Trace complete/);
});

test('perintah tidak dikenal', () => {
  const store = createStore({ persist: false });
  assert.match(text(winCmd(store, 'pc1', 'foo')), /not recognized/);
});
