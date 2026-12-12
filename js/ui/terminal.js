// Komponen terminal sederhana (tanpa xterm.js): baris output + input dengan prompt.
// Prompt dan input berada di satu baris yang ikut membungkus, sehingga tidak pernah terpotong.

import { el } from './dom.js';

export function createTerminal(root, { prompt, exec, complete, banner = [] }) {
  const out = el('div', { class: 'term', role: 'log', 'aria-live': 'polite' });
  const promptEl = el('span', { class: 'prompt' });
  const input = el('input', {
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    autocapitalize: 'off',
    'aria-label': 'Ketik perintah',
  });
  const inputRow = el('div', { class: 'term-input' }, promptEl, input);
  out.append(inputRow);
  root.append(out);

  const history = [];
  let hIndex = 0;
  let busy = false;

  function line(text, cls) {
    const d = el('div', { class: `l ${cls || ''}` });
    d.textContent = text;
    out.insertBefore(d, inputRow);
    return d;
  }

  function print(lines) {
    for (const l of lines) typeof l === 'string' ? line(l) : line(l.text, l.cls);
    scroll();
  }

  function scroll() {
    out.scrollTop = out.scrollHeight;
  }

  function refreshPrompt() {
    promptEl.textContent = prompt();
  }

  function clear() {
    for (const n of [...out.children]) if (n !== inputRow) n.remove();
  }

  async function run(cmd) {
    line(prompt() + cmd, 'cmd');
    if (cmd.trim()) {
      if (history[history.length - 1] !== cmd) history.push(cmd);
    }
    hIndex = history.length;
    let res;
    try {
      res = (await exec(cmd)) || { lines: [] };
    } catch (e) {
      res = { lines: [{ text: `error: ${e.message}`, cls: 'err' }] };
    }
    if (res.clear) clear();
    print(res.lines || []);
    if (res.stream?.length) {
      busy = true;
      inputRow.style.visibility = 'hidden';
      for (const l of res.stream) {
        await new Promise((r) => setTimeout(r, res.delay ?? 300));
        print([l]);
      }
      inputRow.style.visibility = '';
      busy = false;
    }
    refreshPrompt();
    scroll();
  }

  input.addEventListener('keydown', (e) => {
    if (busy) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Enter') {
      const v = input.value;
      input.value = '';
      run(v);
    } else if (e.key === 'ArrowUp') {
      if (hIndex > 0) input.value = history[--hIndex];
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      if (hIndex < history.length - 1) input.value = history[++hIndex];
      else {
        hIndex = history.length;
        input.value = '';
      }
      e.preventDefault();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (!complete) return;
      const r = complete(input.value);
      if (r.options?.length > 1) {
        line(prompt() + input.value, 'cmd');
        line(r.options.join('   '), 'menu');
      }
      input.value = r.line;
      scroll();
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      clear();
    } else if (e.key === 'c' && e.ctrlKey && !window.getSelection()?.toString()) {
      line(prompt() + input.value, 'cmd');
      input.value = '';
    }
  });

  out.addEventListener('click', () => {
    if (!window.getSelection()?.toString()) input.focus({ preventScroll: true });
  });

  print(banner);
  refreshPrompt();

  return {
    print,
    run,
    clear,
    refreshPrompt,
    focus: () => input.focus({ preventScroll: true }),
    element: out,
  };
}
