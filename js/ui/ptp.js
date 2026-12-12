// Tab "LHG Lima PtP": konfigurasi wireless, bridge, dan penyelarasan antena dua LHG Lima.

import { el } from './dom.js';
import { ptpStatus, PTP } from '../core/ptp.js';
import { setLhgWireless, setLhgBridge, setLhgAzimuth, LHG_MODES, LHG_FREQS, LHG_WIDTHS, LHG_PROTOCOLS, RosError } from '../core/config.js';

const NAMES = { lhgA: 'LHG-A', lhgB: 'LHG-B' };
const SITES = { lhgA: 'Gedung A (sisi router)', lhgB: 'Gedung B (sisi PC3)' };

export function mountPtp(container, store) {
  const statusCard = el('div', { class: 'card ptp-status' });
  const cols = el('div', { class: 'ptp-cols' });
  const sides = {};

  container.append(
    el(
      'div',
      { class: 'pad' },
      statusCard,
      el(
        'p',
        { class: 'sub', style: 'margin:10px 2px' },
        `Jarak antar-gedung ${PTP.distanceKm} km. LHG Lima: antena ${PTP.gainDbi} dBi, beamwidth ±${PTP.beamwidthDeg}°, port Ethernet 100 Mbps, daya lewat PoE injector di kabel ether1. Konfigurasi lewat WinBocks (MAC) dari laptop teknisi — di simulator disederhanakan menjadi panel ini.`
      ),
      cols
    )
  );

  for (const id of ['lhgA', 'lhgB']) {
    sides[id] = buildSide(id);
    cols.append(sides[id].root);
  }

  function log(id, cli) {
    return { cli: cli, source: NAMES[id] };
  }

  function buildSide(id) {
    const head = el('div', { class: 'ptp-head' });
    const notice = el('div', { class: 'notice' });
    const enabled = el('input', { type: 'checkbox' });
    const mode = el('select', {}, LHG_MODES.map((m) => el('option', { value: m }, m)));
    const ssid = el('input', { type: 'text' });
    const freq = el('select', {}, LHG_FREQS.map((f) => el('option', { value: String(f) }, `${f} MHz`)));
    const width = el('select', {}, LHG_WIDTHS.map((w) => el('option', { value: w }, w)));
    const proto = el('select', {}, LHG_PROTOCOLS.map((p) => el('option', { value: p }, p)));
    const sec = el('select', {}, el('option', { value: 'none' }, 'none (tanpa enkripsi)'), el('option', { value: 'wpa2-psk' }, 'WPA2-PSK'));
    const key = el('input', { type: 'text', placeholder: 'minimal 8 karakter' });
    const brEther = el('input', { type: 'checkbox' });
    const brWlan = el('input', { type: 'checkbox' });
    const slider = el('input', { type: 'range', min: '0', max: '359', step: '1', 'aria-label': `Azimuth ${NAMES[id]}` });
    const azText = el('b', { class: 'mono' });
    const offText = el('span', { class: 'muted' });

    const field = (label, c) => el('label', { class: 'field' }, el('span', {}, label), c);
    const say = (ok, msg) => {
      notice.className = `notice ${ok ? 'ok' : 'err'}`;
      notice.textContent = msg;
    };

    function saveWireless() {
      const args = {
        disabled: !enabled.checked,
        mode: mode.value,
        ssid: ssid.value,
        frequency: Number(freq.value),
        channelWidth: width.value,
        protocol: proto.value,
        security: sec.value,
        key: key.value,
      };
      const cmds = [];
      if (args.security === 'wpa2-psk') {
        cmds.push(`/interface wireless security-profiles add name=ptp mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key=${args.key}`);
      }
      cmds.push(
        `/interface wireless set wlan1 mode=${args.mode} ssid=${args.ssid} frequency=${args.frequency} channel-width=${args.channelWidth} wireless-protocol=${args.protocol} security-profile=${args.security === 'none' ? 'default' : 'ptp'} disabled=${args.disabled ? 'yes' : 'no'}`
      );
      try {
        store.update((d) => setLhgWireless(d, id, args), log(id, cmds.join(' ; ')));
        say(true, `Wireless ${NAMES[id]} disimpan.`);
      } catch (e) {
        if (!(e instanceof RosError)) throw e;
        say(false, e.message);
      }
    }

    function saveBridge() {
      const ports = [brEther.checked && 'ether1', brWlan.checked && 'wlan1'].filter(Boolean);
      const cmds = ['/interface bridge add name=bridge1', ...ports.map((p) => `/interface bridge port add bridge=bridge1 interface=${p}`)];
      store.update((d) => setLhgBridge(d, id, ports), log(id, cmds.join(' ; ')));
      say(true, `Bridge ${NAMES[id]}: ${ports.join(' + ') || '(kosong)'}`);
    }

    function nudge(delta) {
      const az = (Number(slider.value) + delta + 360) % 360;
      store.update((d) => setLhgAzimuth(d, id, az), { source: 'align' });
    }

    slider.addEventListener('input', () => store.update((d) => setLhgAzimuth(d, id, slider.value), { source: 'align' }));

    const root = el(
      'div',
      { class: 'card ptp-side' },
      head,
      el('h3', { style: 'margin-top:10px' }, 'Wireless wlan1'),
      el('label', { class: 'check', style: 'margin-bottom:8px' }, enabled, 'Enable wlan1'),
      el(
        'div',
        { class: 'form-grid' },
        field('Mode', mode),
        field('SSID', ssid),
        field('Frequency', freq),
        field('Channel Width', width),
        field('Wireless Protocol', proto),
        field('Security', sec),
        field('WPA2 Pre-Shared Key', key)
      ),
      el('div', { class: 'actions' }, el('button', { class: 'btn primary small', onclick: saveWireless }, 'Simpan wireless')),
      el('h3', { style: 'margin-top:14px' }, 'Bridge (L2 transparan)'),
      el('div', { class: 'radio-row' }, el('label', { class: 'check' }, brEther, 'ether1 → bridge1'), el('label', { class: 'check' }, brWlan, 'wlan1 → bridge1')),
      el('div', { class: 'actions', style: 'margin-top:0' }, el('button', { class: 'btn small', onclick: saveBridge }, 'Simpan bridge')),
      el('h3', { style: 'margin-top:14px' }, 'Penyelarasan antena (azimuth)'),
      slider,
      el(
        'div',
        { class: 'ptp-align' },
        el('span', {}, 'Arah: ', azText),
        offText,
        el('span', { class: 'sp' }),
        ...[-5, -1, 1, 5].map((dlt) => el('button', { class: 'btn small', onclick: () => nudge(dlt) }, dlt > 0 ? `+${dlt}°` : `${dlt}°`))
      ),
      notice
    );

    function loadForm(st) {
      const l = st.lhg[id];
      enabled.checked = !l.wlan.disabled;
      mode.value = l.wlan.mode;
      ssid.value = l.wlan.ssid;
      freq.value = String(l.wlan.frequency);
      width.value = l.wlan.channelWidth;
      proto.value = l.wlan.protocol;
      sec.value = l.wlan.security;
      key.value = l.wlan.key;
      brEther.checked = l.bridge.ports.includes('ether1');
      brWlan.checked = l.bridge.ports.includes('wlan1');
    }

    function renderLive(st, p) {
      const l = st.lhg[id];
      const role = p.apSide === id ? 'AP (bridge)' : p.apSide ? 'Station' : '—';
      head.replaceChildren(
        el('div', {}, el('b', {}, `${NAMES[id]} · ${l.identity}`), el('div', { class: 'module-meta' }, SITES[id])),
        el('span', { class: `badge ${p.powered[id] ? 'ok' : 'err'}` }, p.powered[id] ? 'PoE: ON' : 'PoE: tidak ada daya'),
        el('span', { class: 'badge' }, `peran: ${role}`)
      );
      if (document.activeElement !== slider) slider.value = String(l.azimuth);
      azText.textContent = `${l.azimuth}°`;
      const off = id === 'lhgA' ? p.offA : p.offB;
      offText.textContent = off <= 3 ? ' · tepat sasaran' : ` · meleset ${off}°`;
    }

    return { root, loadForm, renderLive };
  }

  function bar(signal) {
    const pct = Math.max(0, Math.min(100, ((signal + 95) / 55) * 100));
    return el('div', { class: 'ptp-bar' }, el('div', { style: `width:${pct}%;background:${signal >= PTP.goodSignal ? 'var(--ok)' : signal >= PTP.minSignal ? 'var(--warn)' : 'var(--err)'}` }));
  }

  function render(st) {
    const p = ptpStatus(st);
    const metric = (k, v) => el('div', { class: 'ptp-metric' }, el('span', {}, k), el('b', {}, v));
    statusCard.replaceChildren(
      el(
        'div',
        { class: 'ptp-title' },
        el('span', { class: `badge ${p.bridged ? 'ok' : p.connected ? '' : 'err'}` }, p.bridged ? 'TERHUBUNG + BRIDGE L2' : p.connected ? 'TERHUBUNG (belum bridge)' : 'TIDAK TERHUBUNG'),
        el('b', {}, '5 GHz PtP · LHG-A ⇄ LHG-B')
      ),
      bar(p.signal),
      el(
        'div',
        { class: 'ptp-metrics' },
        metric('Sinyal RX', `${p.signal} dBm`),
        metric('Kualitas', p.quality),
        metric('CCQ', p.connected ? `${p.ccq}%` : '—'),
        metric('Data rate', p.connected ? `${p.rate} Mbps` : '—'),
        metric('TCP (Eth 100M)', p.connected ? `${p.throughput} Mbps` : '—'),
        metric('FSPL', `${p.fspl} dB @ ${p.freq} MHz`)
      ),
      p.reasons.length ? el('ul', { class: 'ptp-reasons' }, p.reasons.map((r) => el('li', {}, r))) : el('p', { class: 'sub', style: 'margin:8px 0 0' }, 'Link sehat. Laptop di Gedung B kini satu segmen L2 dengan ether3 router.')
    );
    for (const id of ['lhgA', 'lhgB']) sides[id].renderLive(st, p);
  }

  const st0 = store.get();
  for (const id of ['lhgA', 'lhgB']) sides[id].loadForm(st0);
  render(st0);
  store.subscribe((st, meta) => {
    render(st);
    if (meta.reset || meta.lhgForm) for (const id of ['lhgA', 'lhgB']) sides[id].loadForm(st);
  });
}
