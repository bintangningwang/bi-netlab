// Penyimpanan state + event sederhana. Disimpan ke localStorage (bila tersedia).

import { createInitialState, normalizeState } from './config.js';

const KEY = 'netlab3d.state.v1';

export function createStore({ persist = true } = {}) {
  let state = load() ?? createInitialState();
  const subs = new Set();

  function load() {
    if (!persist) return null;
    try {
      const raw = globalThis.localStorage?.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      return s && s.version === 1 ? normalizeState(s) : null;
    } catch {
      return null;
    }
  }

  function save() {
    if (!persist) return;
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify(state));
    } catch {
      /* penyimpanan tidak tersedia — abaikan */
    }
  }

  // Satu panel yang error tidak boleh menghentikan panel lain.
  function notify(meta) {
    for (const s of subs) {
      try {
        s(state, meta);
      } catch (e) {
        console.error('[netlab] subscriber error:', e);
      }
    }
  }

  return {
    get: () => state,
    /**
     * Jalankan `fn(draft)` pada salinan state. Bila fn melempar error, state tidak berubah.
     * `meta.cli` = perintah CLI yang setara (ditampilkan sebagai "CLI Sync").
     */
    update(fn, meta = {}) {
      const draft = structuredClone(state);
      const out = fn(draft);
      if (meta.cli) {
        draft.cliLog = [...(draft.cliLog || []), meta.cli].slice(-30);
      }
      state = draft;
      save();
      notify(meta);
      return out;
    },
    replace(next, meta = {}) {
      state = next;
      save();
      notify(meta);
    },
    reset() {
      state = createInitialState();
      save();
      notify({ reset: true });
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}
