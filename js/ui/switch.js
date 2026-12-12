// Tab "Switch VLAN": konfigurasi port switch managed 8-port (access / trunk).

import { el, toast } from './dom.js';
import { setSwitchPort, portLabel, RosError } from '../core/config.js';
import { peerOf, portUp } from '../core/netsim.js';

const PORTS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'];

export function mountSwitch(container, store) {
  const tableHost = el('div', { class: 'card', style: 'padding:0;overflow:auto' });
  const notice = el('div', { class: 'notice' });
  const rows = {};

  container.append(
    el(
      'div',
      { class: 'pad' },
      el(
        'div',
        { class: 'card' },
        el('h3', {}, 'TePe-Link TL-SG108M · switch managed 8-port'),
        el(
          'p',
          { class: 'sub', style: 'margin:0' },
          'Access = port untuk satu perangkat (laptop) di satu VLAN; frame keluar tanpa tag, PVID menentukan VLAN-nya. Trunk = port ke router/switch lain; membawa banyak VLAN sekaligus dengan tag 802.1Q (kolom Tagged), dan frame tanpa tag masuk ke VLAN PVID.'
        )
      ),
      el('div', { style: 'margin-top:12px' }, tableHost),
      notice
    )
  );

  function build() {
    const st = store.get();
    const t = el('table', { class: 'grid' });
    t.append(el('thead', {}, el('tr', {}, ['Port', 'Terhubung ke', 'Mode', 'PVID', 'Tagged VLAN', ''].map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    for (const p of PORTS) {
      const cfg = st.sw.ports[p];
      const mode = el('select', { 'aria-label': `Mode ${p}` }, el('option', { value: 'access' }, 'access'), el('option', { value: 'trunk' }, 'trunk'));
      mode.value = cfg.mode;
      const pvid = el('input', { type: 'text', value: String(cfg.pvid), style: 'width:60px', 'aria-label': `PVID ${p}` });
      const tagged = el('input', { type: 'text', value: cfg.tagged.join(','), placeholder: 'mis. 10,20', style: 'width:110px', 'aria-label': `Tagged ${p}` });
      const syncTagged = () => (tagged.disabled = mode.value === 'access');
      mode.addEventListener('change', syncTagged);
      syncTagged();
      const link = el('span', { class: 'mono' });
      const save = el('button', {
        class: 'btn small',
        onclick: () => {
          try {
            store.update((d) => setSwitchPort(d, p, { mode: mode.value, pvid: pvid.value, tagged: tagged.value }), {
              cli: `# [Switch] ${p}: ${mode.value === 'trunk' ? `trunk tagged=${tagged.value || '-'} pvid=${pvid.value}` : `access pvid=${pvid.value}`}`,
              source: 'switch',
            });
            notice.className = 'notice ok';
            notice.textContent = `Port ${p} disimpan.`;
          } catch (e) {
            if (!(e instanceof RosError)) throw e;
            notice.className = 'notice err';
            notice.textContent = e.message;
          }
        },
      }, 'Simpan');
      rows[p] = { link, mode, pvid, tagged, syncTagged };
      tb.append(el('tr', {}, el('td', {}, el('b', {}, p)), el('td', {}, link), el('td', {}, mode), el('td', {}, pvid), el('td', {}, tagged), el('td', {}, save)));
    }
    t.append(tb);
    tableHost.replaceChildren(t);
  }

  function renderLinks(st) {
    for (const p of PORTS) {
      const peer = peerOf(st, `sw:${p}`);
      rows[p].link.textContent = peer ? `${portLabel(peer)}${portUp(st, `sw:${p}`) ? '' : ' (down)'}` : '—';
    }
  }

  function loadValues(st) {
    for (const p of PORTS) {
      const c = st.sw.ports[p];
      rows[p].mode.value = c.mode;
      rows[p].pvid.value = String(c.pvid);
      rows[p].tagged.value = c.tagged.join(',');
      rows[p].syncTagged();
    }
  }

  build();
  renderLinks(store.get());
  store.subscribe((st, meta) => {
    renderLinks(st);
    if (meta.reset || meta.switchForm) loadValues(st);
  });
  return { toast };
}
