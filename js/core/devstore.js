// "Proxy" store agar CLI/GUI yang sama bisa mengonfigurasi router lain (mis. R2).
// Di dalamnya st.router menunjuk ke router tujuan; R1 asli tetap tersedia di st.__r1.

export function deviceStore(store, dev) {
  return {
    get() {
      const s = store.get();
      return { ...s, router: s[dev], __dev: dev, __r1: s.router };
    },
    update(fn, meta = {}) {
      return store.update(
        (d) => {
          const r1 = d.router;
          d.router = d[dev];
          d.__dev = dev;
          d.__r1 = r1;
          try {
            return fn(d);
          } finally {
            d[dev] = d.router;
            d.router = r1;
            delete d.__dev;
            delete d.__r1;
          }
        },
        { ...meta, device: dev, source: meta.source === 'cli' ? dev.toUpperCase() : meta.source }
      );
    },
    subscribe: (cb) => store.subscribe(cb),
    reset: () => store.reset(),
  };
}
