// Antarmuka grafis router (dipakai WebFiq dan WinBocks).
// Setiap aksi diterjemahkan ke perintah CLI yang setara lalu dijalankan lewat emulator,
// sehingga perilakunya identik dengan Terminal dan perintahnya muncul di "CLI Sync".

import { el, download, toast } from './dom.js';
import { createCli, exportConfig } from '../core/routeros.js';
import { routerView, dhcpServerView, hotspotView, hotspotActive, queueFor, addressListMembers } from '../core/netsim.js';
import { ROUTER_INTERFACES, routerInterfaceNames, saveFile, USER_GROUPS } from '../core/config.js';

const PAGES = [
  { group: null, id: 'interfaces', label: 'Interfaces', path: '/interface' },
  { group: null, id: 'vlan', label: 'VLAN', path: '/interface vlan' },
  { group: 'IP', id: 'addresses', label: 'Addresses', path: '/ip address' },
  { group: 'IP', id: 'dhcp', label: 'DHCP Client', path: '/ip dhcp-client' },
  { group: 'IP', id: 'dhcpserver', label: 'DHCP Server', path: '/ip dhcp-server' },
  { group: 'IP', id: 'pool', label: 'Pool', path: '/ip pool' },
  { group: 'IP', id: 'hotspot', label: 'Hotspot', path: '/ip hotspot' },
  { group: 'IP', id: 'dns', label: 'DNS', path: '/ip dns' },
  { group: 'IP', id: 'routes', label: 'Routes', path: '/ip route' },
  { group: 'IP', id: 'filter', label: 'Firewall › Filter', path: '/ip firewall filter' },
  { group: 'IP', id: 'nat', label: 'Firewall › NAT', path: '/ip firewall nat' },
  { group: 'IP', id: 'addrlist', label: 'Firewall › Address List', path: '/ip firewall address-list' },
  { group: 'Queues', id: 'queues', label: 'Simple Queues', path: '/queue simple' },
  { group: 'System', id: 'identity', label: 'Identity', path: '/system identity' },
  { group: 'System', id: 'resources', label: 'Resources', path: '/system resource' },
  { group: 'System', id: 'users', label: 'Users', path: '/user' },
  { group: 'System', id: 'services', label: 'IP Services', path: '/ip service' },
  { group: 'System', id: 'files', label: 'Files & Backup', path: '/file' },
  { group: 'Tools', id: 'ping', label: 'Ping', path: '/ping' },
];

const q = (v) => (/[\s;"]/.test(v) ? `"${v}"` : v);

export function mountRouterGui(container, store, { variant = 'webfig', readOnly = false, user = 'admin' } = {}) {
  const cli = createCli(store, { source: variant, readOnly, user });
  const nav = el('nav', { class: 'gui-nav' });
  const main = el('div', { class: 'gui-main' });
  const root = el('div', { class: `gui ${variant}` }, nav, main);
  container.append(root);

  let page = 'interfaces';
  let refreshTable = () => {};
  let lastGroup;
  for (const p of PAGES) {
    if (p.group !== lastGroup && p.group) nav.append(el('div', { class: 'group' }, p.group));
    lastGroup = p.group;
    nav.append(el('button', { 'data-page': p.id, onclick: () => go(p.id) }, p.label));
  }

  /** Jalankan perintah; kembalikan pesan error (atau null). */
  function run(cmd, noticeEl) {
    const r = cli.exec(cmd);
    const err = r.lines.find((l) => l.cls === 'err');
    if (noticeEl) {
      noticeEl.className = `notice ${err ? 'err' : 'ok'}`;
      noticeEl.textContent = err ? err.text : `OK — ${cmd}`;
    }
    return err ? err.text : null;
  }

  function go(id) {
    page = id;
    for (const b of nav.querySelectorAll('button')) b.classList.toggle('active', b.dataset.page === id);
    const p = PAGES.find((x) => x.id === id);
    main.replaceChildren(el('h2', {}, p.label), el('div', { class: 'path' }, p.path));
    refreshTable = () => {};
    BUILDERS[id]();
    refreshTable();
  }

  const ifaceSelect = (name, includeEmpty = false) =>
    el(
      'select',
      { name },
      includeEmpty ? el('option', { value: '' }, '(semua)') : null,
      routerInterfaceNames(store.get()).map((n) => el('option', { value: n }, n))
    );

  const field = (label, control) => el('label', { class: 'field' }, el('span', {}, label), control);

  function rowActions(item, menu) {
    if (item.dynamic) return el('span', { class: 'badge' }, 'dinamis');
    const notice = main.querySelector('.notice');
    const id = item.id;
    return el(
      'div',
      { class: 'row-actions' },
      el('button', { onclick: () => run(`${menu} ${item.disabled ? 'enable' : 'disable'} numbers=${id}`, notice) }, item.disabled ? 'Enable' : 'Disable'),
      el('button', { class: 'del', onclick: () => run(`${menu} remove numbers=${id}`, notice) }, 'Hapus')
    );
  }

  function table(headers, rows, empty = 'Belum ada data.') {
    const t = el('table', { class: 'grid' });
    t.append(el('thead', {}, el('tr', {}, headers.map((h) => el('th', {}, h)))));
    const tb = el('tbody');
    if (!rows.length) tb.append(el('tr', {}, el('td', { colspan: headers.length, class: 'empty' }, empty)));
    for (const r of rows) tb.append(r);
    t.append(tb);
    return t;
  }

  function addForm(fields, onSubmit, btnLabel = 'Tambah') {
    const notice = el('div', { class: 'notice' });
    const form = el(
      'form',
      { class: 'card' },
      el('div', { class: 'form-grid' }, ...fields, el('button', { class: 'btn primary', type: 'submit' }, btnLabel)),
      notice
    );
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      for (const cb of form.querySelectorAll('input[type=checkbox]')) data[cb.name] = cb.checked;
      const err = onSubmit(data, notice);
      if (!err) for (const i of form.querySelectorAll('input[type=text]')) if (!i.dataset.keep) i.value = '';
    });
    return form;
  }

  const tableHost = () => {
    const h = el('div', { class: 'card', style: 'margin-top:12px;padding:0;overflow:auto' });
    main.append(h);
    return h;
  };

  const BUILDERS = {
    interfaces() {
      const host = tableHost();
      main.prepend(el('div', { class: 'notice' }));
      refreshTable = () => {
        const s = store.get();
        const v = routerView(s);
        const rows = ROUTER_INTERFACES.map((i) => {
          const c = s.router.interfaces[i.name];
          const status = c.disabled ? el('span', { class: 'badge' }, 'disabled') : v.running[i.name] ? el('span', { class: 'badge ok' }, 'running') : el('span', { class: 'badge err' }, 'no-link');
          const comment = el('input', { type: 'text', value: c.comment, style: 'width:110px', 'aria-label': `Komentar ${i.name}` });
          comment.addEventListener('change', () => run(`/interface set ${i.name} comment=${q(comment.value)}`, main.querySelector('.notice')));
          return el(
            'tr',
            { class: c.disabled ? 'disabled' : '' },
            el('td', {}, i.name),
            el('td', {}, i.type),
            el('td', {}, i.mac),
            el('td', {}, status),
            el('td', {}, comment),
            el('td', {}, el('div', { class: 'row-actions' }, el('button', { onclick: () => run(`/interface ${c.disabled ? 'enable' : 'disable'} ${i.name}`, main.querySelector('.notice')) }, c.disabled ? 'Enable' : 'Disable')))
          );
        });
        host.replaceChildren(table(['Nama', 'Tipe', 'MAC', 'Status', 'Komentar', ''], rows));
      };
    },

    vlan() {
      main.append(
        el('p', { class: 'sub' }, 'Interface VLAN menempel pada port fisik (biasanya port trunk ke switch). Setelah dibuat, interface vlanXX bisa diberi IP, DHCP server, dan rule firewall seperti interface biasa.'),
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'vlan10' })),
            field('VLAN ID', el('input', { type: 'text', name: 'vid', placeholder: '10' })),
            field('Interface', el('select', { name: 'iface' }, ['ether1', 'ether2', 'ether3'].map((n) => el('option', { value: n, selected: n === 'ether2' }, n)))),
          ],
          (d, n) => run(`/interface vlan add ${d.name ? `name=${q(d.name)} ` : ''}vlan-id=${d.vid} interface=${d.iface}`, n),
          'Tambah VLAN'
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const v = routerView(store.get());
        const rows = (store.get().router.vlans || []).map((x) =>
          el(
            'tr',
            { class: x.disabled ? 'disabled' : '' },
            el('td', {}, x.name),
            el('td', {}, String(x.vlanId)),
            el('td', {}, x.interface),
            el('td', {}, el('span', { class: `badge ${v.running[x.name] ? 'ok' : 'err'}` }, v.running[x.name] ? 'running' : 'no-link')),
            el('td', {}, rowActions(x, '/interface vlan'))
          )
        );
        host.replaceChildren(table(['Name', 'VLAN ID', 'Interface', 'Status', ''], rows, 'Belum ada interface VLAN.'));
      };
    },

    addresses() {
      main.append(
        addForm(
          [
            field('Address (IP/CIDR)', el('input', { type: 'text', name: 'address', placeholder: '192.168.10.1/24' })),
            field('Interface', ifaceSelect('interface')),
            field('Komentar', el('input', { type: 'text', name: 'comment', placeholder: 'LAN' })),
          ],
          (d, n) => run(`/ip address add address=${d.address} interface=${d.interface}${d.comment ? ` comment=${q(d.comment)}` : ''}`, n)
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const v = routerView(store.get());
        const rows = v.addresses.map((a) =>
          el(
            'tr',
            { class: `${a.disabled ? 'disabled' : ''} ${a.dynamic ? 'dynamic' : ''}` },
            el('td', {}, a.dynamic ? 'D' : a.disabled ? 'X' : ''),
            el('td', {}, a.address),
            el('td', {}, a.network),
            el('td', {}, a.interface),
            el('td', {}, a.comment || ''),
            el('td', {}, rowActions(a, '/ip address'))
          )
        );
        host.replaceChildren(table(['', 'Address', 'Network', 'Interface', 'Komentar', ''], rows, 'Belum ada alamat IPv4.'));
      };
    },

    dhcp() {
      main.append(
        addForm(
          [
            field('Interface', ifaceSelect('interface')),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'route', checked: true }), 'add-default-route'),
            el('label', { class: 'check' }, el('input', { type: 'checkbox', name: 'dns', checked: true }), 'use-peer-dns'),
          ],
          (d, n) => run(`/ip dhcp-client add interface=${d.interface} disabled=no add-default-route=${d.route ? 'yes' : 'no'} use-peer-dns=${d.dns ? 'yes' : 'no'}`, n)
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const v = routerView(store.get());
        const rows = v.dhcp.map((d) =>
          el(
            'tr',
            { class: d.disabled ? 'disabled' : '' },
            el('td', {}, d.interface),
            el('td', {}, d.disabled ? '' : el('span', { class: `badge ${d.status === 'bound' ? 'ok' : 'err'}` }, d.status)),
            el('td', {}, d.lease?.address || ''),
            el('td', {}, d.lease?.gateway || ''),
            el('td', {}, rowActions(d, '/ip dhcp-client'))
          )
        );
        host.replaceChildren(table(['Interface', 'Status', 'Address', 'Gateway', ''], rows, 'Belum ada DHCP client.'));
      };
    },

    pool() {
      main.append(
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'dhcp-lan' })),
            field('Addresses (range)', el('input', { type: 'text', name: 'ranges', placeholder: '192.168.10.100-192.168.10.200' })),
          ],
          (d, n) => run(`/ip pool add ${d.name ? `name=${q(d.name)} ` : ''}ranges=${d.ranges.replace(/\s/g, '')}`, n)
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const rows = store.get().router.pools.map((p) =>
          el('tr', {}, el('td', {}, p.name), el('td', {}, p.ranges), el('td', {}, el('div', { class: 'row-actions' }, el('button', { class: 'del', onclick: () => run(`/ip pool remove numbers=${p.id}`, main.querySelector('.notice')) }, 'Hapus'))))
        );
        host.replaceChildren(table(['Name', 'Addresses', ''], rows, 'Belum ada pool.'));
      };
    },

    dhcpserver() {
      const poolSel = el('select', { name: 'pool' });
      const fillPools = () => {
        const cur = poolSel.value;
        poolSel.replaceChildren(...['static-only', ...store.get().router.pools.map((p) => p.name)].map((n) => el('option', { value: n }, n)));
        if ([...poolSel.options].some((o) => o.value === cur)) poolSel.value = cur;
        else if (poolSel.options.length > 1) poolSel.selectedIndex = 1;
      };
      main.append(
        el('p', { class: 'sub' }, 'Urutan: buat Pool dulu (menu IP › Pool), lalu DHCP Server di interface LAN, lalu Network (gateway & DNS untuk klien).'),
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'dhcp1' })),
            field('Interface', ifaceSelect('interface')),
            field('Address Pool', poolSel),
            field('Lease Time', el('input', { type: 'text', name: 'lease', placeholder: '10m' })),
          ],
          (d, n) =>
            run(
              `/ip dhcp-server add ${d.name ? `name=${q(d.name)} ` : ''}interface=${d.interface} address-pool=${q(d.pool)}${d.lease ? ` lease-time=${d.lease}` : ''} disabled=no`,
              n
            ),
          'Tambah Server'
        )
      );
      const srvHost = tableHost();
      main.append(el('h2', { style: 'margin-top:18px' }, 'Networks'), el('div', { class: 'path' }, '/ip dhcp-server network'));
      main.append(
        addForm(
          [
            field('Address', el('input', { type: 'text', name: 'address', placeholder: '192.168.10.0/24' })),
            field('Gateway', el('input', { type: 'text', name: 'gateway', placeholder: '192.168.10.1' })),
            field('DNS Servers', el('input', { type: 'text', name: 'dns', placeholder: '192.168.10.1' })),
          ],
          (d, n) => run(`/ip dhcp-server network add address=${d.address}${d.gateway ? ` gateway=${d.gateway}` : ''}${d.dns ? ` dns-server=${d.dns.replace(/\s/g, '')}` : ''}`, n),
          'Tambah Network'
        )
      );
      const netHost = tableHost();
      main.append(el('h2', { style: 'margin-top:18px' }, 'Leases'), el('div', { class: 'path' }, '/ip dhcp-server lease'));
      const leaseHost = tableHost();
      refreshTable = () => {
        fillPools();
        const s = store.get();
        const srvs = dhcpServerView(s);
        srvHost.replaceChildren(
          table(
            ['Name', 'Interface', 'Pool', 'Lease', 'Status', ''],
            srvs.map((d) =>
              el(
                'tr',
                { class: d.disabled ? 'disabled' : '' },
                el('td', {}, d.name),
                el('td', {}, d.interface),
                el('td', {}, d.addressPool),
                el('td', {}, d.leaseTime),
                el('td', {}, d.disabled ? el('span', { class: 'badge' }, 'disabled') : d.status === 'invalid' ? el('span', { class: 'badge err', title: d.reason }, `invalid: ${d.reason}`) : el('span', { class: 'badge ok' }, 'aktif')),
                el('td', {}, rowActions(d, '/ip dhcp-server'))
              )
            ),
            'Belum ada DHCP server.'
          )
        );
        netHost.replaceChildren(
          table(
            ['Address', 'Gateway', 'DNS', ''],
            s.router.dhcpNetworks.map((nw) =>
              el('tr', {}, el('td', {}, nw.address), el('td', {}, nw.gateway || '—'), el('td', {}, nw.dnsServer || '—'), el('td', {}, el('div', { class: 'row-actions' }, el('button', { class: 'del', onclick: () => run(`/ip dhcp-server network remove numbers=${nw.id}`, main.querySelector('.notice')) }, 'Hapus'))))
            ),
            'Belum ada network.'
          )
        );
        leaseHost.replaceChildren(
          table(
            ['Address', 'MAC', 'Host', 'Server', 'Status'],
            srvs.flatMap((d) => d.leases).map((l) => el('tr', { class: 'dynamic' }, el('td', {}, l.address), el('td', {}, l.mac), el('td', {}, l.host), el('td', {}, l.server), el('td', {}, el('span', { class: 'badge ok' }, 'bound')))),
            'Belum ada lease. Atur laptop ke mode Otomatis (DHCP).'
          )
        );
      };
    },

    hotspot() {
      const sel = (name, items) => {
        const e = el('select', { name });
        e._fill = () => {
          const cur = e.value;
          e.replaceChildren(...items().map((n) => el('option', { value: n }, n)));
          if ([...e.options].some((o) => o.value === cur)) e.value = cur;
          else if (e.options.length > 1) e.selectedIndex = e.options.length - 1;
        };
        return e;
      };
      const r = () => store.get().router;
      const poolSel = sel('pool', () => ['none', ...r().pools.map((p) => p.name)]);
      const profSel = sel('profile', () => r().hotspotProfiles.map((p) => p.name));
      const uprofSel = sel('profile', () => r().hotspotUserProfiles.map((p) => p.name));
      const section = (title, path) => main.append(el('h2', { style: 'margin-top:18px' }, title), el('div', { class: 'path' }, path));
      const delBtn = (cmd) => el('button', { class: 'del', onclick: () => run(cmd, main.querySelector('.notice')) }, 'Hapus');

      main.append(el('p', { class: 'sub' }, 'Urutan: Server Profile (dns-name) → Server di interface LAN → User Profile (rate-limit) → User. Laptop di jaringan itu harus login dulu lewat browser sebelum bisa ke Internet.'));
      section('Server Profiles', '/ip hotspot profile');
      main.append(
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'hsprof-lab' })),
            field('DNS Name', el('input', { type: 'text', name: 'dns', placeholder: 'login.lab' })),
          ],
          (d, n) => run(`/ip hotspot profile add ${d.name ? `name=${q(d.name)} ` : ''}${d.dns ? `dns-name=${d.dns}` : ''}`.trim(), n),
          'Tambah Profile'
        )
      );
      const profHost = tableHost();
      section('Servers', '/ip hotspot');
      main.append(
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'hotspot1' })),
            field('Interface', ifaceSelect('interface')),
            field('Address Pool', poolSel),
            field('Profile', profSel),
          ],
          (d, n) => run(`/ip hotspot add ${d.name ? `name=${q(d.name)} ` : ''}interface=${d.interface} address-pool=${q(d.pool)} profile=${q(d.profile)} disabled=no`, n),
          'Tambah Server'
        )
      );
      const srvHost = tableHost();
      section('User Profiles', '/ip hotspot user profile');
      main.append(
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'siswa' })),
            field('Rate Limit (up/down)', el('input', { type: 'text', name: 'rate', placeholder: '1M/2M' })),
            field('Shared Users', el('input', { type: 'text', name: 'shared', placeholder: '1' })),
          ],
          (d, n) => run(`/ip hotspot user profile add ${d.name ? `name=${q(d.name)}` : ''}${d.rate ? ` rate-limit=${d.rate}` : ''}${d.shared ? ` shared-users=${d.shared}` : ''}`, n),
          'Tambah User Profile'
        )
      );
      const uprofHost = tableHost();
      section('Users', '/ip hotspot user');
      main.append(
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'siswa1' })),
            field('Password', el('input', { type: 'text', name: 'password', placeholder: 'rahasia' })),
            field('Profile', uprofSel),
          ],
          (d, n) => run(`/ip hotspot user add name=${q(d.name)} password=${q(d.password)} profile=${q(d.profile)}`, n),
          'Tambah User'
        )
      );
      const userHost = tableHost();
      section('Active', '/ip hotspot active');
      const activeHost = tableHost();

      refreshTable = () => {
        poolSel._fill();
        profSel._fill();
        uprofSel._fill();
        const s = store.get();
        profHost.replaceChildren(
          table(['Name', 'DNS Name', 'Login By', ''], s.router.hotspotProfiles.map((p) => el('tr', {}, el('td', {}, p.name + (p.default ? ' *' : '')), el('td', {}, p.dnsName || '—'), el('td', {}, p.loginBy), el('td', {}, p.default ? '' : el('div', { class: 'row-actions' }, delBtn(`/ip hotspot profile remove numbers=${p.id}`))))))
        );
        srvHost.replaceChildren(
          table(
            ['Name', 'Interface', 'Pool', 'Profile', 'Status', ''],
            hotspotView(s).map((h) =>
              el(
                'tr',
                { class: h.disabled ? 'disabled' : '' },
                el('td', {}, h.name),
                el('td', {}, h.interface),
                el('td', {}, h.addressPool),
                el('td', {}, h.profile),
                el('td', {}, h.disabled ? el('span', { class: 'badge' }, 'disabled') : h.status === 'invalid' ? el('span', { class: 'badge err' }, `invalid: ${h.reason}`) : el('span', { class: 'badge ok' }, 'aktif')),
                el('td', {}, rowActions(h, '/ip hotspot'))
              )
            ),
            'Belum ada server hotspot.'
          )
        );
        uprofHost.replaceChildren(
          table(['Name', 'Rate Limit', 'Shared Users', ''], s.router.hotspotUserProfiles.map((p) => el('tr', {}, el('td', {}, p.name + (p.default ? ' *' : '')), el('td', {}, p.rateLimit || 'tanpa batas'), el('td', {}, String(p.sharedUsers)), el('td', {}, p.default ? '' : el('div', { class: 'row-actions' }, delBtn(`/ip hotspot user profile remove numbers=${p.id}`))))))
        );
        userHost.replaceChildren(
          table(['Name', 'Password', 'Profile', ''], s.router.hotspotUsers.map((u) => el('tr', { class: u.disabled ? 'disabled' : '' }, el('td', {}, u.name), el('td', {}, '•'.repeat(Math.min(u.password.length, 8)) || '—'), el('td', {}, u.profile), el('td', {}, rowActions(u, '/ip hotspot user')))), 'Belum ada user.')
        );
        activeHost.replaceChildren(
          table(
            ['User', 'Address', 'MAC', 'Rate Limit', ''],
            hotspotActive(s).map((a, i) => el('tr', { class: 'dynamic' }, el('td', {}, a.user), el('td', {}, a.address), el('td', {}, a.mac), el('td', {}, a.rateLimit || '—'), el('td', {}, el('div', { class: 'row-actions' }, el('button', { class: 'del', onclick: () => run(`/ip hotspot active remove ${i}`, main.querySelector('.notice')) }, 'Logout'))))),
            'Belum ada user yang login.'
          )
        );
      };
    },

    dns() {
      const s = store.get();
      const servers = el('input', { type: 'text', name: 'servers', value: s.router.dns.servers.join(','), placeholder: '8.8.8.8,1.1.1.1', 'data-keep': '1' });
      const remote = el('input', { type: 'checkbox', name: 'remote', checked: s.router.dns.allowRemoteRequests });
      main.append(
        addForm(
          [field('Servers (pisahkan koma)', servers), el('label', { class: 'check' }, remote, 'Allow Remote Requests')],
          (d, n) => run(`/ip dns set servers=${d.servers.replace(/\s/g, '') || '""'} allow-remote-requests=${d.remote ? 'yes' : 'no'}`, n),
          'Terapkan'
        )
      );
      const info = el('div', { class: 'notice info' });
      main.append(info);
      refreshTable = () => {
        const v = routerView(store.get());
        info.textContent = `Dynamic servers (dari DHCP): ${v.dns.dynamicServers.join(', ') || '—'}  ·  Remote requests: ${v.dns.allowRemoteRequests ? 'yes' : 'no'}`;
      };
    },

    routes() {
      main.append(
        addForm(
          [
            field('Dst. Address', el('input', { type: 'text', name: 'dst', placeholder: '0.0.0.0/0' })),
            field('Gateway', el('input', { type: 'text', name: 'gw', placeholder: '192.168.100.1' })),
            field('Distance', el('input', { type: 'text', name: 'distance', placeholder: '1' })),
          ],
          (d, n) => run(`/ip route add dst-address=${d.dst || '0.0.0.0/0'} gateway=${d.gw}${d.distance ? ` distance=${d.distance}` : ''}`, n)
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const v = routerView(store.get());
        const rows = [...v.routes]
          .sort((a, b) => (a.dstAddress === '0.0.0.0/0' ? -1 : 0) - (b.dstAddress === '0.0.0.0/0' ? -1 : 0))
          .map((r) =>
            el(
              'tr',
              { class: `${r.disabled ? 'disabled' : ''} ${r.dynamic ? 'dynamic' : ''}` },
              el('td', {}, `${r.selected ? 'A' : ''}${r.dynamic ? 'D' : ''}${r.type === 'connect' ? 'C' : r.type === 'static' ? 'S' : ''}`),
              el('td', {}, r.dstAddress),
              el('td', {}, r.gateway + (r.type !== 'connect' && !r.active ? ' (unreachable)' : '')),
              el('td', {}, String(r.distance)),
              el('td', {}, r.type === 'connect' ? '' : rowActions(r, '/ip route'))
            )
          );
        host.replaceChildren(table(['', 'Dst. Address', 'Gateway', 'Distance', ''], rows));
      };
    },

    filter() {
      const opt = (name, values) => el('select', { name }, values.map((v) => el('option', { value: v }, v || '(semua)')));
      main.append(
        el('p', { class: 'sub' }, 'Rule dibaca dari atas ke bawah; rule pertama yang cocok yang dipakai. Paket yang tidak cocok dengan rule mana pun diterima. Pakai tombol ↑/↓ untuk mengubah urutan.'),
        addForm(
          [
            field('Chain', opt('chain', ['forward', 'input', 'output'])),
            field('Action', opt('action', ['drop', 'accept', 'reject'])),
            field('Connection State', opt('state', ['', 'established,related', 'new', 'invalid'])),
            field('Protocol', opt('protocol', ['', 'icmp', 'tcp', 'udp'])),
            field('Src. Address', el('input', { type: 'text', name: 'src', placeholder: '192.168.10.0/24' })),
            field('Dst. Address', el('input', { type: 'text', name: 'dst' })),
            field('Dst. Port', el('input', { type: 'text', name: 'port', placeholder: '80,443' })),
            field('In. Interface', ifaceSelect('in', true)),
            field('Out. Interface', ifaceSelect('out', true)),
            field('Src. Address List', el('input', { type: 'text', name: 'srclist' })),
            field('Dst. Address List', el('input', { type: 'text', name: 'dstlist', placeholder: 'situs-terlarang' })),
            field('Komentar', el('input', { type: 'text', name: 'comment' })),
          ],
          (d, n) => {
            const parts = [`chain=${d.chain}`, `action=${d.action}`];
            if (d.state) parts.push(`connection-state=${d.state}`);
            if (d.protocol) parts.push(`protocol=${d.protocol}`);
            if (d.src) parts.push(`src-address=${d.src}`);
            if (d.dst) parts.push(`dst-address=${d.dst}`);
            if (d.port) parts.push(`dst-port=${d.port}`);
            if (d.in) parts.push(`in-interface=${d.in}`);
            if (d.out) parts.push(`out-interface=${d.out}`);
            if (d.srclist) parts.push(`src-address-list=${q(d.srclist)}`);
            if (d.dstlist) parts.push(`dst-address-list=${q(d.dstlist)}`);
            if (d.comment) parts.push(`comment=${q(d.comment)}`);
            return run(`/ip firewall filter add ${parts.join(' ')}`, n);
          },
          'Tambah Rule'
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const list = store.get().router.filter;
        const notice = () => main.querySelector('.notice');
        const rows = list.map((r, i) => {
          const cond = [
            r.connectionState && `state=${r.connectionState}`,
            r.protocol && r.protocol,
            r.srcAddress && `src=${r.srcAddress}`,
            r.dstAddress && `dst=${r.dstAddress}`,
            r.dstPort && `port=${r.dstPort}`,
            r.inInterface && `in=${r.inInterface}`,
            r.outInterface && `out=${r.outInterface}`,
            r.srcAddressList && `src-list=${r.srcAddressList}`,
            r.dstAddressList && `dst-list=${r.dstAddressList}`,
          ].filter(Boolean);
          return el(
            'tr',
            { class: r.disabled ? 'disabled' : '' },
            el('td', {}, String(i)),
            el('td', {}, r.chain),
            el('td', {}, el('span', { class: `badge ${r.action === 'accept' ? 'ok' : 'err'}` }, r.action)),
            el('td', {}, cond.join(' · ') || 'semua paket'),
            el('td', {}, r.comment),
            el(
              'td',
              {},
              el(
                'div',
                { class: 'row-actions' },
                el('button', { title: 'Naik', disabled: i === 0, onclick: () => run(`/ip firewall filter move numbers=${r.id} destination=${i - 1}`, notice()) }, '↑'),
                el('button', { title: 'Turun', disabled: i === list.length - 1, onclick: () => run(i + 2 >= list.length ? `/ip firewall filter move numbers=${r.id}` : `/ip firewall filter move numbers=${r.id} destination=${i + 2}`, notice()) }, '↓'),
                rowActions(r, '/ip firewall filter')
              )
            )
          );
        });
        host.replaceChildren(table(['#', 'Chain', 'Action', 'Kondisi', 'Komentar', ''], rows, 'Belum ada rule — semua paket diterima.'));
      };
    },

    addrlist() {
      main.append(
        addForm(
          [
            field('List', el('input', { type: 'text', name: 'list', placeholder: 'situs-terlarang', 'data-keep': '1' })),
            field('Address (IP/CIDR/domain)', el('input', { type: 'text', name: 'address', placeholder: 'detik.com' })),
            field('Komentar', el('input', { type: 'text', name: 'comment' })),
          ],
          (d, n) => run(`/ip firewall address-list add list=${q(d.list)} address=${d.address}${d.comment ? ` comment=${q(d.comment)}` : ''}`, n)
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const s = store.get();
        const rows = s.router.addressLists.map((a) => {
          const resolved = /[a-z]/i.test(a.address) ? addressListMembers({ router: { addressLists: [{ ...a, disabled: false }] } }, a.list).join(', ') : '';
          return el('tr', { class: a.disabled ? 'disabled' : '' }, el('td', {}, a.list), el('td', {}, a.address + (resolved ? ` → ${resolved}` : '')), el('td', {}, a.comment), el('td', {}, rowActions(a, '/ip firewall address-list')));
        });
        host.replaceChildren(table(['List', 'Address', 'Komentar', ''], rows, 'Belum ada address list.'));
      };
    },

    queues() {
      main.append(
        el('p', { class: 'sub' }, 'Max Limit ditulis upload/download dari sisi target, misalnya 2M/5M. Queue diperiksa dari atas: queue khusus satu IP harus berada di atas queue untuk satu jaringan.'),
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'pc1' })),
            field('Target', el('input', { type: 'text', name: 'target', placeholder: '192.168.10.100/32' })),
            field('Max Limit (up/down)', el('input', { type: 'text', name: 'max', placeholder: '2M/5M' })),
            field('Komentar', el('input', { type: 'text', name: 'comment' })),
          ],
          (d, n) => run(`/queue simple add ${d.name ? `name=${q(d.name)} ` : ''}target=${d.target} max-limit=${d.max || '0/0'}${d.comment ? ` comment=${q(d.comment)}` : ''}`, n),
          'Tambah Queue'
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const s = store.get();
        const list = s.router.queues;
        const notice = () => main.querySelector('.notice');
        const users = (q) => ['pc1', 'pc2'].filter((pc) => queueFor(s, pc)?.id === q.id).map((x) => x.toUpperCase()).join(', ');
        const rows = list.map((qq, i) =>
          el(
            'tr',
            { class: qq.disabled ? 'disabled' : '' },
            el('td', {}, String(i)),
            el('td', {}, qq.name),
            el('td', {}, qq.target),
            el('td', {}, qq.maxLimit),
            el('td', {}, users(qq) || '—'),
            el(
              'td',
              {},
              el(
                'div',
                { class: 'row-actions' },
                el('button', { title: 'Naik', disabled: i === 0, onclick: () => run(`/queue simple move numbers=${qq.id} destination=${i - 1}`, notice()) }, '↑'),
                el('button', { title: 'Turun', disabled: i === list.length - 1, onclick: () => run(i + 2 >= list.length ? `/queue simple move numbers=${qq.id}` : `/queue simple move numbers=${qq.id} destination=${i + 2}`, notice()) }, '↓'),
                rowActions(qq, '/queue simple')
              )
            )
          )
        );
        host.replaceChildren(table(['#', 'Name', 'Target', 'Max Limit', 'Berlaku untuk', ''], rows, 'Belum ada queue.'));
      };
    },

    nat() {
      main.append(
        addForm(
          [
            field('Chain', el('select', { name: 'chain' }, el('option', {}, 'srcnat'), el('option', {}, 'dstnat'))),
            field('Src. Address', el('input', { type: 'text', name: 'src', placeholder: '(opsional)' })),
            field('Out. Interface', ifaceSelect('out', true)),
            field('Action', el('select', { name: 'action' }, ['masquerade', 'src-nat', 'accept'].map((a) => el('option', {}, a)))),
            field('Komentar', el('input', { type: 'text', name: 'comment' })),
          ],
          (d, n) => {
            const parts = [`chain=${d.chain}`, `action=${d.action}`];
            if (d.src) parts.push(`src-address=${d.src}`);
            if (d.out) parts.push(`out-interface=${d.out}`);
            if (d.comment) parts.push(`comment=${q(d.comment)}`);
            return run(`/ip firewall nat add ${parts.join(' ')}`, n);
          }
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const rows = store.get().router.nat.map((r, i) =>
          el(
            'tr',
            { class: r.disabled ? 'disabled' : '' },
            el('td', {}, String(i)),
            el('td', {}, r.chain),
            el('td', {}, r.srcAddress || ''),
            el('td', {}, r.outInterface || ''),
            el('td', {}, r.action),
            el('td', {}, r.comment),
            el('td', {}, rowActions(r, '/ip firewall nat'))
          )
        );
        host.replaceChildren(table(['#', 'Chain', 'Src. Address', 'Out. Iface', 'Action', 'Komentar', ''], rows, 'Belum ada aturan NAT.'));
      };
    },

    identity() {
      main.append(
        addForm(
          [field('Name', el('input', { type: 'text', name: 'name', value: store.get().router.identity, 'data-keep': '1' }))],
          (d, n) => run(`/system identity set name=${q(d.name)}`, n),
          'Simpan'
        )
      );
    },

    users() {
      main.append(
        el('p', { class: 'sub' }, 'Grup read hanya bisa melihat konfigurasi; write bisa mengubah; full bisa semuanya termasuk mengelola user. Kosongkan Address agar user boleh login dari mana saja.'),
        addForm(
          [
            field('Name', el('input', { type: 'text', name: 'name', placeholder: 'guru' })),
            field('Group', el('select', { name: 'group' }, USER_GROUPS.map((g) => el('option', { value: g, selected: g === 'read' }, g)))),
            field('Password', el('input', { type: 'text', name: 'password', placeholder: 'minimal 8 karakter' })),
            field('Allowed Address', el('input', { type: 'text', name: 'address', placeholder: '192.168.10.0/24' })),
          ],
          (d, n) => run(`/user add name=${q(d.name)} group=${d.group} password=${q(d.password)}${d.address ? ` address=${d.address}` : ''}`, n),
          'Tambah User'
        )
      );
      const pw = el('input', { type: 'password', name: 'pw', placeholder: 'password baru' });
      const pwOld = el('input', { type: 'password', placeholder: 'password lama (kosong bila belum pernah diganti)' });
      const pwNotice = el('div', { class: 'notice' });
      main.append(
        el(
          'div',
          { class: 'card', style: 'margin-top:12px' },
          el('h3', {}, `Ganti password ${user}`),
          el('div', { class: 'form-grid' }, field('Password lama', pwOld), field('Password baru', pw), el('button', { class: 'btn primary', onclick: () => run(`/password old-password=${q(pwOld.value) || '""'} new-password=${q(pw.value)} confirm-new-password=${q(pw.value)}`, pwNotice) }, 'Ganti')),
          pwNotice
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const rows = store.get().router.users.map((u) =>
          el(
            'tr',
            { class: u.disabled ? 'disabled' : '' },
            el('td', {}, u.name),
            el('td', {}, u.group),
            el('td', {}, u.password ? '••••••' : el('span', { class: 'badge err' }, 'kosong!')),
            el('td', {}, u.address || 'semua'),
            el('td', {}, rowActions({ ...u, id: u.name }, '/user'))
          )
        );
        host.replaceChildren(table(['Name', 'Group', 'Password', 'Address', ''], rows));
      };
    },

    services() {
      main.append(el('p', { class: 'sub' }, 'Matikan service yang tidak dipakai (telnet, ftp, api) dan batasi WinBocks/WebFiq hanya dari jaringan LAN. WinBocks lewat MAC tidak terpengaruh menu ini.'));
      const host = tableHost();
      refreshTable = () => {
        const notice = () => main.querySelector('.notice') || host;
        const rows = store.get().router.services.map((sv) => {
          const addr = el('input', { type: 'text', value: sv.address, placeholder: 'semua', style: 'width:150px', 'aria-label': `Address ${sv.name}` });
          addr.addEventListener('change', () => run(`/ip service set ${sv.name} address=${addr.value.replace(/\s/g, '') || '""'}`, svNotice));
          return el(
            'tr',
            { class: sv.disabled ? 'disabled' : '' },
            el('td', {}, sv.name),
            el('td', {}, String(sv.port)),
            el('td', {}, addr),
            el('td', {}, el('span', { class: `badge ${sv.disabled ? '' : 'ok'}` }, sv.disabled ? 'disabled' : 'aktif')),
            el('td', {}, el('div', { class: 'row-actions' }, el('button', { onclick: () => run(`/ip service ${sv.disabled ? 'enable' : 'disable'} ${sv.name}`, svNotice) }, sv.disabled ? 'Enable' : 'Disable')))
          );
        });
        host.replaceChildren(table(['Service', 'Port', 'Allowed Address', 'Status', ''], rows));
        void notice;
      };
      const svNotice = el('div', { class: 'notice' });
      main.append(svNotice);
    },

    files() {
      const nameIn = el('input', { type: 'text', placeholder: 'nama file (tanpa ekstensi)', 'data-keep': '1' });
      const notice = el('div', { class: 'notice' });
      const upload = el('input', { type: 'file', accept: '.rsc,text/plain', style: 'max-width:220px' });
      upload.addEventListener('change', async () => {
        const f = upload.files?.[0];
        if (!f) return;
        if (readOnly) {
          notice.className = 'notice err';
          notice.textContent = 'failure: not enough permissions (9)';
          return;
        }
        const content = await f.text();
        const name = f.name.endsWith('.rsc') ? f.name : `${f.name}.rsc`;
        store.update((d) => saveFile(d, { name, type: 'script', content }), { cli: `# upload ${name} ke router (drag & drop ke Files)`, source: variant });
        notice.className = 'notice ok';
        notice.textContent = `${name} diunggah. Jalankan "Import" pada baris file tersebut.`;
        upload.value = '';
      });
      main.append(
        el('p', { class: 'sub' }, 'Export (.rsc) = skrip teks yang bisa dibaca & diedit, tanpa user/password. Backup (.backup) = salinan biner lengkap termasuk user & password, hanya untuk router yang sama. File tetap ada walau konfigurasi direset.'),
        el(
          'div',
          { class: 'card' },
          el('div', { class: 'form-grid' }, el('label', { class: 'field' }, el('span', {}, 'Nama file'), nameIn), el('button', { class: 'btn', onclick: () => run(`/export file=${nameIn.value.trim() || 'konfigurasi'}`, notice) }, 'Export .rsc'), el('button', { class: 'btn primary', onclick: () => run(`/system backup save${nameIn.value.trim() ? ` name=${nameIn.value.trim()}` : ''}`, notice) }, 'Backup')),
          el('div', { class: 'actions' }, el('span', { class: 'muted', style: 'font-size:12.5px' }, 'Unggah .rsc dari komputer:'), upload),
          notice
        )
      );
      const host = tableHost();
      refreshTable = () => {
        const files = store.get().files || [];
        const rows = files.map((f) =>
          el(
            'tr',
            {},
            el('td', {}, f.name),
            el('td', {}, f.type),
            el('td', {}, f.created ? new Date(f.created).toLocaleString('id-ID') : ''),
            el(
              'td',
              {},
              f.type === 'directory'
                ? ''
                : el(
                    'div',
                    { class: 'row-actions' },
                    f.type === 'script' ? el('button', { onclick: () => download(f.name, f.content) }, 'Unduh') : null,
                    f.type === 'script' ? el('button', { onclick: () => run(`/import file-name=${f.name}`, notice) }, 'Import') : null,
                    f.type === 'backup' ? el('button', { onclick: () => run(`/system backup load name=${f.name}`, notice) }, 'Restore') : null,
                    el('button', { class: 'del', onclick: () => run(`/file remove ${f.name}`, notice) }, 'Hapus')
                  )
            )
          )
        );
        host.replaceChildren(table(['Name', 'Type', 'Dibuat', ''], rows));
      };
      main.append(
        el(
          'div',
          { class: 'card', style: 'margin-top:12px' },
          el('h3', {}, 'Reset konfigurasi'),
          el('p', { class: 'sub' }, 'Menghapus seluruh konfigurasi router (file tidak ikut terhapus). Pastikan sudah ada backup atau export.'),
          (() => {
            const b = el('button', { class: 'btn danger' }, 'Reset Configuration');
            let armed = false;
            b.addEventListener('click', () => {
              if (!armed) {
                armed = true;
                b.textContent = 'Yakin? Klik lagi';
                b.classList.add('armed');
                setTimeout(() => {
                  armed = false;
                  b.textContent = 'Reset Configuration';
                  b.classList.remove('armed');
                }, 3000);
                return;
              }
              run('/system reset-configuration', notice);
              toast('Konfigurasi router direset.', '');
            });
            return b;
          })()
        )
      );
      void exportConfig;
    },

    resources() {
      const pre = el('pre', { class: 'topo' });
      main.append(pre);
      refreshTable = () => {
        pre.textContent = cli
          .exec('/system resource print')
          .lines.map((l) => l.text)
          .join('\n');
      };
    },

    ping() {
      const pre = el('pre', { class: 'topo' });
      main.append(
        addForm(
          [field('Ping ke', el('input', { type: 'text', name: 'host', placeholder: '8.8.8.8', 'data-keep': '1' }))],
          (d) => {
            const r = cli.exec(`/ping ${d.host} count=4`);
            pre.textContent = [...r.lines, ...(r.stream || [])].map((l) => l.text).join('\n');
            return null;
          },
          'Mulai'
        ),
        pre
      );
    },
  };

  const unsub = store.subscribe(() => refreshTable());
  go(page);
  return {
    destroy() {
      unsub();
      root.remove();
    },
  };
}
