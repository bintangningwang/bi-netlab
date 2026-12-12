// Emulator CLI RouterOZ v6 (subset untuk praktikum dasar).
// Tanpa DOM: exec() mengembalikan baris output, UI yang menampilkannya.

import * as cfg from './config.js';
import { routerView, reach, latency, resolveName, dhcpServerView, hotspotView, hotspotActive } from './netsim.js';
import { isIp } from './ip.js';

export const ROS_VERSION = '6.49.10 (long-term)';

const LIST_CMDS = ['add', 'print', 'remove', 'set', 'enable', 'disable', 'export'];

// Pohon menu. `_cmds` = perintah di menu itu, `_args` = argumen per perintah.
const TREE = {
  interface: {
    _cmds: ['print', 'set', 'enable', 'disable', 'export'],
    _args: { set: ['comment', 'disabled', 'numbers'] },
    ethernet: { _cmds: ['print', 'set', 'enable', 'disable'], _args: { set: ['comment', 'disabled', 'numbers'] } },
    vlan: {
      _cmds: LIST_CMDS,
      _args: {
        add: ['name', 'vlan-id', 'interface', 'comment', 'disabled', 'mtu'],
        set: ['name', 'vlan-id', 'interface', 'comment', 'disabled', 'mtu', 'numbers'],
      },
    },
  },
  ip: {
    _cmds: [],
    address: {
      _cmds: LIST_CMDS,
      _args: {
        add: ['address', 'interface', 'comment', 'disabled', 'network'],
        set: ['address', 'interface', 'comment', 'disabled', 'network', 'numbers'],
      },
    },
    'dhcp-client': {
      _cmds: [...LIST_CMDS, 'renew', 'release'],
      _args: {
        add: ['interface', 'disabled', 'add-default-route', 'use-peer-dns', 'use-peer-ntp', 'comment'],
        set: ['interface', 'disabled', 'add-default-route', 'use-peer-dns', 'use-peer-ntp', 'comment', 'numbers'],
      },
    },
    dns: {
      _cmds: ['set', 'print', 'export'],
      _args: { set: ['servers', 'allow-remote-requests', 'cache-size', 'max-udp-packet-size'] },
    },
    route: {
      _cmds: LIST_CMDS,
      _args: {
        add: ['dst-address', 'gateway', 'distance', 'comment', 'disabled'],
        set: ['dst-address', 'gateway', 'distance', 'comment', 'disabled', 'numbers'],
      },
    },
    pool: {
      _cmds: ['add', 'print', 'remove', 'set', 'export'],
      _args: {
        add: ['name', 'ranges', 'comment'],
        set: ['name', 'ranges', 'comment', 'numbers'],
      },
    },
    'dhcp-server': {
      _cmds: LIST_CMDS,
      _args: {
        add: ['name', 'interface', 'address-pool', 'lease-time', 'disabled', 'comment'],
        set: ['name', 'interface', 'address-pool', 'lease-time', 'disabled', 'comment', 'numbers'],
      },
      network: {
        _cmds: ['add', 'print', 'remove', 'set', 'export'],
        _args: {
          add: ['address', 'gateway', 'dns-server', 'comment', 'netmask'],
          set: ['address', 'gateway', 'dns-server', 'comment', 'numbers'],
        },
      },
      lease: { _cmds: ['print'] },
    },
    service: {
      _cmds: ['print', 'set', 'enable', 'disable', 'export'],
      _args: { set: ['port', 'address', 'disabled', 'numbers'] },
    },
    hotspot: {
      _cmds: LIST_CMDS,
      _args: {
        add: ['name', 'interface', 'address-pool', 'profile', 'disabled', 'addresses-per-mac'],
        set: ['name', 'interface', 'address-pool', 'profile', 'disabled', 'addresses-per-mac', 'numbers'],
      },
      profile: {
        _cmds: ['add', 'print', 'remove', 'set', 'export'],
        _args: {
          add: ['name', 'hotspot-address', 'dns-name', 'login-by', 'html-directory'],
          set: ['name', 'hotspot-address', 'dns-name', 'login-by', 'html-directory', 'numbers'],
        },
      },
      user: {
        _cmds: LIST_CMDS,
        _args: {
          add: ['name', 'password', 'profile', 'comment', 'disabled', 'server', 'limit-uptime'],
          set: ['name', 'password', 'profile', 'comment', 'disabled', 'server', 'limit-uptime', 'numbers'],
        },
        profile: {
          _cmds: ['add', 'print', 'remove', 'set', 'export'],
          _args: {
            add: ['name', 'rate-limit', 'shared-users', 'session-timeout'],
            set: ['name', 'rate-limit', 'shared-users', 'session-timeout', 'numbers'],
          },
        },
      },
      active: { _cmds: ['print', 'remove'] },
    },
    firewall: {
      _cmds: [],
      nat: {
        _cmds: [...LIST_CMDS, 'move'],
        _args: {
          add: ['chain', 'action', 'out-interface', 'in-interface', 'src-address', 'to-addresses', 'comment', 'disabled'],
          set: ['chain', 'action', 'out-interface', 'in-interface', 'src-address', 'to-addresses', 'comment', 'disabled', 'numbers'],
          move: ['numbers', 'destination'],
        },
      },
      filter: {
        _cmds: [...LIST_CMDS, 'move'],
        _args: {
          add: [...['chain', 'action', 'protocol', 'src-address', 'dst-address', 'dst-port', 'in-interface', 'out-interface', 'connection-state', 'src-address-list', 'dst-address-list', 'comment', 'disabled'], 'place-before'],
          set: [...['chain', 'action', 'protocol', 'src-address', 'dst-address', 'dst-port', 'in-interface', 'out-interface', 'connection-state', 'src-address-list', 'dst-address-list', 'comment', 'disabled'], 'numbers'],
          move: ['numbers', 'destination'],
        },
      },
      'address-list': {
        _cmds: LIST_CMDS,
        _args: {
          add: ['list', 'address', 'comment', 'disabled', 'timeout'],
          set: ['list', 'address', 'comment', 'disabled', 'timeout', 'numbers'],
        },
      },
    },
  },
  queue: {
    _cmds: [],
    simple: {
      _cmds: [...LIST_CMDS, 'move'],
      _args: {
        add: ['name', 'target', 'max-limit', 'limit-at', 'comment', 'disabled', 'place-before'],
        set: ['name', 'target', 'max-limit', 'limit-at', 'comment', 'disabled', 'numbers'],
        move: ['numbers', 'destination'],
      },
    },
  },
  user: {
    _cmds: LIST_CMDS,
    _args: {
      add: ['name', 'group', 'password', 'address', 'comment', 'disabled'],
      set: ['name', 'group', 'password', 'address', 'comment', 'disabled', 'numbers'],
    },
    group: { _cmds: ['print'] },
    active: { _cmds: ['print'] },
  },
  file: { _cmds: ['print', 'remove'] },
  system: {
    _cmds: ['reboot', 'reset-configuration'],
    _args: { 'reset-configuration': ['no-defaults', 'keep-users', 'skip-backup'] },
    backup: { _cmds: ['save', 'load'], _args: { save: ['name', 'password', 'dont-encrypt'], load: ['name', 'password'] } },
    identity: { _cmds: ['set', 'print', 'export'], _args: { set: ['name'] } },
    resource: { _cmds: ['print'] },
    clock: { _cmds: ['print'] },
  },
};

const GLOBAL_CMDS = ['ping', 'export', 'import', 'password', 'quit', 'help'];
const MUTATING = ['add', 'set', 'remove', 'enable', 'disable', 'move', 'reboot', 'reset-configuration', 'save', 'load', 'import', 'password'];
const PING_ARGS = ['address', 'count', 'interval', 'size'];

const out = (text, cls) => ({ text, cls });

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------
export function tokenize(line) {
  const tokens = [];
  let cur = '';
  let quote = false;
  let has = false;
  for (const ch of line) {
    if (ch === '"') {
      quote = !quote;
      has = true;
      continue;
    }
    if (!quote && /\s/.test(ch)) {
      if (has) tokens.push(cur);
      cur = '';
      has = false;
      continue;
    }
    cur += ch;
    has = true;
  }
  if (has) tokens.push(cur);
  return tokens;
}

function menuAt(path) {
  let node = TREE;
  for (const p of path) {
    node = node[p];
    if (!node || typeof node !== 'object' || p.startsWith('_')) return null;
  }
  return node;
}

function submenus(node) {
  return Object.keys(node).filter((k) => !k.startsWith('_'));
}

// ---------------------------------------------------------------------------
// Helper format tabel
// ---------------------------------------------------------------------------
const pad = (s, n) => String(s ?? '').padEnd(n);
const padL = (s, n) => String(s ?? '').padStart(n);

function flagsLine(text) {
  return out(`Flags: ${text} `, 'muted');
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
export function createCli(store, { source = 'cli', readOnly = false, user = 'admin' } = {}) {
  let path = [];

  const st = () => store.get();
  const prompt = () => `[admin@${st().router.identity}] ${path.length ? '/' + path.join(' ') : ''}> `;

  /** Daftar item sesuai urutan nomor saat print. */
  function listFor(menuKey) {
    const s = st();
    const view = routerView(s);
    switch (menuKey) {
      case 'ip address':
        return view.addresses.map((a) => ({ ...a, _list: 'addresses' }));
      case 'ip dhcp-client':
        return view.dhcp.map((d) => ({ ...d, _list: 'dhcpClients' }));
      case 'ip route':
        return [...view.routes]
          .sort((a, b) => sortRoute(a) - sortRoute(b) || a.dstAddress.localeCompare(b.dstAddress))
          .map((r) => ({ ...r, _list: 'routes' }));
      case 'ip firewall nat':
        return s.router.nat.map((n) => ({ ...n, _list: 'nat' }));
      case 'ip pool':
        return s.router.pools.map((n) => ({ ...n, _list: 'pools' }));
      case 'ip dhcp-server':
        return dhcpServerView(s).map((n) => ({ ...n, _list: 'dhcpServers' }));
      case 'ip dhcp-server network':
        return s.router.dhcpNetworks.map((n) => ({ ...n, _list: 'dhcpNetworks' }));
      case 'ip dhcp-server lease':
        return dhcpServerView(s).flatMap((d) => d.leases.map((l) => ({ ...l, dynamic: true })));
      case 'ip hotspot':
        return hotspotView(s).map((n) => ({ ...n, _list: 'hotspots' }));
      case 'ip firewall filter':
        return s.router.filter.map((n) => ({ ...n, _list: 'filter' }));
      case 'ip firewall address-list':
        return s.router.addressLists.map((n) => ({ ...n, _list: 'addressLists' }));
      case 'queue simple':
        return s.router.queues.map((n) => ({ ...n, _list: 'queues' }));
      case 'ip hotspot profile':
        return s.router.hotspotProfiles.map((n) => ({ ...n, _list: 'hotspotProfiles' }));
      case 'ip hotspot user':
        return s.router.hotspotUsers.map((n) => ({ ...n, _list: 'hotspotUsers' }));
      case 'ip hotspot user profile':
        return s.router.hotspotUserProfiles.map((n) => ({ ...n, _list: 'hotspotUserProfiles' }));
      case 'ip hotspot active':
        return hotspotActive(s).map((n) => ({ ...n, id: n.pc, _active: true }));
      case 'interface':
        return [
          ...cfg.ROUTER_INTERFACES.map((i) => ({ ...i, ...s.router.interfaces[i.name], id: i.name })),
          ...(s.router.vlans || []).map((v) => ({ ...v, type: 'vlan', mac: cfg.ROUTER_INTERFACES.find((i) => i.name === v.interface)?.mac, _list: 'vlans' })),
        ];
      case 'interface ethernet':
        return cfg.ROUTER_INTERFACES.map((i) => ({ ...i, ...s.router.interfaces[i.name], id: i.name }));
      case 'interface vlan':
        return (s.router.vlans || []).map((v) => ({ ...v, _list: 'vlans' }));
      case 'user':
        return s.router.users.map((n) => ({ ...n, _list: 'users' }));
      case 'ip service':
        return s.router.services.map((n) => ({ ...n, id: n.name }));
      case 'file':
        return (s.files || []).map((f) => ({ ...f, id: f.name }));
      default:
        return [];
    }
  }

  function sortRoute(r) {
    return r.dstAddress === '0.0.0.0/0' ? 0 : 1;
  }

  function resolveNumbers(menuKey, spec) {
    if (spec === undefined || spec === '') throw new cfg.RosError('expected end of command');
    const items = listFor(menuKey);
    return String(spec)
      .split(',')
      .map((tok) => {
        tok = tok.trim();
        if (/^\d+$/.test(tok)) {
          const it = items[Number(tok)];
          if (!it) throw new cfg.RosError('no such item');
          return it;
        }
        const it = items.find((x) => x.name === tok || x.id === tok);
        if (!it) throw new cfg.RosError('no such item');
        return it;
      });
  }

  // -------------------------------------------------------------------------
  // Print
  // -------------------------------------------------------------------------
  function printMenu(menuKey, flags) {
    const s = st();
    const view = routerView(s);
    const lines = [];
    switch (menuKey) {
      case 'interface':
      case 'interface ethernet': {
        lines.push(flagsLine('D - dynamic, X - disabled, R - running, S - slave'));
        lines.push(out(` #     NAME                                TYPE       ACTUAL-MTU L2MTU  MAX-L2MTU MAC-ADDRESS`, 'head'));
        const items = listFor(menuKey === 'interface' ? 'interface' : 'interface ethernet');
        items.forEach((i, n) => {
          const f = i.disabled ? 'X' : view.running[i.name] ? 'R' : ' ';
          if (i.comment) lines.push(out(` ${padL(n, 1)}  ${f}  ;;; ${i.comment}`, 'comment'));
          const mtu = i.type === 'ether' ? '1500  1598       2028' : '1500  1600       2290';
          lines.push(out(` ${i.comment ? ' ' : padL(n, 1)}  ${i.comment ? ' ' : f}  ${pad(i.name, 36)}${pad(i.type, 11)}${padL(mtu.split('  ')[0], 10)} ${mtu.slice(6)} ${i.mac}`));
        });
        break;
      }
      case 'interface vlan': {
        lines.push(flagsLine('X - disabled, R - running'));
        lines.push(out(` #    NAME                                  MTU ARP             VLAN-ID INTERFACE`, 'head'));
        listFor('interface vlan').forEach((v, n) => {
          const f = v.disabled ? 'X' : view.running[v.name] ? 'R' : ' ';
          if (v.comment) lines.push(out(` ${n} ${f}  ;;; ${v.comment}`, 'comment'));
          lines.push(out(` ${v.comment ? ' ' : n} ${v.comment ? ' ' : f}  ${pad(v.name, 37)}${padL(1500, 4)} ${pad('enabled', 16)}${padL(v.vlanId, 7)} ${v.interface}`));
        });
        break;
      }
      case 'ip address': {
        lines.push(flagsLine('X - disabled, I - invalid, D - dynamic'));
        lines.push(out(` #   ADDRESS            NETWORK         INTERFACE`, 'head'));
        listFor('ip address').forEach((a, n) => {
          const f = a.disabled ? 'X' : !view.running[a.interface] ? 'I' : a.dynamic ? 'D' : ' ';
          if (a.comment) lines.push(out(` ${padL(n, 1)}   ;;; ${a.comment}`, 'comment'));
          lines.push(out(` ${a.comment ? ' '.repeat(String(n).length) : n} ${f} ${pad(a.address, 19)}${pad(a.network, 16)}${a.interface}`));
        });
        break;
      }
      case 'ip dhcp-client': {
        lines.push(flagsLine('X - disabled, I - invalid, D - dynamic'));
        lines.push(out(` #   INTERFACE   USE-PEER-DNS ADD-DEFAULT-ROUTE STATUS        ADDRESS`, 'head'));
        listFor('ip dhcp-client').forEach((d, n) => {
          const f = d.disabled ? 'X' : ' ';
          const status = d.disabled ? '' : d.status;
          lines.push(
            out(` ${n} ${f} ${pad(d.interface, 12)}${pad(d.usePeerDns ? 'yes' : 'no', 13)}${pad(d.addDefaultRoute ? 'yes' : 'no', 18)}${pad(status, 14)}${d.lease ? d.lease.address : ''}`)
          );
        });
        break;
      }
      case 'ip dns': {
        const d = view.dns;
        const kv = [
          ['servers', d.servers.join(',')],
          ['dynamic-servers', d.dynamicServers.join(',')],
          ['allow-remote-requests', d.allowRemoteRequests ? 'yes' : 'no'],
          ['max-udp-packet-size', '4096'],
          ['query-server-timeout', '2s'],
          ['query-total-timeout', '10s'],
          ['cache-size', '2048KiB'],
          ['cache-max-ttl', '1w'],
          ['cache-used', d.allowRemoteRequests ? '34KiB' : '18KiB'],
        ];
        for (const [k, v] of kv) lines.push(out(`${padL(k, 26)}: ${v}`));
        break;
      }
      case 'ip route': {
        lines.push(flagsLine('X - disabled, A - active, D - dynamic, C - connect, S - static, r - rip, b - bgp, o - ospf, m - mme, B - blackhole, U - unreachable, P - prohibit'));
        lines.push(out(` #      DST-ADDRESS        PREF-SRC        GATEWAY            DISTANCE`, 'head'));
        listFor('ip route').forEach((r, n) => {
          const f =
            (r.disabled ? 'X' : r.selected ? 'A' : ' ') +
            (r.dynamic ? 'D' : ' ') +
            (r.type === 'connect' ? 'C' : r.type === 'static' ? 'S' : ' ');
          if (r.comment) lines.push(out(` ${n}      ;;; ${r.comment}`, 'comment'));
          const gw = r.type === 'connect' ? r.gateway : r.gateway + (r.active ? '' : ' unreachable');
          lines.push(out(` ${pad(r.comment ? '' : n, 2)}${pad(f, 5)}${pad(r.dstAddress, 19)}${pad(r.prefSrc || '', 16)}${pad(gw, 19)}${padL(r.distance, 8)}`));
        });
        break;
      }
      case 'ip firewall nat': {
        lines.push(flagsLine('X - disabled, I - invalid, D - dynamic'));
        listFor('ip firewall nat').forEach((r, n) => {
          const f = r.disabled ? 'X' : ' ';
          if (r.comment) lines.push(out(` ${n} ${f}  ;;; ${r.comment}`, 'comment'));
          const parts = [`chain=${r.chain}`, `action=${r.action}`];
          if (r.toAddresses) parts.push(`to-addresses=${r.toAddresses}`);
          if (r.srcAddress) parts.push(`src-address=${r.srcAddress}`);
          if (r.inInterface) parts.push(`in-interface=${r.inInterface}`);
          if (r.outInterface) parts.push(`out-interface=${r.outInterface}`);
          lines.push(out(` ${r.comment ? ' '.repeat(String(n).length) : n} ${f}  ${parts.join(' ')} `));
        });
        if (!s.router.nat.length) lines.push(out(' (kosong)', 'muted'));
        break;
      }
      case 'ip pool': {
        lines.push(out(` # NAME                                         RANGES`, 'head'));
        listFor('ip pool').forEach((p, n) => {
          if (p.comment) lines.push(out(` ${n} ;;; ${p.comment}`, 'comment'));
          lines.push(out(` ${p.comment ? ' ' : n} ${pad(p.name, 45)}${p.ranges.split(',').join('\n' + ' '.repeat(48))}`));
        });
        break;
      }
      case 'ip dhcp-server': {
        lines.push(flagsLine('D - dynamic, X - disabled, I - invalid'));
        lines.push(out(` #   NAME         INTERFACE        RELAY           ADDRESS-POOL        LEASE-TIME ADD-ARP`, 'head'));
        listFor('ip dhcp-server').forEach((d, n) => {
          const f = d.disabled ? 'X' : d.status === 'invalid' ? 'I' : ' ';
          lines.push(out(` ${n} ${f} ${pad(d.name, 13)}${pad(d.interface, 17)}${pad('', 16)}${pad(d.addressPool, 20)}${pad(d.leaseTime, 10)}`));
          if (d.status === 'invalid') lines.push(out(`     # invalid: ${d.reason}`, 'hint'));
        });
        break;
      }
      case 'ip dhcp-server network':
        lines.push(out(` # ADDRESS            GATEWAY         DNS-SERVER      WINS-SERVER     DOMAIN`, 'head'));
        listFor('ip dhcp-server network').forEach((nw, n) => {
          if (nw.comment) lines.push(out(` ${n} ;;; ${nw.comment}`, 'comment'));
          lines.push(out(` ${nw.comment ? ' ' : n} ${pad(nw.address, 19)}${pad(nw.gateway, 16)}${nw.dnsServer}`));
        });
        break;
      case 'ip dhcp-server lease':
        lines.push(flagsLine('X - disabled, R - radius, D - dynamic, B - blocked'));
        lines.push(out(` #   ADDRESS                                MAC-ADDRESS       HOST-NAME         SERVER         RATE-LIMIT       STATUS  LAST-SEEN`, 'head'));
        listFor('ip dhcp-server lease').forEach((l, n) => {
          lines.push(out(` ${n} D ${pad(l.address, 39)}${pad(l.mac, 18)}${pad(l.host, 18)}${pad(l.server, 15)}${pad('', 17)}bound   5s`));
        });
        break;
      case 'ip firewall filter': {
        lines.push(flagsLine('X - disabled, I - invalid, D - dynamic'));
        listFor('ip firewall filter').forEach((r, n) => {
          const f = r.disabled ? 'X' : ' ';
          if (r.comment) lines.push(out(` ${n} ${f}  ;;; ${r.comment}`, 'comment'));
          lines.push(out(` ${r.comment ? ' '.repeat(String(n).length) : n} ${f}  ${describeFilter(r)} `));
        });
        if (!s.router.filter.length) lines.push(out(' (kosong — semua paket diterima)', 'muted'));
        break;
      }
      case 'ip firewall address-list': {
        lines.push(flagsLine('X - disabled, D - dynamic'));
        lines.push(out(` #   LIST                  ADDRESS                    CREATION-TIME        TIMEOUT`, 'head'));
        listFor('ip firewall address-list').forEach((a, n) => {
          lines.push(out(` ${n} ${a.disabled ? 'X' : ' '} ${pad(a.list, 22)}${pad(a.address, 27)}${fmtDate(new Date())}`));
        });
        break;
      }
      case 'queue simple': {
        lines.push(flagsLine('X - disabled, I - invalid, D - dynamic'));
        listFor('queue simple').forEach((q, n) => {
          const f = q.disabled ? 'X' : ' ';
          if (q.comment) lines.push(out(` ${n} ${f} ;;; ${q.comment}`, 'comment'));
          lines.push(out(` ${q.comment ? ' '.repeat(String(n).length) : n} ${f}  name="${q.name}" target=${q.target} parent=none packet-marks="" priority=8/8`));
          lines.push(out(`      queue=default-small/default-small limit-at=${q.limitAt} max-limit=${q.maxLimit} burst-limit=0/0`));
        });
        break;
      }
      case 'ip hotspot': {
        lines.push(flagsLine('X - disabled, I - invalid, S - HTTPS'));
        lines.push(out(` #   NAME            INTERFACE        ADDRESS-POOL        PROFILE        IDLE-TIMEOUT`, 'head'));
        listFor('ip hotspot').forEach((h, n) => {
          const f = h.disabled ? 'X' : h.status === 'invalid' ? 'I' : ' ';
          lines.push(out(` ${n} ${f} ${pad(h.name, 16)}${pad(h.interface, 17)}${pad(h.addressPool, 20)}${pad(h.profile, 15)}5m`));
          if (h.status === 'invalid') lines.push(out(`     # invalid: ${h.reason}`, 'hint'));
        });
        break;
      }
      case 'ip hotspot profile':
        lines.push(flagsLine('* - default'));
        listFor('ip hotspot profile').forEach((p, n) => {
          lines.push(out(` ${n} ${p.default ? '*' : ' '} name="${p.name}" hotspot-address=${p.hotspotAddress || '0.0.0.0'} dns-name="${p.dnsName}" html-directory=hotspot`));
          lines.push(out(`       login-by=${p.loginBy} use-radius=no`));
        });
        break;
      case 'ip hotspot user':
        lines.push(flagsLine('* - default, X - disabled, D - dynamic'));
        lines.push(out(` #    SERVER           NAME             ADDRESS         PROFILE         UPTIME`, 'head'));
        listFor('ip hotspot user').forEach((u, n) => {
          if (u.comment) lines.push(out(` ${n}    ;;; ${u.comment}`, 'comment'));
          lines.push(out(` ${u.comment ? ' ' : n} ${u.disabled ? 'X' : ' '}  ${pad('all', 17)}${pad(u.name, 17)}${pad('', 16)}${pad(u.profile, 16)}0s`));
        });
        break;
      case 'ip hotspot user profile':
        lines.push(flagsLine('* - default'));
        listFor('ip hotspot user profile').forEach((p, n) => {
          lines.push(out(` ${n} ${p.default ? '*' : ' '} name="${p.name}" idle-timeout=none keepalive-timeout=2m status-autorefresh=1m`));
          lines.push(out(`     shared-users=${p.sharedUsers}${p.rateLimit ? ` rate-limit="${p.rateLimit}"` : ''} add-mac-cookie=yes mac-cookie-timeout=3d`));
        });
        break;
      case 'ip hotspot active':
        lines.push(flagsLine('R - radius, B - blocked'));
        lines.push(out(` #    USER                    ADDRESS         UPTIME       SESSION-TIME-LEFT IDLE-TIMEOUT`, 'head'));
        listFor('ip hotspot active').forEach((a, n) => {
          lines.push(out(` ${n}    ${pad(a.user, 24)}${pad(a.address, 16)}${pad(fmtUptime(Math.floor((Date.now() - a.since) / 1000)), 13)}`));
        });
        break;
      case 'system identity':
        lines.push(out(`  name: ${s.router.identity}`));
        break;
      case 'user':
        lines.push(flagsLine('X - disabled'));
        lines.push(out(` #   NAME                   GROUP                  ADDRESS            LAST-LOGGED-IN`, 'head'));
        listFor('user').forEach((u, n) => {
          if (u.comment) lines.push(out(` ${n}   ;;; ${u.comment}`, 'comment'));
          lines.push(out(` ${u.comment ? ' ' : n} ${u.disabled ? 'X' : ' '} ${pad(u.name, 23)}${pad(u.group, 23)}${pad(u.address, 19)}`));
        });
        break;
      case 'user group':
        lines.push(out(` # NAME                     POLICY`, 'head'));
        lines.push(out(` 0 read                     local,telnet,ssh,read,test,winbox,web,!write,!policy`));
        lines.push(out(` 1 write                    local,telnet,ssh,read,write,test,winbox,web,!policy`));
        lines.push(out(` 2 full                     local,telnet,ssh,ftp,reboot,read,write,policy,test,winbox,web,sensitive`));
        break;
      case 'user active':
        lines.push(out(` #   WHEN                 NAME     ADDRESS         VIA`, 'head'));
        lines.push(out(` 0   ${fmtDate(new Date())} ${pad(user, 9)}${pad('', 16)}console`));
        break;
      case 'ip service':
        lines.push(flagsLine('X - disabled, I - invalid'));
        lines.push(out(` #   NAME          PORT  ADDRESS                    CERTIFICATE`, 'head'));
        listFor('ip service').forEach((sv, n) => {
          lines.push(out(` ${n} ${sv.disabled ? 'X' : ' '} ${pad(sv.name, 14)}${pad(sv.port, 6)}${pad(sv.address, 27)}`));
        });
        break;
      case 'file':
        lines.push(out(` # NAME                          TYPE           SIZE CREATION-TIME`, 'head'));
        listFor('file').forEach((f, n) => {
          const size = f.type === 'directory' ? '' : f.type === 'backup' ? `${(JSON.stringify(f.data).length / 1024 + 18).toFixed(1)}KiB` : `${f.content.length}B`;
          const d = new Date(f.created || Date.now());
          lines.push(out(` ${n} ${pad(f.name, 30)}${pad(f.type === 'script' ? 'script' : f.type, 13)}${padL(size, 6)} ${fmtDate(d)} ${d.toTimeString().slice(0, 8)}`));
        });
        break;
      case 'system resource': {
        const up = Math.floor((Date.now() - (s.bootedAt || Date.now())) / 1000);
        const kv = [
          ['uptime', fmtUptime(up)],
          ['version', ROS_VERSION],
          ['build-time', 'Nov/30/2023 10:12:03'],
          ['factory-software', '6.40.1'],
          ['free-memory', '41.6MiB'],
          ['total-memory', '64.0MiB'],
          ['cpu', 'MIPS 24Kc V7.4'],
          ['cpu-count', '1'],
          ['cpu-frequency', '650MHz'],
          ['cpu-load', '3%'],
          ['free-hdd-space', '3.9MiB'],
          ['total-hdd-space', '16.0MiB'],
          ['architecture-name', 'mipsbe'],
          ['board-name', 'hAPi mini'],
          ['platform', 'MikroTek'],
        ];
        for (const [k, v] of kv) lines.push(out(`${padL(k, 26)}: ${v}`));
        break;
      }
      case 'system clock': {
        const d = new Date();
        lines.push(out(`                  time: ${d.toTimeString().slice(0, 8)}`));
        lines.push(out(`                  date: ${fmtDate(d)}`));
        lines.push(out(`  time-zone-autodetect: yes`));
        lines.push(out(`        time-zone-name: Asia/Jakarta`));
        break;
      }
      default:
        throw new cfg.RosError('bad command name print');
    }
    if (flags.includes('count-only')) return [out(String(lines.filter((l) => !l.cls).length))];
    return lines;
  }

  // -------------------------------------------------------------------------
  // Eksekusi
  // -------------------------------------------------------------------------
  function exec(rawLine) {
    const line = rawLine.trim();
    if (!line) return { lines: [] };
    if (line === '/') {
      path = [];
      return { lines: [] };
    }
    if (line === '..') {
      path = path.slice(0, -1);
      return { lines: [] };
    }
    if (line === '?' || line === 'help') return { lines: helpFor(path) };

    let tokens = tokenize(
      line.replace(/\[\s*find\s+default-name=(\S+)\s*\]/g, '$1').replace(/\[\s*find\s+default=yes\s*\]/g, 'default').replace(/\[\s*find\s+name=(\S+)\s*\]/g, '$1')
    );
    let curPath = [...path];
    if (tokens[0].startsWith('/')) {
      curPath = [];
      const first = tokens[0].slice(1);
      tokens = first ? [first, ...tokens.slice(1)] : tokens.slice(1);
    }

    // Jalan menelusuri menu
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i];
      if (t === '..') {
        curPath = curPath.slice(0, -1);
        i++;
        continue;
      }
      const node = menuAt(curPath);
      if (node && submenus(node).includes(t)) {
        curPath.push(t);
        i++;
        continue;
      }
      break;
    }
    const rest = tokens.slice(i);

    if (!rest.length) {
      path = curPath; // pindah konteks menu
      return { lines: [] };
    }

    const [cmd, ...args] = rest;
    if (cmd === '?') return { lines: helpFor(curPath) };
    try {
      return runCommand(curPath, cmd, args);
    } catch (e) {
      if (e instanceof cfg.RosError) return { lines: [out(e.message, 'err')] };
      throw e;
    }
  }

  function parseArgs(args, allowed, positionalKey) {
    const kv = {};
    const flags = [];
    for (const a of args) {
      const m = a.match(/^([a-z0-9-]+)=(.*)$/i);
      if (m) {
        if (allowed && !allowed.includes(m[1])) {
          throw new cfg.RosError(`expected end of command (unknown argument "${m[1]}")`);
        }
        kv[m[1]] = m[2];
      } else if (positionalKey && kv[positionalKey] === undefined) {
        kv[positionalKey] = a;
      } else flags.push(a);
    }
    return { kv, flags };
  }

  function runCommand(curPath, cmd, args) {
    const menuKey = curPath.join(' ');
    const node = menuAt(curPath);

    // Perintah global
    if (readOnly && MUTATING.includes(cmd)) throw new cfg.RosError('failure: not enough permissions (9)');
    if (cmd === 'ping') return doPing(args);
    if (cmd === 'quit') return { lines: [out('interrupted (gunakan tab lain untuk keluar)', 'muted')] };
    if (cmd === 'export') return doExportCmd(curPath, args);
    if (cmd === 'import') return doImport(args);
    if (cmd === 'password') {
      const { kv } = parseArgs(args, ['old-password', 'new-password', 'confirm-new-password']);
      store.update((d) => cfg.changePassword(d, user, kv), { cli: '/password (password admin diganti)', source });
      return { lines: [out('password changed', 'ok')], changed: true };
    }
    if (cmd === 'help') return { lines: helpFor(curPath) };

    if (!node || !node._cmds.includes(cmd)) {
      throw new cfg.RosError(`bad command name ${cmd} (line 1 column ${prompt().length - 2})`);
    }
    const allowed = node._args?.[cmd];
    const ok = (cli) => {
      return { lines: [], changed: true, cli };
    };
    const full = `/${menuKey} ${cmd} ${args.join(' ')}`.trim();

    switch (cmd) {
      case 'print': {
        const { flags } = parseArgs(args, null);
        return { lines: printMenu(menuKey, flags) };
      }
      case 'export':
        return { lines: doExport(curPath) };
      case 'add': {
        const { kv } = parseArgs(args, allowed);
        store.update((d) => {
          if (menuKey === 'ip address') cfg.addAddress(d, kv);
          else if (menuKey === 'ip dhcp-client') cfg.addDhcpClient(d, kv);
          else if (menuKey === 'ip route') cfg.addRoute(d, kv);
          else if (menuKey === 'ip firewall nat') cfg.addNat(d, kv);
          else if (menuKey === 'ip pool') cfg.addPool(d, kv);
          else if (menuKey === 'ip dhcp-server') cfg.addDhcpServer(d, kv);
          else if (menuKey === 'ip dhcp-server network') cfg.addDhcpNetwork(d, kv);
          else if (menuKey === 'ip hotspot') cfg.addHotspot(d, kv);
          else if (menuKey === 'ip hotspot profile') cfg.addHotspotProfile(d, kv);
          else if (menuKey === 'ip hotspot user') cfg.addHotspotUser(d, kv);
          else if (menuKey === 'ip hotspot user profile') cfg.addHotspotUserProfile(d, kv);
          else if (menuKey === 'ip firewall filter') cfg.addFilter(d, kv);
          else if (menuKey === 'ip firewall address-list') cfg.addAddressList(d, kv);
          else if (menuKey === 'queue simple') cfg.addQueue(d, kv);
          else if (menuKey === 'user') cfg.addUser(d, kv);
          else if (menuKey === 'interface vlan') cfg.addVlan(d, kv);
        }, { cli: full, source });
        return ok(full);
      }
      case 'remove': {
        const { kv } = parseArgs(args, ['numbers'], 'numbers');
        const items = resolveNumbers(menuKey, kv.numbers);
        for (const it of items) {
          if (it.dynamic && !it._active) throw new cfg.RosError('failure: can not remove dynamic entry');
        }
        store.update((d) => {
          for (const it of items) {
            if (it._active) cfg.hotspotLogout(d, it.pc);
            else if (menuKey === 'file') cfg.removeFile(d, it.name);
            else {
              cfg.removeItem(d, it._list, it.id);
              if (it._list === 'users' && !d.router.users.some((u) => u.group === 'full' && !u.disabled)) {
                throw new cfg.RosError('failure: there must be at least one enabled user in group full');
              }
            }
          }
        }, { cli: full, source });
        return ok(full);
      }
      case 'enable':
      case 'disable': {
        const { kv } = parseArgs(args, ['numbers'], 'numbers');
        const items = resolveNumbers(menuKey, kv.numbers);
        const dis = cmd === 'disable';
        store.update((d) => {
          for (const it of items) {
            if (menuKey === 'interface' || menuKey === 'interface ethernet' || menuKey === 'interface vlan') cfg.setInterface(d, it.name, { disabled: dis });
            else if (menuKey === 'ip service') cfg.setService(d, it.name, { disabled: dis });
            else {
              if (it.dynamic) throw new cfg.RosError('failure: can not change dynamic entry');
              cfg.setDisabled(d, it._list, it.id, dis);
            }
          }
        }, { cli: full, source });
        return ok(full);
      }
      case 'set': {
        if (menuKey === 'ip dns') {
          const { kv } = parseArgs(args, allowed);
          store.update((d) => cfg.setDns(d, kv), { cli: full, source });
          return ok(full);
        }
        if (menuKey === 'system identity') {
          const { kv } = parseArgs(args, allowed, 'name');
          store.update((d) => cfg.setIdentity(d, kv.name), { cli: full, source });
          return ok(full);
        }
        const { kv } = parseArgs(args, allowed, 'numbers');
        const items = resolveNumbers(menuKey, kv.numbers);
        delete kv.numbers;
        delete kv.network;
        store.update((d) => {
          for (const it of items) {
            if (it.dynamic) throw new cfg.RosError('failure: can not change dynamic entry');
            if (menuKey === 'interface' || menuKey === 'interface ethernet') cfg.setInterface(d, it.name, kv);
            else if (menuKey === 'ip service') cfg.setService(d, it.name, kv);
            else if (menuKey === 'user') cfg.setUser(d, it.id, kv);
            else if (menuKey === 'interface vlan') cfg.setVlan(d, it.id, kv);
            else if (menuKey === 'ip address') cfg.setAddress(d, it.id, kv);
            else if (menuKey === 'ip dhcp-client') cfg.setDhcpClient(d, it.id, kv);
            else if (menuKey === 'ip route') cfg.setRoute(d, it.id, kv);
            else if (menuKey === 'ip firewall nat') cfg.setNat(d, it.id, kv);
            else if (menuKey === 'ip pool') cfg.setPool(d, it.id, kv);
            else if (menuKey === 'ip dhcp-server') cfg.setDhcpServer(d, it.id, kv);
            else if (menuKey === 'ip dhcp-server network') cfg.setDhcpNetwork(d, it.id, kv);
            else if (menuKey === 'ip hotspot') cfg.setHotspot(d, it.id, kv);
            else if (menuKey === 'ip hotspot profile') cfg.setHotspotProfile(d, it.id, kv);
            else if (menuKey === 'ip hotspot user') cfg.setHotspotUser(d, it.id, kv);
            else if (menuKey === 'ip hotspot user profile') cfg.setHotspotUserProfile(d, it.id, kv);
            else if (menuKey === 'ip firewall filter') cfg.setFilter(d, it.id, kv);
            else if (menuKey === 'ip firewall address-list') cfg.setAddressList(d, it.id, kv);
            else if (menuKey === 'queue simple') cfg.setQueue(d, it.id, kv);
          }
        }, { cli: full, source });
        return ok(full);
      }
      case 'move': {
        const { kv, flags } = parseArgs(args, allowed, 'numbers');
        const items = resolveNumbers(menuKey, kv.numbers);
        const destRaw = kv.destination ?? flags[0];
        let dest;
        if (destRaw !== undefined) {
          dest = Number(destRaw);
          if (!Number.isInteger(dest) || dest < 0) throw new cfg.RosError('invalid value for argument destination');
        }
        store.update((d) => cfg.moveItems(d, items[0]._list, items.map((x) => x.id), dest), { cli: full, source });
        return ok(full);
      }
      case 'renew':
      case 'release':
        return { lines: [] };
      case 'reboot':
        store.update((d) => {
          d.bootedAt = Date.now();
        });
        return { lines: [out('Reboot, yes? [y/N]: y', 'muted'), out('system will reboot shortly', 'muted')], reboot: true };
      case 'save': {
        const { kv } = parseArgs(args, allowed);
        let name;
        store.update((d) => {
          name = cfg.backupSave(d, kv.name);
        }, { cli: full, source });
        return { lines: [out(`Saving system configuration`, 'muted'), out(`Configuration backup saved: ${name}`, 'ok')], changed: true };
      }
      case 'load': {
        const { kv } = parseArgs(args, allowed, 'name');
        if (!kv.name) throw new cfg.RosError('failure: name not specified');
        store.update((d) => cfg.backupLoad(d, kv.name), { cli: full, source, pcForm: false });
        path = [];
        return { lines: [out('Restore and reboot? [y/N]: y', 'muted'), out('Restoring system configuration', 'ok'), out('System configuration restored, rebooting now', 'ok')], reboot: true };
      }
      case 'reset-configuration':
        {
          const { kv } = parseArgs(args, allowed);
          store.update((d) => {
            const users = d.router.users;
            cfg.resetRouter(d);
            if (kv['keep-users'] === 'yes') d.router.users = users;
            d.bootedAt = Date.now();
          }, { cli: full, source });
        }
        path = [];
        return {
          lines: [out('Dangerous! Reset anyway? [y/N]: y', 'muted'), out('system configuration will be reset', 'warn')],
          reboot: true,
        };
      default:
        throw new cfg.RosError(`bad command name ${cmd}`);
    }
  }

  // -------------------------------------------------------------------------
  // ping
  // -------------------------------------------------------------------------
  function doPing(args) {
    const { kv } = parseArgs(args, PING_ARGS, 'address');
    if (!kv.address) return { lines: [out('failure: address not specified', 'err')] };
    const count = Math.min(Math.max(Number(kv.count) || 4, 1), 10);
    const size = Number(kv.size) || 56;
    let target = kv.address;
    const head = out('  SEQ HOST                                     SIZE TTL TIME  STATUS', 'head');
    if (!isIp(target)) {
      const r = resolveName(st(), st().__dev || 'router', target);
      if (!r.ok) {
        return { lines: [out(`invalid value for argument address:`, 'err'), out(`    ${r.reason}`, 'hint')] };
      }
      target = r.ip;
    }
    const res = reach(st(), st().__dev || 'router', target);
    const stream = [];
    let recv = 0;
    const times = [];
    for (let s = 0; s < count; s++) {
      if (res.ok) {
        const t = latency(res, s);
        times.push(t);
        recv++;
        const ttl = res.internet ? 117 : 64;
        stream.push(out(`  ${padL(s, 3)} ${pad(target, 40)} ${padL(size, 4)} ${padL(ttl, 3)} ${pad(t + 'ms', 5)}`));
      } else {
        const status = res.code === 'noroute' ? 'no route to host' : 'timeout';
        stream.push(out(`  ${padL(s, 3)} ${pad(target, 40)} ${padL('', 4)} ${padL('', 3)} ${pad('', 5)} ${status}`, 'warn'));
      }
    }
    const loss = Math.round(((count - recv) / count) * 100);
    let summary = `    sent=${count} received=${recv} packet-loss=${loss}%`;
    if (times.length) {
      const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
      summary += ` min-rtt=${Math.min(...times)}ms avg-rtt=${avg}ms max-rtt=${Math.max(...times)}ms`;
    }
    stream.push(out(summary, res.ok ? 'ok' : 'warn'));
    if (!res.ok) stream.push(out(`    # ${res.reason}`, 'hint'));
    return { lines: [head], stream, delay: 350 };
  }

  // -------------------------------------------------------------------------
  // export
  // -------------------------------------------------------------------------
  function doExport(curPath) {
    const text = exportConfig(st(), curPath.join(' '));
    return text.split('\n').map((l) => out(l, l.startsWith('#') ? 'muted' : l.startsWith('/') ? 'menu' : undefined));
  }

  function doExportCmd(curPath, args) {
    const { kv } = parseArgs(args, ['file', 'compact', 'verbose', 'hide-sensitive', 'terse']);
    if (!kv.file) return { lines: doExport(curPath) };
    const name = kv.file.replace(/\.rsc$/, '') + '.rsc';
    if (readOnly) throw new cfg.RosError('failure: not enough permissions (9)');
    const content = exportConfig(st(), curPath.join(' ')) + '\n';
    store.update((d) => cfg.saveFile(d, { name, type: 'script', content }), { cli: `/export file=${kv.file}`, source });
    return { lines: [], changed: true };
  }

  function doImport(args) {
    const { kv } = parseArgs(args, ['file-name', 'verbose'], 'file-name');
    const name = kv['file-name'];
    if (!name) throw new cfg.RosError('failure: file-name not specified');
    const f = (st().files || []).find((x) => x.name === name || x.name === `${name}.rsc`);
    if (!f) throw new cfg.RosError('failure: no such file');
    if (f.type !== 'script') throw new cfg.RosError('failure: file is not a script (gunakan /system backup load untuk .backup)');
    const saved = path;
    path = [];
    const lines = f.content.split('\n');
    try {
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i].trim();
        if (!l || l.startsWith('#')) continue;
        const r = exec(l);
        const err = r.lines.find((x) => x.cls === 'err');
        if (err) {
          return { lines: [out(`${err.text} (line ${i + 1} column 1)`, 'err'), out(`Script Error: import dihentikan di baris ${i + 1}: ${l}`, 'err')], changed: true };
        }
      }
    } finally {
      path = saved;
    }
    store.update((d) => {
      d.events.restores.push({ at: Date.now(), file: f.name, type: 'import' });
    }, { cli: `/import file-name=${f.name}`, source });
    return { lines: [out(''), out('Script file loaded and executed successfully', 'ok')], changed: true };
  }

  // -------------------------------------------------------------------------
  // help & tab completion
  // -------------------------------------------------------------------------
  function helpFor(p) {
    const node = menuAt(p) || TREE;
    const lines = [];
    const subs = submenus(node);
    if (subs.length) lines.push(out(`Menu: ${subs.join('  ')}`, 'menu'));
    const cmds = [...(node._cmds || []), ...(p.length ? [] : GLOBAL_CMDS)];
    if (cmds.length) lines.push(out(`Perintah: ${cmds.join('  ')}`));
    lines.push(out(`Tips: ".." naik satu menu, "/" ke root, Tab untuk melengkapi, ↑/↓ riwayat.`, 'muted'));
    return lines;
  }

  function complete(line) {
    const endsSpace = /\s$/.test(line);
    const tokens = tokenize(line);
    const partial = endsSpace ? '' : tokens.pop() ?? '';
    let curPath = [...path];
    let rest = [...tokens];
    if (rest[0]?.startsWith('/')) {
      curPath = [];
      rest[0] = rest[0].slice(1);
      if (!rest[0]) rest.shift();
    }
    let partialAbs = false;
    let p = partial;
    if (!tokens.length && p.startsWith('/')) {
      curPath = [];
      p = p.slice(1);
      partialAbs = true;
    }
    let cmd = null;
    for (const t of rest) {
      const node = menuAt(curPath);
      if (!cmd && node && submenus(node).includes(t)) curPath.push(t);
      else if (!cmd) cmd = t;
    }
    const node = menuAt(curPath) || TREE;
    let options;
    if (!cmd) {
      options = [...submenus(node), ...(node._cmds || []), ...(curPath.length === 0 ? GLOBAL_CMDS : ['ping'])];
    } else {
      const m = p.match(/^([a-z0-9-]+)=(.*)$/);
      if (m) {
        const key = m[1];
        let vals = [];
        if (['interface', 'out-interface', 'in-interface'].includes(key)) vals = curPath.join(' ') === 'interface vlan' ? ['ether1', 'ether2', 'ether3'] : cfg.routerInterfaceNames(st());
        else if (['disabled', 'allow-remote-requests', 'add-default-route', 'use-peer-dns'].includes(key)) vals = ['yes', 'no'];
        else if (key === 'chain') vals = curPath.join(' ') === 'ip firewall filter' ? ['input', 'forward', 'output'] : ['srcnat', 'dstnat'];
        else if (key === 'action') vals = curPath.join(' ') === 'ip firewall filter' ? ['accept', 'drop', 'reject', 'passthrough'] : ['masquerade', 'src-nat', 'dst-nat', 'accept'];
        else if (key === 'protocol') vals = ['icmp', 'tcp', 'udp'];
        else if (key === 'connection-state') vals = ['established,related', 'established', 'related', 'new', 'invalid'];
        else if (key === 'src-address-list' || key === 'dst-address-list') vals = [...new Set(st().router.addressLists.map((a) => a.list))];
        else if (key === 'address-pool') vals = ['static-only', 'none', ...st().router.pools.map((p) => p.name)];
        else if (key === 'profile') {
          const user = curPath.join(' ') === 'ip hotspot user';
          vals = (user ? st().router.hotspotUserProfiles : st().router.hotspotProfiles).map((p) => p.name);
        }
        options = vals.filter((v) => v.startsWith(m[2])).map((v) => `${key}=${v}`);
        return finish(options);
      }
      const args = cmd === 'ping' ? PING_ARGS : node._args?.[cmd] || [];
      options = args.filter((a) => a !== 'numbers').map((a) => `${a}=`);
    }
    options = options.filter((o) => o.startsWith(p));
    return finish(options);

    function finish(opts) {
      const base = endsSpace ? line : line.slice(0, line.length - partial.length);
      const prefix = partialAbs ? '/' : '';
      if (opts.length === 1) {
        const o = opts[0];
        return { line: base + prefix + o + (o.endsWith('=') ? '' : ' '), options: [] };
      }
      // Prefix bersama
      let common = opts[0] || '';
      for (const o of opts) while (!o.startsWith(common)) common = common.slice(0, -1);
      const newLine = common.length > p.length ? base + prefix + common : line;
      return { line: newLine, options: opts };
    }
  }

  return {
    prompt,
    exec,
    complete,
    get path() {
      return [...path];
    },
  };
}

// ---------------------------------------------------------------------------
// Export .rsc
// ---------------------------------------------------------------------------
export function exportConfig(s, section = '') {
  const lines = [];
  const now = new Date();
  if (!section) {
    lines.push(`# ${fmtDate(now)} ${now.toTimeString().slice(0, 8)} by RouterOZ ${ROS_VERSION.split(' ')[0]}`);
    lines.push('# software id = NL3D-0931');
    lines.push('#');
    lines.push('# model = RB931-2nD');
  }
  const want = (key) => !section || key === section || key.startsWith(section + ' ');
  const q = (v) => (/[\s;"]/.test(v) ? `"${v.replace(/"/g, '\\"')}"` : v);
  const r = s.router;

  if (want('interface')) {
    const ifs = cfg.ROUTER_INTERFACES.filter((i) => {
      const c = r.interfaces[i.name];
      const defDisabled = i.type === 'wlan';
      return c.comment !== i.comment || c.disabled !== defDisabled;
    });
    if (ifs.length) {
      lines.push('/interface ethernet');
      for (const i of ifs) {
        const c = r.interfaces[i.name];
        const parts = [];
        if (c.comment !== i.comment) parts.push(`comment=${q(c.comment)}`);
        if (c.disabled !== (i.type === 'wlan')) parts.push(`disabled=${c.disabled ? 'yes' : 'no'}`);
        lines.push(`set [ find default-name=${i.name} ] ${parts.join(' ')}`);
      }
    }
  }
  if (want('interface vlan') && (r.vlans || []).length) {
    lines.push('/interface vlan');
    for (const v of r.vlans) {
      lines.push(`add ${v.comment ? `comment=${q(v.comment)} ` : ''}${v.disabled ? 'disabled=yes ' : ''}interface=${v.interface} name=${q(v.name)} vlan-id=${v.vlanId}`);
    }
  }
  if (want('ip address') && r.addresses.length) {
    lines.push('/ip address');
    for (const a of r.addresses) {
      const net = a.address.split('/')[0].split('.');
      const pfx = Number(a.address.split('/')[1]);
      const c = (BigInt(net.reduce((x, y) => x * 256 + Number(y), 0)) >> BigInt(32 - pfx)) << BigInt(32 - pfx);
      const n = Number(c);
      const netTxt = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
      const parts = [`address=${a.address}`];
      if (a.comment) parts.push(`comment=${q(a.comment)}`);
      if (a.disabled) parts.push('disabled=yes');
      parts.push(`interface=${a.interface}`, `network=${netTxt}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('ip dhcp-client') && r.dhcpClients.length) {
    lines.push('/ip dhcp-client');
    for (const d of r.dhcpClients) {
      const parts = [];
      if (!d.addDefaultRoute) parts.push('add-default-route=no');
      if (d.comment) parts.push(`comment=${q(d.comment)}`);
      parts.push(`disabled=${d.disabled ? 'yes' : 'no'}`, `interface=${d.interface}`);
      if (!d.usePeerDns) parts.push('use-peer-dns=no');
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  const hsProfiles = r.hotspotProfiles.filter((p) => !p.default || p.dnsName || p.hotspotAddress);
  if (want('ip hotspot profile') && hsProfiles.length) {
    lines.push('/ip hotspot profile');
    for (const p of hsProfiles) {
      const parts = [];
      if (p.dnsName) parts.push(`dns-name=${p.dnsName}`);
      if (p.hotspotAddress) parts.push(`hotspot-address=${p.hotspotAddress}`);
      if (p.default) lines.push(`set [ find default=yes ] ${parts.join(' ')}`);
      else lines.push(`add ${[...parts, `name=${q(p.name)}`].join(' ')}`);
    }
  }
  const upProfiles = r.hotspotUserProfiles.filter((p) => !p.default || p.rateLimit || p.sharedUsers !== 1);
  if (want('ip hotspot user profile') && upProfiles.length) {
    lines.push('/ip hotspot user profile');
    for (const p of upProfiles) {
      const parts = [];
      if (p.rateLimit) parts.push(`rate-limit=${p.rateLimit}`);
      if (p.sharedUsers !== 1) parts.push(`shared-users=${p.sharedUsers}`);
      if (p.default) lines.push(`set [ find default=yes ] ${parts.join(' ')}`);
      else lines.push(`add ${[`name=${q(p.name)}`, ...parts].join(' ')}`);
    }
  }
  if (want('ip pool') && r.pools.length) {
    lines.push('/ip pool');
    for (const p of r.pools) lines.push(`add ${p.comment ? `comment=${q(p.comment)} ` : ''}name=${q(p.name)} ranges=${p.ranges}`);
  }
  if (want('ip dhcp-server') && r.dhcpServers.length) {
    lines.push('/ip dhcp-server');
    for (const d of r.dhcpServers) {
      const parts = [`address-pool=${q(d.addressPool)}`];
      if (d.comment) parts.push(`comment=${q(d.comment)}`);
      parts.push(`disabled=${d.disabled ? 'yes' : 'no'}`, `interface=${d.interface}`);
      if (d.leaseTime !== '10m') parts.push(`lease-time=${d.leaseTime}`);
      parts.push(`name=${q(d.name)}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('ip dhcp-server network') && r.dhcpNetworks.length) {
    lines.push('/ip dhcp-server network');
    for (const n of r.dhcpNetworks) {
      const parts = [`address=${n.address}`];
      if (n.comment) parts.push(`comment=${q(n.comment)}`);
      if (n.dnsServer) parts.push(`dns-server=${n.dnsServer}`);
      if (n.gateway) parts.push(`gateway=${n.gateway}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('ip hotspot') && r.hotspots.length) {
    lines.push('/ip hotspot');
    for (const h of r.hotspots) {
      lines.push(`add address-pool=${q(h.addressPool)} disabled=${h.disabled ? 'yes' : 'no'} interface=${h.interface} name=${q(h.name)} profile=${q(h.profile)}`);
    }
  }
  if (want('ip hotspot user') && r.hotspotUsers.length) {
    lines.push('/ip hotspot user');
    for (const u of r.hotspotUsers) {
      const parts = [];
      if (u.comment) parts.push(`comment=${q(u.comment)}`);
      if (u.disabled) parts.push('disabled=yes');
      parts.push(`name=${q(u.name)}`, `password=${q(u.password)}`);
      if (u.profile !== 'default') parts.push(`profile=${q(u.profile)}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('ip dns') && (r.dns.servers.length || r.dns.allowRemoteRequests)) {
    lines.push('/ip dns');
    const parts = [];
    if (r.dns.allowRemoteRequests) parts.push('allow-remote-requests=yes');
    if (r.dns.servers.length) parts.push(`servers=${r.dns.servers.join(',')}`);
    lines.push(`set ${parts.join(' ')}`);
  }
  if (want('ip firewall address-list') && r.addressLists.length) {
    lines.push('/ip firewall address-list');
    for (const a of r.addressLists) {
      lines.push(`add address=${a.address}${a.comment ? ` comment=${q(a.comment)}` : ''}${a.disabled ? ' disabled=yes' : ''} list=${q(a.list)}`);
    }
  }
  if (want('ip firewall filter') && r.filter.length) {
    lines.push('/ip firewall filter');
    for (const f of r.filter) {
      const parts = [`action=${f.action}`, `chain=${f.chain}`];
      if (f.comment) parts.push(`comment=${q(f.comment)}`);
      if (f.connectionState) parts.push(`connection-state=${f.connectionState}`);
      if (f.disabled) parts.push('disabled=yes');
      if (f.dstAddress) parts.push(`dst-address=${f.dstAddress}`);
      if (f.dstAddressList) parts.push(`dst-address-list=${q(f.dstAddressList)}`);
      if (f.dstPort) parts.push(`dst-port=${f.dstPort}`);
      if (f.inInterface) parts.push(`in-interface=${f.inInterface}`);
      if (f.outInterface) parts.push(`out-interface=${f.outInterface}`);
      if (f.protocol) parts.push(`protocol=${f.protocol}`);
      if (f.srcAddress) parts.push(`src-address=${f.srcAddress}`);
      if (f.srcAddressList) parts.push(`src-address-list=${q(f.srcAddressList)}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('ip firewall nat') && r.nat.length) {
    lines.push('/ip firewall nat');
    for (const n of r.nat) {
      const parts = [`action=${n.action}`, `chain=${n.chain}`];
      if (n.comment) parts.push(`comment=${q(n.comment)}`);
      if (n.disabled) parts.push('disabled=yes');
      if (n.inInterface) parts.push(`in-interface=${n.inInterface}`);
      if (n.outInterface) parts.push(`out-interface=${n.outInterface}`);
      if (n.srcAddress) parts.push(`src-address=${n.srcAddress}`);
      if (n.toAddresses) parts.push(`to-addresses=${n.toAddresses}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('ip route') && r.routes.length) {
    lines.push('/ip route');
    for (const rt of r.routes) {
      const parts = [];
      if (rt.comment) parts.push(`comment=${q(rt.comment)}`);
      if (rt.disabled) parts.push('disabled=yes');
      parts.push(`distance=${rt.distance}`);
      if (rt.dstAddress !== '0.0.0.0/0') parts.push(`dst-address=${rt.dstAddress}`);
      parts.push(`gateway=${rt.gateway}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  const defSv = cfg.defaultServices();
  const svChanged = (r.services || []).filter((sv) => {
    const d = defSv.find((x) => x.name === sv.name);
    return d && (d.disabled !== sv.disabled || d.port !== sv.port || sv.address);
  });
  if (want('ip service') && svChanged.length) {
    lines.push('/ip service');
    for (const sv of svChanged) {
      const d = defSv.find((x) => x.name === sv.name);
      const parts = [];
      if (sv.address) parts.push(`address=${sv.address}`);
      if (d.disabled !== sv.disabled) parts.push(`disabled=${sv.disabled ? 'yes' : 'no'}`);
      if (d.port !== sv.port) parts.push(`port=${sv.port}`);
      lines.push(`set ${sv.name} ${parts.join(' ')}`);
    }
  }
  if (want('queue simple') && r.queues.length) {
    lines.push('/queue simple');
    for (const qq of r.queues) {
      const parts = [];
      if (qq.comment) parts.push(`comment=${q(qq.comment)}`);
      if (qq.disabled) parts.push('disabled=yes');
      if (qq.limitAt !== '0/0') parts.push(`limit-at=${qq.limitAt}`);
      parts.push(`max-limit=${qq.maxLimit}`, `name=${q(qq.name)}`, `target=${qq.target}`);
      lines.push(`add ${parts.join(' ')}`);
    }
  }
  if (want('system identity') && r.identity !== 'MikroTek') {
    lines.push('/system identity');
    lines.push(`set name=${q(r.identity)}`);
  }
  return lines.join('\n');
}

function fmtDate(d) {
  const m = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'][d.getMonth()];
  return `${m}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;
}

function fmtUptime(sec) {
  const w = Math.floor(sec / 604800);
  const dd = Math.floor((sec % 604800) / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${w ? w + 'w' : ''}${dd ? dd + 'd' : ''}${h ? h + 'h' : ''}${m}m${s}s`;
}

function describeFilter(r) {
  const parts = [`chain=${r.chain}`, `action=${r.action}`];
  if (r.connectionState) parts.push(`connection-state=${r.connectionState}`);
  if (r.protocol) parts.push(`protocol=${r.protocol}`);
  if (r.srcAddress) parts.push(`src-address=${r.srcAddress}`);
  if (r.dstAddress) parts.push(`dst-address=${r.dstAddress}`);
  if (r.srcAddressList) parts.push(`src-address-list=${r.srcAddressList}`);
  if (r.dstAddressList) parts.push(`dst-address-list=${r.dstAddressList}`);
  if (r.inInterface) parts.push(`in-interface=${r.inInterface}`);
  if (r.outInterface) parts.push(`out-interface=${r.outInterface}`);
  if (r.dstPort) parts.push(`dst-port=${r.dstPort}`);
  return parts.join(' ');
}
