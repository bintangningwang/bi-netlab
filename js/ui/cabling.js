// Bilah "Pasang kabel" di bawah meja 3D: pilih port lewat dropdown atau klik port di 3D.

import { el, toast, armButton } from './dom.js';
import { DEVICES, CABLE_COLORS, connectCable, disconnectCable, disconnectAll, cableAt, portLabel, RosError } from '../core/config.js';

const COLOR_NAMES = Object.keys(CABLE_COLORS);

function allPorts() {
  const out = [];
  for (const [dev, d] of Object.entries(DEVICES)) {
    if (dev === 'internet') continue;
    for (const p of d.ports) if (p !== 'PON') out.push(`${dev}:${p}`);
  }
  return out;
}

export function mountCabling(root, store, { setHint, onPendingChange }) {
  let color = CABLE_COLORS.biru;
  let pending = null;

  const selA = el('select', { 'aria-label': 'Port asal' });
  const selB = el('select', { 'aria-label': 'Port tujuan' });
  const swatches = el(
    'div',
    { class: 'swatches', role: 'radiogroup', 'aria-label': 'Warna kabel' },
    COLOR_NAMES.map((n) =>
      el('button', {
        class: `swatch ${CABLE_COLORS[n] === color ? 'active' : ''}`,
        style: `background:${CABLE_COLORS[n]}`,
        title: n,
        'aria-label': `Kabel ${n}`,
        onclick: (e) => {
          color = CABLE_COLORS[n];
          for (const s of swatches.children) s.classList.toggle('active', s === e.currentTarget);
        },
      })
    )
  );
  const addBtn = el('button', { class: 'btn primary small' }, 'Pasang kabel');
  const clearBtn = el('button', { class: 'btn small danger' }, 'Cabut semua');
  const chips = el('div', { class: 'cable-list' });

  root.append(
    el('div', { class: 'patch-row' }, el('label', {}, 'Kabel UTP'), selA, el('span', { class: 'muted' }, '⇄'), selB, swatches, addBtn, clearBtn),
    el('div', { class: 'patch-row' }, el('label', {}, 'Terpasang'), chips)
  );

  function connect(a, b) {
    try {
      store.update((d) => connectCable(d, a, b, color));
      toast(`Kabel terpasang: ${portLabel(a)} ⇄ ${portLabel(b)}`, 'ok');
      return true;
    } catch (e) {
      if (!(e instanceof RosError)) throw e;
      toast(e.message, 'err');
      return false;
    }
  }

  addBtn.addEventListener('click', () => connect(selA.value, selB.value));
  armButton(clearBtn, 'Yakin? Klik lagi', () => {
    store.update((d) => disconnectAll(d));
    toast('Semua kabel UTP dicabut.');
  });

  function fillSelect(sel, keep) {
    const st = store.get();
    const prev = keep ?? sel.value;
    sel.replaceChildren(
      ...allPorts().map((p) => {
        const used = !!cableAt(st, p);
        return el('option', { value: p, disabled: used }, `${portLabel(p)}${used ? ' (terpakai)' : ''}`);
      })
    );
    const firstFree = [...sel.options].find((o) => !o.disabled);
    if (prev && [...sel.options].some((o) => o.value === prev && !o.disabled)) sel.value = prev;
    else if (firstFree) sel.value = firstFree.value;
  }

  function render() {
    const st = store.get();
    fillSelect(selA);
    fillSelect(selB);
    if (selA.value === selB.value) {
      const other = [...selB.options].find((o) => !o.disabled && o.value !== selA.value);
      if (other) selB.value = other.value;
    }
    chips.replaceChildren(
      ...st.cables
        .filter((c) => !c.fixed)
        .map((c) =>
          el(
            'span',
            { class: 'cable-chip' },
            el('i', { style: `background:${c.color}` }),
            `${portLabel(c.a)} ⇄ ${portLabel(c.b)}`,
            el(
              'button',
              {
                title: 'Cabut kabel',
                'aria-label': `Cabut kabel ${portLabel(c.a)} ke ${portLabel(c.b)}`,
                onclick: () => store.update((d) => disconnectCable(d, c.id)),
              },
              '×'
            )
          )
        )
    );
    if (!chips.children.length) chips.append(el('span', { class: 'muted' }, 'Belum ada kabel. Klik port di meja 3D atau pilih dari daftar di atas.'));
  }

  function setPending(p) {
    pending = p;
    onPendingChange?.(p);
    if (p) setHint(`Port ${portLabel(p)} dipilih — klik port tujuan (Esc untuk batal)`, true);
    else setHint('Klik sebuah port, lalu klik port lain untuk memasang kabel.');
  }

  /** Dipanggil saat port di 3D diklik. */
  function portClicked(p) {
    const st = store.get();
    if (pending === p) return setPending(null);
    const c = cableAt(st, p);
    if (c) {
      if (c.fixed) toast('Ini kabel fiber dari ISP — sudah terpasang oleh teknisi.');
      else toast(`${portLabel(p)} sudah terpakai (${portLabel(c.a)} ⇄ ${portLabel(c.b)}). Cabut lewat tombol × di daftar.`);
      return;
    }
    if (!pending) {
      setPending(p);
      selA.value = p;
      return;
    }
    const a = pending;
    setPending(null);
    connect(a, p);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pending) setPending(null);
  });

  store.subscribe(render);
  render();

  // Tinggi bilah dipakai untuk menaruh petunjuk di atasnya.
  new ResizeObserver(() => root.parentElement.style.setProperty('--patch-h', `${root.offsetHeight}px`)).observe(root);

  return { portClicked, get pending() {
    return pending;
  } };
}
