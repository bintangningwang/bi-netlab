// Akses manajemen router dari laptop: WinBocks (MAC/IP) dan WebFiq (browser HTTP).
// Keduanya hanya bisa tersambung bila laptop benar-benar terhubung ke router.

import { el, toast } from './dom.js';
import { mountRouterGui } from './gui.js';
import { segmentOf, routerView, reach, resolveName, pcHotspot, hotspotLogin, pcView, pcBandwidth, SERVICES } from '../core/netsim.js';
import { ROUTER_INTERFACES, splitPort, hotspotLogout, RosError, checkLogin, checkService } from '../core/config.js';
import { isIp } from '../core/ip.js';
import { ROS_VERSION } from '../core/routeros.js';

const PCS = [
  ['pc1', 'Laptop PC1'],
  ['pc2', 'Laptop PC2'],
];

function routerIps(st) {
  return routerView(st).addresses.filter((a) => !a.disabled).map((a) => a.address.split('/')[0]);
}

/** Router yang terlihat dari laptop (MNDP neighbor) — hanya interface di segmen yang sama. */
export function neighborsFrom(st, pc) {
  const view = routerView(st);
  const seg = segmentOf(st, `${pc}:eth0`);
  const out = [];
  for (const p of seg) {
    const [dev, name] = splitPort(p);
    if (dev !== 'router') continue;
    // Interface fisik atau VLAN (MAC VLAN = MAC port induknya)
    const vlan = (st.router.vlans || []).find((v) => v.name === name);
    const iface = ROUTER_INTERFACES.find((i) => i.name === (vlan ? vlan.interface : name));
    if (!iface) continue;
    const addr = view.addresses.find((a) => a.interface === name && !a.disabled);
    out.push({ mac: iface.mac, ip: addr ? addr.address.split('/')[0] : '0.0.0.0', iface: name });
  }
  return out;
}

function pcPicker(onChange, value) {
  const sel = el('select', { 'aria-label': 'Jalankan dari laptop' }, PCS.map(([v, l]) => el('option', { value: v, selected: v === value }, l)));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

// ---------------------------------------------------------------------------
// WinBocks
// ---------------------------------------------------------------------------
export function mountWinbox(container, store) {
  let pc = 'pc1';
  let session = null;
  let lastSig = '';

  function renderLoader(msg = '') {
    session?.destroy();
    session = null;
    const st = store.get();
    const target = el('input', { type: 'text', value: '', placeholder: 'MAC atau IP router' });
    const login = el('input', { type: 'text', value: 'admin' });
    const pass = el('input', { type: 'password', placeholder: '(kosong secara default)' });
    const notice = el('div', { class: `notice ${msg ? 'err' : ''}` }, msg);
    const neigh = neighborsFrom(st, pc);
    lastSig = JSON.stringify(neigh) + st.router.identity;
    if (neigh[0]) target.value = neigh[0].mac;

    const rows = neigh.map((n) => {
      const tr = el(
        'tr',
        { style: 'cursor:pointer', title: 'Klik untuk memilih, klik ganda untuk langsung connect' },
        el('td', {}, n.mac),
        el('td', {}, n.ip),
        el('td', {}, st.router.identity),
        el('td', {}, ROS_VERSION),
        el('td', {}, 'hAPi mini'),
        el('td', {}, n.iface)
      );
      tr.addEventListener('click', () => (target.value = n.mac));
      tr.addEventListener('dblclick', () => {
        target.value = n.mac;
        connect();
      });
      return tr;
    });

    function connect() {
      const t = target.value.trim();
      const s = store.get();
      const ns = neighborsFrom(s, pc);
      const byMac = ns.find((n) => n.mac.toLowerCase() === t.toLowerCase());
      if (!byMac) {
        if (!routerIps(s).includes(t)) {
          const r = reach(s, pc, t, SERVICES.winbox);
          return renderLoader(r.ok ? `ERROR: could not connect to ${t}:8291 — bukan router MikroTek` : `ERROR: could not connect to ${t}:8291 — timed out. ${r.reason || ''}`);
        }
        const r = reach(s, pc, t, SERVICES.winbox);
        if (!r.ok) return renderLoader(`ERROR: could not connect to ${t}:8291 — ${r.reason}`);
      }
      const res = checkLogin(s, { user: login.value.trim(), password: pass.value, srcIp: byMac ? null : pcView(s, pc).ip, service: byMac ? null : 'winbox' });
      if (!res.ok) return renderLoader(`ERROR: ${byMac ? '' : `could not connect to ${t}:8291 — `}${res.error}`);
      renderSession(t, login.value.trim(), res.readOnly);
    }

    const body = el(
      'div',
      { class: 'loader' },
      el(
        'div',
        { class: 'card' },
        el('h3', {}, 'WinBocks Loader'),
        el('p', { class: 'sub' }, 'Login lewat MAC address bisa dipakai walau router belum punya IP (Layer 2). Login lewat IP butuh koneksi IP yang benar.'),
        el(
          'div',
          { class: 'form-grid' },
          el('span', {}, 'Jalankan di'),
          pcPicker((v) => {
            pc = v;
            renderLoader();
          }, pc),
          el('span', {}, 'Connect To'),
          target,
          el('span', {}, 'Login'),
          login,
          el('span', {}, 'Password'),
          pass,
          el('span', {}),
          el('div', {}, el('button', { class: 'btn primary', onclick: connect }, 'Connect'))
        ),
        notice
      ),
      el(
        'div',
        { class: 'card' },
        el('h3', {}, `Neighbors (${neigh.length})`),
        neigh.length
          ? el(
              'div',
              { style: 'overflow:auto' },
              el(
                'table',
                { class: 'grid' },
                el('thead', {}, el('tr', {}, ['MAC Address', 'IP Address', 'Identity', 'Version', 'Board', 'Interface'].map((h) => el('th', {}, h)))),
                el('tbody', {}, rows)
              )
            )
          : el('p', { class: 'sub' }, `Tidak ada router terdeteksi dari ${pc.toUpperCase()}. Pasang kabel dari laptop ke salah satu port hAPi mini (langsung atau lewat AP).`)
      )
    );
    container.replaceChildren(body);
  }

  function renderSession(target, user = 'admin', readOnly = false) {
    container.replaceChildren();
    const bar = el(
      'div',
      { class: 'gui-bar winbox-bar' },
      el('b', {}, 'WinBocks'),
      el('span', { class: 'tag' }, `${user}@${target} (${store.get().router.identity})${readOnly ? ' · read-only' : ''}`),
      el('span', { class: 'tag' }, `RouterOZ ${ROS_VERSION} · hAPi mini`),
      el('span', { class: 'sp' }),
      el('button', { onclick: () => renderLoader() }, 'Disconnect')
    );
    const host = el('div', { style: 'flex:1;display:flex;min-height:0' });
    container.append(bar, host);
    session = mountRouterGui(host, store, { variant: 'winbox', readOnly, user });
  }

  // Bila sesi aktif dan koneksi putus (kabel dicabut / router reboot), kembali ke loader.
  let booted = store.get().bootedAt;
  store.subscribe((st) => {
    if (st.bootedAt !== booted) {
      booted = st.bootedAt;
      if (session) return renderLoader('Router reboot (reset/restore) — sambungan WinBocks terputus. Silakan connect ulang.');
    }
    if (!session) {
      // perbarui daftar neighbor di loader hanya bila berubah (agar isian tidak hilang)
      const sig = JSON.stringify(neighborsFrom(st, pc)) + st.router.identity;
      if (sig !== lastSig) renderLoader();
      return;
    }
    if (!neighborsFrom(st, pc).length) renderLoader('Koneksi terputus: laptop tidak lagi terhubung ke router.');
  });

  renderLoader();
}

// ---------------------------------------------------------------------------
// WebFiq (browser di laptop)
// ---------------------------------------------------------------------------
export function mountWebfig(container, store) {
  let pc = 'pc1';
  let session = null;
  let page = ''; // jenis halaman yang sedang tampil + kondisi saat dirender
  const url = el('input', { type: 'text', value: 'http://192.168.10.1', 'aria-label': 'Alamat' });
  const go = el('button', { class: 'btn small primary' }, 'Buka');
  const bar = el(
    'div',
    { class: 'urlbar' },
    el('span', { class: 'from' }, 'Browser di'),
    pcPicker((v) => {
      pc = v;
      open();
    }, pc),
    url,
    go
  );
  const quick = el(
    'div',
    { class: 'urlbar', style: 'padding-top:0;border-top:0' },
    el('span', { class: 'from' }, 'Pintasan:'),
    ['http://192.168.10.1', 'http://google.com', 'http://login.lab'].map((u) =>
      el(
        'button',
        {
          class: 'btn small',
          onclick: () => {
            url.value = u;
            go.click();
          },
        },
        u.replace('http://', '')
      )
    )
  );
  const view = el('div', { style: 'flex:1;display:flex;flex-direction:column;min-height:0;overflow:auto' });
  container.append(bar, quick, view);

  function hostOf() {
    return url.value.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  }

  function errorPage(title, code, reason) {
    session?.destroy();
    session = null;
    page = `error|${code}|${reason}`;
    view.replaceChildren(
      el(
        'div',
        { class: 'browser-error' },
        el('h2', {}, title),
        el('p', {}, reason),
        el('p', {}, el('code', {}, code)),
        code.startsWith('200') ? null : el('p', { class: 'muted' }, 'Tips: WebFiq butuh IP router yang bisa dijangkau dari laptop. Belum ada IP? Pakai WinBocks lewat MAC atau Terminal.')
      )
    );
  }

  function hsSig(st) {
    const h = pcHotspot(st, pc);
    return `${h.captive}|${h.loggedIn}|${h.user || ''}|${h.rateLimit || ''}`;
  }

  function open() {
    let host = hostOf();
    const st = store.get();
    const v = pcView(st, pc);
    const hs = pcHotspot(st, pc);
    // Hotspot: sebelum login, semua halaman diarahkan ke halaman login.
    if (hs.captive && v.ip && v.up) {
      if (!hs.loggedIn) return hotspotLoginPage(hs);
      if (host === hs.server.dnsName || url.value.includes('/status') || url.value.includes('/login')) return hotspotStatusPage(hs);
    }
    if (!isIp(host)) {
      const d = resolveName(st, pc, host);
      if (!d.ok) return errorPage('Situs ini tidak dapat dijangkau', 'DNS_PROBE_FINISHED_NO_INTERNET', `Nama ${host} tidak bisa di-resolve: ${d.reason}`);
      host = d.ip;
    }
    const r = reach(st, pc, host, SERVICES.http);
    if (!r.ok) {
      return errorPage('Situs ini tidak dapat dijangkau', r.code === 'nolink' ? 'ERR_INTERNET_DISCONNECTED' : 'ERR_CONNECTION_TIMED_OUT', r.reason);
    }
    if (!routerIps(st).includes(host)) {
      if (r.internet) return errorPage('Halaman berhasil dimuat', `200 OK · ${hostOf()} (${host})`, `Internet tersambung dari ${pc.toUpperCase()}. Simulator tidak menampilkan isi situs luar, hanya WebFiq router dan halaman hotspot.`);
      return errorPage('Bukan WebFiq', 'ERR_CONNECTION_REFUSED', `${host} menjawab ping, tetapi bukan router MikroTek.`);
    }
    const svc = checkService(st, 'www', pcView(st, pc).ip);
    if (!svc.ok) return errorPage('Situs ini tidak dapat dijangkau', 'ERR_CONNECTION_REFUSED', `${host} menolak koneksi: ${svc.error}. Cek /ip service www.`);
    if (!session) loginPage(host);
  }

  function hotspotLoginPage(hs) {
    session?.destroy();
    session = null;
    page = `hs-login|${hsSig(store.get())}`;
    const user = el('input', { type: 'text', placeholder: 'username' });
    const pass = el('input', { type: 'password', placeholder: 'password' });
    const notice = el('div', { class: 'notice' });
    const submit = () => {
      try {
        store.update((d) => hotspotLogin(d, pc, user.value.trim(), pass.value), { cli: `# [hotspot] ${user.value.trim()} login dari ${pc.toUpperCase()}`, source: 'hotspot' });
        toast(`Login hotspot berhasil sebagai ${user.value.trim()}.`, 'ok');
        url.value = `http://${hs.server.dnsName || hs.server.address}/status`;
        open();
      } catch (e) {
        if (!(e instanceof RosError)) throw e;
        notice.className = 'notice err';
        notice.textContent = e.message;
      }
    };
    pass.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    view.replaceChildren(
      el(
        'div',
        { class: 'hs-page' },
        el(
          'div',
          { class: 'hs-card' },
          el('div', { class: 'hs-logo' }, 'Wi-Fi Lab'),
          el('p', { class: 'sub' }, `Silakan login untuk menggunakan Internet · ${hs.loginUrl}`),
          el('label', { class: 'field' }, el('span', {}, 'Username'), user),
          el('label', { class: 'field' }, el('span', {}, 'Password'), pass),
          el('button', { class: 'btn primary', onclick: submit }, 'OK'),
          notice,
          el('p', { class: 'muted', style: 'font-size:12px;margin:10px 0 0' }, `Hotspot ${hs.server.name} · halaman login MikroTek`)
        )
      )
    );
    user.focus({ preventScroll: true });
  }

  function hotspotStatusPage(hs) {
    session?.destroy();
    session = null;
    page = `hs-status|${hsSig(store.get())}`;
    const v = pcView(store.get(), pc);
    const fmt = (bps) => (bps >= 1e6 ? `${(bps / 1e6).toFixed(2)} Mbps` : `${Math.round(bps / 1e3)} kbps`);
    const speed = el('div', { class: 'notice' });
    const test = () => {
      const b = pcBandwidth(store.get(), pc);
      speed.className = 'notice info';
      speed.textContent = b.ok
        ? `Uji kecepatan: download ±${fmt(Math.round(b.down * 0.96))}, upload ±${fmt(Math.round(b.up * 0.95))} · dibatasi oleh ${b.by.join(' → ')}`
        : `Uji kecepatan gagal: ${b.reason}`;
    };
    view.replaceChildren(
      el(
        'div',
        { class: 'hs-page' },
        el(
          'div',
          { class: 'hs-card' },
          el('div', { class: 'hs-logo' }, 'Wi-Fi Lab'),
          el('p', {}, `Selamat datang, `, el('b', {}, hs.user), '!'),
          el(
            'table',
            { class: 'grid' },
            el(
              'tbody',
              {},
              el('tr', {}, el('td', {}, 'IP address'), el('td', {}, v.ip)),
              el('tr', {}, el('td', {}, 'Profile'), el('td', {}, hs.profile)),
              el('tr', {}, el('td', {}, 'Rate limit (up/down)'), el('td', {}, hs.rateLimit || 'tanpa batas')),
              el('tr', {}, el('td', {}, 'Login sejak'), el('td', {}, new Date(hs.since).toLocaleTimeString('id-ID')))
            )
          ),
          el(
            'div',
            { class: 'actions' },
            el('button', { class: 'btn', onclick: test }, 'Uji kecepatan'),
            el(
              'button',
              {
                class: 'btn danger',
                onclick: () => {
                  store.update((d) => hotspotLogout(d, pc), { cli: `# [hotspot] ${hs.user} logout dari ${pc.toUpperCase()}`, source: 'hotspot' });
                  open();
                },
              },
              'Logout'
            )
          ),
          speed
        )
      )
    );
  }

  function loginPage(host) {
    page = 'webfig-login';
    const user = el('input', { type: 'text', value: 'admin' });
    const pass = el('input', { type: 'password', placeholder: '(kosong)' });
    const notice = el('div', { class: 'notice' });
    const submit = () => {
      const res = checkLogin(store.get(), { user: user.value.trim(), password: pass.value, srcIp: pcView(store.get(), pc).ip, service: 'www' });
      if (!res.ok) {
        notice.className = 'notice err';
        notice.textContent = `Login gagal: ${res.error}.`;
        return;
      }
      showGui(host, user.value.trim(), res.readOnly);
    };
    pass.addEventListener('keydown', (e) => e.key === 'Enter' && submit());
    view.replaceChildren(
      el(
        'div',
        { class: 'card login-box' },
        el('h3', {}, `RouterOZ v6 · ${store.get().router.identity}`),
        el('p', { class: 'sub' }, `WebFiq di http://${host}/`),
        el('div', { class: 'form-grid', style: 'grid-template-columns:1fr' }, el('label', { class: 'field' }, el('span', {}, 'Login'), user), el('label', { class: 'field' }, el('span', {}, 'Password'), pass), el('button', { class: 'btn primary', onclick: submit }, 'Login')),
        notice
      )
    );
  }

  function showGui(host, user = 'admin', readOnly = false) {
    view.replaceChildren();
    page = 'webfig';
    const gbar = el(
      'div',
      { class: 'gui-bar' },
      el('b', {}, 'WebFiq'),
      el('span', { class: 'tag' }, `${user}@${store.get().router.identity}${readOnly ? ' · read-only' : ''}`),
      el('span', { class: 'tag' }, `http://${host}/`),
      el('span', { class: 'sp' }),
      el(
        'button',
        {
          onclick: () => {
            session?.destroy();
            session = null;
            loginPage(host);
          },
        },
        'Logout'
      )
    );
    const holder = el('div', { style: 'flex:1;display:flex;min-height:0' });
    view.append(gbar, holder);
    session = mountRouterGui(holder, store, { variant: 'webfig', readOnly, user });
  }

  go.addEventListener('click', () => {
    session?.destroy();
    session = null;
    open();
  });
  url.addEventListener('keydown', (e) => e.key === 'Enter' && go.click());

  let bootedW = store.get().bootedAt;
  store.subscribe((st) => {
    if (st.bootedAt !== bootedW) {
      bootedW = st.bootedAt;
      if (session) {
        session.destroy();
        session = null;
        return errorPage('Sambungan terputus', 'ERR_CONNECTION_RESET', 'Router sedang reboot (reset/restore konfigurasi). Buka ulang halaman setelah router menyala.');
      }
    }
    const sig = hsSig(st);
    if (page.startsWith('hs-')) {
      // Halaman hotspot: render ulang hanya bila status login berubah.
      if (!page.endsWith(sig)) open();
      return;
    }
    const hs = pcHotspot(st, pc);
    if (hs.captive && !hs.loggedIn && pcView(st, pc).ip) return open();
    // Bila router tidak lagi terjangkau (mis. IP dihapus), tampilkan error.
    if (session && (!reach(st, pc, hostOf(), SERVICES.http).ok || !checkService(st, 'www', pcView(st, pc).ip).ok)) open();
    else if (!session && page.startsWith('error')) {
      const before = page;
      open();
      if (page === before) return;
    }
  });

  open();
}
