// Panel modul praktikum: pilih modul, tujuan, topologi, checklist penilaian, dan laporan cetak.

import { el, toast } from './dom.js';
import { MODULES, getModule, gradeModule, diagnosePc } from '../core/grader.js';
import { connectCable, cableAt, disconnectCable, CABLE_COLORS, setPcConfig, RosError } from '../core/config.js';
import { hotspotLogin } from '../core/netsim.js';
import { exportConfig } from '../core/routeros.js';

export function mountModule(container, store, { cli, cliR2, onOpenTab }) {
  const open = new Set();
  let showSolution = false;
  let renderedId = null;

  // Elemen yang dipakai ulang lintas render
  const picker = el('div', { class: 'module-picker' });
  const head = el('div', { class: 'card module-head' });
  const scoreText = el('div', { class: 'module-meta' });
  const bar = el('div', { class: 'scorebar' }, el('div', { style: 'width:0%' }));
  const list = el('ul', { class: 'steps' });
  const diag = el('div', { class: 'notice' });
  const solution = el('div', { class: 'solution' });
  const nameIn = el('input', { type: 'text', placeholder: 'Nama lengkap' });
  const nimIn = el('input', { type: 'text', placeholder: 'NIM / NIS' });
  const classIn = el('input', { type: 'text', placeholder: 'Kelas' });
  const prereqBtn = el('button', { class: 'btn', onclick: () => applyPrereq() }, 'Terapkan prasyarat');

  const mod = () => getModule(store.get().moduleId);

  function selectModule(id) {
    if (id === store.get().moduleId) return;
    open.clear();
    showSolution = false;
    store.update((d) => {
      d.moduleId = id;
    });
  }

  function autoWire() {
    const m = mod();
    try {
      store.update((d) => {
        for (const [a, b, color] of m.cables) {
          for (const p of [a, b]) {
            const c = cableAt(d, p);
            if (c && !c.fixed) disconnectCable(d, c.id);
          }
          connectCable(d, a, b, CABLE_COLORS[color]);
        }
      });
      toast(`Kabel ${m.code} terpasang.`, 'ok');
    } catch (e) {
      toast(e.message, 'err');
    }
  }

  function runQuiet(cmds) {
    for (const c of cmds) cli.exec(c); // perintah yang sudah ada akan ditolak router — aman diabaikan
  }

  function applyPrereq() {
    const m = mod();
    if (m.resetFirst) cli.exec('/system reset-configuration');
    autoWire();
    runQuiet(m.prerequisites || []);
    if (m.prereqPc) {
      store.update(
        (d) => {
          for (const p of ['pc1', 'pc2']) setPcConfig(d, p, m.prereqPc);
        },
        { pcForm: true }
      );
    }
    toast(m.resetFirst ? `Skenario ${m.code} dimuat. Laporan: "PC1 tidak bisa internet". Selamat mencari!` : `Prasyarat ${m.code} diterapkan (kabel + konfigurasi modul sebelumnya).`, 'ok');
  }

  function applySolution() {
    const m = mod();
    if (!m.resetFirst) runQuiet(m.prerequisites || []);
    runQuiet(m.solution.filter((c) => !c.startsWith('#')));
    if (m.solutionR2 && cliR2) for (const c of m.solutionR2) cliR2.exec(c);
    const { pc, ...cfg } = m.pc;
    const pcs = m.pcList || (m.id === 'm01' ? [pc] : ['pc1', 'pc2']);
    store.update(
      (d) => {
        for (const p of pcs) setPcConfig(d, p, cfg);
        m.applyExtra?.(d);
      },
      { pcForm: true, lhgForm: true, switchForm: true, cli: `# ${m.pcNote}`, source: 'modul' }
    );
    if (m.login) {
      try {
        store.update((d) => hotspotLogin(d, m.login.pc, m.login.user, m.login.password), { cli: `# [hotspot] ${m.login.user} login dari ${m.login.pc.toUpperCase()}`, source: 'hotspot' });
      } catch (e) {
        if (!(e instanceof RosError)) throw e;
        toast(`Login hotspot gagal: ${e.message}`, 'err');
        return;
      }
    }
    toast('Solusi contoh diterapkan. Coba pahami setiap perintahnya!', 'ok');
  }

  function printReport() {
    const st = store.get();
    const m = mod();
    const g = gradeModule(st);
    const r = document.getElementById('printReport');
    r.replaceChildren(
      el('h2', {}, `Laporan Praktikum — ${m.code}: ${m.title}`),
      el(
        'table',
        {},
        el(
          'tbody',
          {},
          el('tr', {}, el('th', {}, 'Nama'), el('td', {}, nameIn.value || '-')),
          el('tr', {}, el('th', {}, 'NIM / NIS'), el('td', {}, nimIn.value || '-')),
          el('tr', {}, el('th', {}, 'Kelas'), el('td', {}, classIn.value || '-')),
          el('tr', {}, el('th', {}, 'Tanggal'), el('td', {}, new Date().toLocaleString('id-ID'))),
          el('tr', {}, el('th', {}, 'Nilai'), el('td', {}, `${g.score} / ${g.max}`))
        )
      ),
      el('h3', {}, 'Rincian penilaian'),
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, el('th', {}, 'Langkah'), el('th', {}, 'Status'), el('th', {}, 'Poin'))),
        el('tbody', {}, g.results.map((x) => el('tr', {}, el('td', {}, x.title), el('td', {}, x.pass ? 'Selesai' : 'Belum'), el('td', {}, `${x.earned}/${x.points}`))))
      ),
      el('h3', {}, 'Konfigurasi router (/export)'),
      el('pre', {}, exportConfig(st))
    );
    window.print();
  }

  const actions = el(
    'div',
    { class: 'actions' },
    el('button', { class: 'btn', onclick: autoWire }, 'Pasang kabel otomatis'),
    prereqBtn,
    el('button', { class: 'btn', onclick: () => onOpenTab('terminal') }, 'Buka Terminal'),
    el('button', { class: 'btn', onclick: () => onOpenTab('pc1') }, 'Buka Laptop PC1'),
    el(
      'button',
      {
        class: 'btn ghost',
        onclick: () => {
          showSolution = !showSolution;
          render();
        },
      },
      'Lihat contoh solusi'
    )
  );

  container.append(
    el(
      'div',
      { class: 'pad' },
      picker,
      head,
      el('div', { class: 'card' }, el('h3', {}, 'Penilaian otomatis'), scoreText, bar, list, diag, actions, solution),
      el(
        'div',
        { class: 'card' },
        el('h3', {}, 'Laporan praktikum'),
        el('p', { class: 'sub' }, 'Isi identitas lalu cetak atau simpan sebagai PDF (pilih "Save as PDF" di dialog cetak).'),
        el(
          'div',
          { class: 'form-grid' },
          el('label', { class: 'field' }, el('span', {}, 'Nama'), nameIn),
          el('label', { class: 'field' }, el('span', {}, 'NIM / NIS'), nimIn),
          el('label', { class: 'field' }, el('span', {}, 'Kelas'), classIn),
          el('button', { class: 'btn primary', onclick: printReport }, 'Cetak laporan')
        )
      )
    )
  );

  function renderHead(m) {
    head.replaceChildren(
      el('div', { class: 'module-meta' }, `${m.code} · Tingkat ${m.level} · ±${m.minutes} menit`),
      el('h2', {}, m.title),
      el('p', { style: 'margin:6px 0' }, m.summary),
      el('div', { class: 'topo' }, m.topology.join('\n')),
      m.note ? el('p', { class: 'sub', style: 'margin:0' }, m.note) : null
    );
    prereqBtn.style.display = m.prerequisites ? '' : 'none';
    prereqBtn.textContent = m.prereqLabel || 'Terapkan prasyarat';
  }

  function render() {
    const st = store.get();
    const m = mod();
    if (renderedId !== m.id) {
      renderHead(m);
      renderedId = m.id;
    }
    picker.replaceChildren(
      ...MODULES.map((x) => {
        const g = gradeModule(st, x.id);
        return el(
          'button',
          { class: `module-card ${x.id === m.id ? 'active' : ''}`, onclick: () => selectModule(x.id) },
          el('b', {}, x.code),
          el('span', {}, x.title),
          el('small', {}, `${g.score}/${g.max} poin`)
        );
      })
    );

    const g = gradeModule(st);
    scoreText.textContent = `Nilai: ${g.score} / ${g.max} · ${g.results.filter((r) => r.pass).length} dari ${g.results.length} langkah selesai`;
    bar.firstChild.style.width = `${(g.score / g.max) * 100}%`;
    list.replaceChildren(
      ...g.results.map((r, i) =>
        el(
          'li',
          { class: `${r.pass ? 'pass' : ''} ${open.has(r.id) ? 'open' : ''}` },
          el('span', { class: 'ic' }, r.pass ? '✓' : String(i + 1)),
          el(
            'div',
            {},
            el('div', { class: 't' }, r.title),
            r.pass
              ? null
              : el(
                  'button',
                  {
                    class: 'more',
                    onclick: () => {
                      open.has(r.id) ? open.delete(r.id) : open.add(r.id);
                      render();
                    },
                  },
                  open.has(r.id) ? 'Sembunyikan petunjuk' : 'Petunjuk'
                ),
            el('div', { class: 'h' }, r.hint)
          ),
          el('span', { class: 'pts' }, `${r.earned}/${r.points}`)
        )
      )
    );
    const testStep = g.results.find((r) => r.id === 'test');
    const problem = testStep && !testStep.pass && g.results.filter((r) => r.pass).length >= 2 ? diagnosePc(st) : null;
    diag.className = problem ? 'notice info' : 'notice';
    diag.textContent = problem ? `Diagnosa uji akhir: ${problem}` : '';

    solution.replaceChildren();
    if (showSolution) {
      const lines = [];
      if (m.prerequisites && !m.resetFirst) lines.push('# Prasyarat (modul sebelumnya)', ...m.prerequisites, '', `# ${m.code}`);
      lines.push(...m.solution);
      if (m.solutionR2) lines.push('', '# Terminal R2', ...m.solutionR2);
      lines.push('', `# ${m.pcNote}`);
      solution.append(
        el('p', { class: 'sub', style: 'margin:10px 0 0' }, 'Contoh perintah. Lebih baik dicoba sendiri dulu — nilainya sama saja, tapi pemahamannya beda.'),
        el('pre', {}, lines.join('\n')),
        el('div', { class: 'actions' }, el('button', { class: 'btn small', onclick: applySolution }, 'Terapkan solusi contoh'))
      );
    }
    return g;
  }

  store.subscribe(render);
  render();
  return { render };
}
