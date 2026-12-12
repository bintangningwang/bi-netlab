// Model data lab: perangkat, kabel, konfigurasi router & PC, serta operasi
// yang dipakai bersama oleh CLI, WinBocks/WebFiq, dan panel PC.
// Semua operasi bekerja pada objek state biasa (tanpa DOM) supaya bisa diuji di Node.

import { parseCidr, isIp, maskToPrefix, ipToInt } from './ip.js';

export class RosError extends Error {}

// ---------------------------------------------------------------------------
// Katalog perangkat
// ---------------------------------------------------------------------------
/**
 * Titik sambung FTTH (demarkasi ISP Telkon di luar rumah).
 * Disiapkan untuk dihubungkan ke simulasi jaringan FTTH: ODP di tiang → drop cable → roset FO → ONT.
 */
export const FTTH = {
  isp: 'Telkon',
  odp: 'ODP-TLK-FA/01',
  odpPort: 3,
  dropCableM: 85,
  onuSn: 'HWTC8245A1B2',
  rxPowerDbm: -19.6,
};

export const DEVICES = {
  internet: { label: 'Internet (ISP Telkon · ODP luar rumah)', kind: 'cloud', ports: ['fiber'] },
  ont: {
    label: 'ONT HuaWay EchoLive HG8245',
    kind: 'ont',
    ports: ['PON', 'LAN1', 'LAN2', 'LAN3', 'LAN4'],
    switchPorts: ['LAN1', 'LAN2', 'LAN3', 'LAN4'],
  },
  router: {
    label: 'MikroTek hAPi mini (RB931-2nD)',
    kind: 'router',
    ports: ['ether1', 'ether2', 'ether3'],
  },
  ap: {
    label: 'TePe-Link TL-WR840 (mode AP)',
    kind: 'switch',
    ports: ['WAN', 'LAN1', 'LAN2', 'LAN3', 'LAN4'],
    switchPorts: ['WAN', 'LAN1', 'LAN2', 'LAN3', 'LAN4'],
  },
  pc1: { label: 'Laptop AZUS TUFF · PC1', kind: 'pc', ports: ['eth0'] },
  pc2: { label: 'Laptop AZUS TUFF · PC2', kind: 'pc', ports: ['eth0'] },
  lhgA: { label: 'LHG Lima Gedung A (PoE)', kind: 'lhg', ports: ['ether1'] },
  lhgB: { label: 'LHG Lima Gedung B (PoE)', kind: 'lhg', ports: ['ether1'] },
  pc3: { label: 'Laptop PC3 (Gedung B)', kind: 'pc', ports: ['eth0'] },
  r2: { label: 'MikroTek hAPi mini R2 (Gedung C)', kind: 'router', ports: ['ether1', 'ether2', 'ether3'] },
  pc4: { label: 'Laptop PC4 (Gedung C)', kind: 'pc', ports: ['eth0'] },
  sw: { label: 'TePe-Link TL-SG108M (switch managed)', kind: 'mswitch', ports: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'] },
};

// Fakta tetap untuk ONT (mode router bawaan ISP): LAN 192.168.100.1/24 + DHCP.
export const ONT = {
  lanIp: '192.168.100.1',
  prefix: 24,
  publicIp: '36.85.20.117',
  dns: '192.168.100.1',
};
export const AP = { ip: '192.168.0.1', prefix: 24 };

export const ROUTER_INTERFACES = [
  { name: 'ether1', type: 'ether', mac: 'CC:2D:E0:9A:10:01', comment: '' },
  { name: 'ether2', type: 'ether', mac: 'CC:2D:E0:9A:10:02', comment: '' },
  { name: 'ether3', type: 'ether', mac: 'CC:2D:E0:9A:10:03', comment: '' },
  { name: 'wlan1', type: 'wlan', mac: 'CC:2D:E0:9A:10:04', comment: '' },
];

export const PC_MACS = { pc1: '04:42:1A:84:45:E6', pc2: '04:42:1A:84:45:E7', pc3: '04:42:1A:84:45:E8', pc4: '04:42:1A:84:45:E9' };

export const CABLE_COLORS = {
  biru: '#2f7de1',
  kuning: '#e8b923',
  hijau: '#2fa84f',
  merah: '#d64545',
  abu: '#9aa3ad',
};

export const portId = (dev, port) => `${dev}:${port}`;
export const splitPort = (id) => {
  const i = id.indexOf(':');
  return [id.slice(0, i), id.slice(i + 1)];
};

export function portLabel(id) {
  const [dev, port] = splitPort(id);
  const short = { internet: 'ISP', ont: 'ONT', router: 'hAPi', ap: 'AP', pc1: 'PC1', pc2: 'PC2', pc3: 'PC3', lhgA: 'LHG-A', lhgB: 'LHG-B', r2: 'R2', pc4: 'PC4', sw: 'SW' };
  return `${short[dev] || dev} ${port}`;
}

// ---------------------------------------------------------------------------
// State awal
// ---------------------------------------------------------------------------
export function createInitialState() {
  const st = baseState();
  st.r2 = { ...baseState().router, identity: 'R2-GedungC' };
  return st;
}

function baseState() {
  return {
    version: 1,
    seq: 1,
    bootedAt: Date.now(),
    cables: [
      // Serat optik dari ISP ke ONT sudah terpasang oleh teknisi (tidak bisa dicabut).
      { id: 'fiber', a: 'internet:fiber', b: 'ont:PON', color: '#f2f2f2', fixed: true, fiber: true },
    ],
    router: {
      identity: 'MikroTek',
      password: '',
      interfaces: Object.fromEntries(
        ROUTER_INTERFACES.map((i) => [i.name, { disabled: i.type === 'wlan', comment: i.comment }])
      ),
      addresses: [],
      dhcpClients: [],
      dns: { servers: [], allowRemoteRequests: false },
      routes: [],
      nat: [],
      pools: [],
      dhcpServers: [],
      dhcpNetworks: [],
      hotspots: [],
      hotspotProfiles: [{ id: '*HP0', name: 'default', dnsName: '', hotspotAddress: '', loginBy: 'cookie,http-chap', default: true }],
      hotspotUsers: [],
      hotspotUserProfiles: [{ id: '*UP0', name: 'default', rateLimit: '', sharedUsers: 1, default: true }],
      filter: [],
      addressLists: [],
      queues: [],
      vlans: [],
      users: [{ id: '*U0', name: 'admin', group: 'full', password: '', address: '', comment: 'system default user', disabled: false }],
      services: defaultServices(),
    },
    files: [
      { name: 'skins', type: 'directory', created: Date.now() },
      { name: 'pub', type: 'directory', created: Date.now() },
    ],
    events: { resets: [], restores: [] },
    hotspotSessions: {},
    moduleId: 'm01',
    pcs: {
      pc1: { mode: 'static', ip: '', mask: '255.255.255.0', gateway: '', dns: '' },
      pc2: { mode: 'static', ip: '', mask: '255.255.255.0', gateway: '', dns: '' },
      pc3: { mode: 'static', ip: '', mask: '255.255.255.0', gateway: '', dns: '' },
      pc4: { mode: 'static', ip: '', mask: '255.255.255.0', gateway: '', dns: '' },
    },
    lhg: { lhgA: defaultLhg('LHG5-GedungA', 40), lhgB: defaultLhg('LHG5-GedungB', 300) },
    sw: defaultSwitch(),
    cliLog: [],
  };
}

const nextId = (st) => `*${(st.seq++).toString(16).toUpperCase()}`;

// ---------------------------------------------------------------------------
// Validasi bersama
// ---------------------------------------------------------------------------
/** Nama interface router: fisik + VLAN (bila `st` diberikan). */
export function routerInterfaceNames(st) {
  return [...ROUTER_INTERFACES.map((i) => i.name), ...((st && st.router?.vlans) || []).map((v) => v.name)];
}

function requireInterface(st, name) {
  if (!name) throw new RosError('failure: interface not specified');
  if (!routerInterfaceNames(st).includes(name)) {
    throw new RosError(`input does not match any value of interface`);
  }
}

function yesNo(v, field) {
  if (v === undefined) return undefined;
  if (typeof v === 'boolean') return v;
  const s = String(v).toLowerCase();
  if (['yes', 'true'].includes(s)) return true;
  if (['no', 'false'].includes(s)) return false;
  throw new RosError(`invalid value for argument ${field}`);
}

// ---------------------------------------------------------------------------
// Kabel
// ---------------------------------------------------------------------------
export function cableAt(st, port) {
  return st.cables.find((c) => c.a === port || c.b === port) || null;
}

export function connectCable(st, a, b, color = CABLE_COLORS.biru) {
  if (!a || !b) throw new RosError('Pilih dua port.');
  if (a === b) throw new RosError('Port asal dan tujuan sama.');
  const [da] = splitPort(a);
  const [db] = splitPort(b);
  if (da === db) throw new RosError('Dua port pada perangkat yang sama tidak boleh disambung (akan loop).');
  for (const p of [a, b]) {
    const [d, n] = splitPort(p);
    if (!DEVICES[d] || !DEVICES[d].ports.includes(n)) throw new RosError(`Port ${p} tidak dikenal.`);
    if (d === 'internet' || n === 'PON') throw new RosError('Port PON/fiber khusus serat optik ISP.');
    if (cableAt(st, p)) throw new RosError(`Port ${portLabel(p)} sudah terpakai.`);
  }
  const cable = { id: nextId(st), a, b, color };
  st.cables.push(cable);
  return cable;
}

export function disconnectCable(st, id) {
  const c = st.cables.find((x) => x.id === id);
  if (!c) return;
  if (c.fixed) throw new RosError('Kabel fiber ISP tidak bisa dicabut.');
  st.cables = st.cables.filter((x) => x.id !== id);
}

export function disconnectAll(st) {
  st.cables = st.cables.filter((c) => c.fixed);
}

// ---------------------------------------------------------------------------
// /interface
// ---------------------------------------------------------------------------
export function setInterface(st, name, { disabled, comment } = {}) {
  requireInterface(st, name);
  const it = st.router.interfaces[name] || st.router.vlans.find((v) => v.name === name);
  const d = yesNo(disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
  if (comment !== undefined) it.comment = String(comment);
}

// ---------------------------------------------------------------------------
// /ip address
// ---------------------------------------------------------------------------
export function addAddress(st, { address, interface: iface, comment = '', disabled } = {}) {
  if (!address) throw new RosError('failure: address not specified');
  const c = parseCidr(address);
  if (!c) throw new RosError('invalid value for argument address');
  requireInterface(st, iface);
  const dup = st.router.addresses.find((a) => a.address === c.text && a.interface === iface);
  if (dup) throw new RosError('failure: already have such address');
  const item = {
    id: nextId(st),
    address: c.text,
    interface: iface,
    comment: String(comment),
    disabled: yesNo(disabled, 'disabled') ?? false,
  };
  st.router.addresses.push(item);
  return item;
}

export function setAddress(st, id, fields) {
  const it = st.router.addresses.find((a) => a.id === id);
  if (!it) throw new RosError('no such item');
  if (fields.address !== undefined) {
    const c = parseCidr(fields.address);
    if (!c) throw new RosError('invalid value for argument address');
    it.address = c.text;
  }
  if (fields.interface !== undefined) {
    requireInterface(st, fields.interface);
    it.interface = fields.interface;
  }
  if (fields.comment !== undefined) it.comment = String(fields.comment);
  const d = yesNo(fields.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
}

// ---------------------------------------------------------------------------
// /ip dhcp-client
// ---------------------------------------------------------------------------
export function addDhcpClient(st, args = {}) {
  requireInterface(st, args.interface);
  if (st.router.dhcpClients.some((d) => d.interface === args.interface)) {
    throw new RosError('failure: dhcp-client on that interface already exists');
  }
  const item = {
    id: nextId(st),
    interface: args.interface,
    disabled: yesNo(args.disabled, 'disabled') ?? true, // RouterOZ v6: default disabled=yes
    addDefaultRoute: yesNo(args['add-default-route'], 'add-default-route') ?? true,
    usePeerDns: yesNo(args['use-peer-dns'], 'use-peer-dns') ?? true,
    comment: String(args.comment ?? ''),
  };
  st.router.dhcpClients.push(item);
  return item;
}

export function setDhcpClient(st, id, args) {
  const it = st.router.dhcpClients.find((a) => a.id === id);
  if (!it) throw new RosError('no such item');
  if (args.interface !== undefined) {
    requireInterface(st, args.interface);
    it.interface = args.interface;
  }
  const map = { disabled: 'disabled', 'add-default-route': 'addDefaultRoute', 'use-peer-dns': 'usePeerDns' };
  for (const [k, prop] of Object.entries(map)) {
    const v = yesNo(args[k], k);
    if (v !== undefined) it[prop] = v;
  }
  if (args.comment !== undefined) it.comment = String(args.comment);
}

// ---------------------------------------------------------------------------
// /ip dns
// ---------------------------------------------------------------------------
export function setDns(st, args = {}) {
  if (args.servers !== undefined) {
    const list = String(args.servers)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of list) if (!isIp(s)) throw new RosError('invalid value for argument servers');
    st.router.dns.servers = list;
  }
  const v = yesNo(args['allow-remote-requests'], 'allow-remote-requests');
  if (v !== undefined) st.router.dns.allowRemoteRequests = v;
}

// ---------------------------------------------------------------------------
// /ip route
// ---------------------------------------------------------------------------
export function addRoute(st, args = {}) {
  const dst = parseCidr(args['dst-address'] ?? '0.0.0.0/0');
  if (!dst) throw new RosError('invalid value for argument dst-address');
  const gw = args.gateway;
  if (!gw) throw new RosError('failure: gateway not specified');
  if (!isIp(gw) && !routerInterfaceNames(st).includes(gw)) {
    throw new RosError('invalid value for argument gateway');
  }
  const distance = args.distance === undefined ? 1 : Number(args.distance);
  if (!Number.isInteger(distance) || distance < 1 || distance > 255) {
    throw new RosError('invalid value for argument distance');
  }
  const item = {
    id: nextId(st),
    dstAddress: `${intNet(dst)}/${dst.prefix}`,
    gateway: gw,
    distance,
    disabled: yesNo(args.disabled, 'disabled') ?? false,
    comment: String(args.comment ?? ''),
  };
  st.router.routes.push(item);
  return item;
}

function intNet(c) {
  const n = c.network;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function setRoute(st, id, args) {
  const it = st.router.routes.find((a) => a.id === id);
  if (!it) throw new RosError('no such item');
  if (args['dst-address'] !== undefined) {
    const d = parseCidr(args['dst-address']);
    if (!d) throw new RosError('invalid value for argument dst-address');
    it.dstAddress = `${intNet(d)}/${d.prefix}`;
  }
  if (args.gateway !== undefined) {
    if (!isIp(args.gateway) && !routerInterfaceNames(st).includes(args.gateway)) {
      throw new RosError('invalid value for argument gateway');
    }
    it.gateway = args.gateway;
  }
  if (args.distance !== undefined) it.distance = Number(args.distance) || 1;
  const v = yesNo(args.disabled, 'disabled');
  if (v !== undefined) it.disabled = v;
  if (args.comment !== undefined) it.comment = String(args.comment);
}

// ---------------------------------------------------------------------------
// /ip firewall nat
// ---------------------------------------------------------------------------
const NAT_ACTIONS = ['masquerade', 'src-nat', 'dst-nat', 'accept', 'return'];

export function addNat(st, args = {}) {
  const chain = args.chain;
  if (!chain) throw new RosError('failure: chain not specified');
  if (!['srcnat', 'dstnat'].includes(chain)) throw new RosError('invalid value for argument chain');
  const action = args.action ?? 'accept';
  if (!NAT_ACTIONS.includes(action)) throw new RosError('invalid value for argument action');
  if (args['out-interface']) requireInterface(st, args['out-interface']);
  if (args['in-interface']) requireInterface(st, args['in-interface']);
  if (args['src-address'] && !parseCidr(args['src-address'])) {
    throw new RosError('invalid value for argument src-address');
  }
  if (action === 'src-nat' && !isIp(args['to-addresses'] || '')) {
    throw new RosError('failure: to-addresses required for src-nat');
  }
  const item = {
    id: nextId(st),
    chain,
    action,
    outInterface: args['out-interface'] || '',
    inInterface: args['in-interface'] || '',
    srcAddress: args['src-address'] ? parseCidr(args['src-address']).text : '',
    toAddresses: args['to-addresses'] || '',
    disabled: yesNo(args.disabled, 'disabled') ?? false,
    comment: String(args.comment ?? ''),
  };
  st.router.nat.push(item);
  return item;
}

export function setNat(st, id, args) {
  const it = st.router.nat.find((a) => a.id === id);
  if (!it) throw new RosError('no such item');
  const map = {
    chain: 'chain',
    action: 'action',
    'out-interface': 'outInterface',
    'in-interface': 'inInterface',
    'src-address': 'srcAddress',
    'to-addresses': 'toAddresses',
    comment: 'comment',
  };
  for (const [k, prop] of Object.entries(map)) {
    if (args[k] === undefined) continue;
    if ((k === 'out-interface' || k === 'in-interface') && args[k]) requireInterface(st, args[k]);
    if (k === 'action' && !NAT_ACTIONS.includes(args[k])) throw new RosError('invalid value for argument action');
    it[prop] = String(args[k]);
  }
  const v = yesNo(args.disabled, 'disabled');
  if (v !== undefined) it.disabled = v;
}

// ---------------------------------------------------------------------------
// Operasi umum daftar
// ---------------------------------------------------------------------------
export const LISTS = {
  addresses: 'addresses',
  dhcpClients: 'dhcpClients',
  routes: 'routes',
  nat: 'nat',
  pools: 'pools',
  dhcpServers: 'dhcpServers',
  dhcpNetworks: 'dhcpNetworks',
  hotspots: 'hotspots',
  hotspotProfiles: 'hotspotProfiles',
  hotspotUsers: 'hotspotUsers',
  hotspotUserProfiles: 'hotspotUserProfiles',
  filter: 'filter',
  addressLists: 'addressLists',
  queues: 'queues',
  users: 'users',
  vlans: 'vlans',
};

/** Lengkapi state lama (dari localStorage) dengan field yang ditambahkan belakangan. */
export function normalizeState(st) {
  const fresh = createInitialState();
  for (const k of Object.keys(fresh.router)) if (st.router[k] === undefined) st.router[k] = fresh.router[k];
  if (!st.moduleId) st.moduleId = 'm01';
  if (!st.hotspotSessions) st.hotspotSessions = {};
  for (const k of Object.keys(fresh.pcs)) if (!st.pcs[k]) st.pcs[k] = fresh.pcs[k];
  if (!st.lhg) st.lhg = fresh.lhg;
  if (!st.files) st.files = fresh.files;
  if (!st.r2) st.r2 = fresh.r2;
  if (!st.sw) st.sw = fresh.sw;
  for (const k of Object.keys(fresh.r2)) if (st.r2[k] === undefined) st.r2[k] = fresh.r2[k];
  if (!st.events) st.events = fresh.events;
  // Versi lama menyimpan password admin di router.password
  if (st.router.password && st.router.users[0]?.name === 'admin' && !st.router.users[0].password) {
    st.router.users[0].password = st.router.password;
  }
  return st;
}

// ---------------------------------------------------------------------------
// /ip pool
// ---------------------------------------------------------------------------
/** Parse "a-b,c" menjadi [{from,to}] (integer). null bila tidak valid. */
export function parseRanges(text) {
  const out = [];
  for (const part of String(text || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const [a, b = a] = part.split('-').map((x) => x.trim());
    const from = ipToInt(a);
    const to = ipToInt(b);
    if (from === null || to === null || to < from) return null;
    out.push({ from, to });
  }
  return out.length ? out : null;
}

function uniqueName(list, prefix) {
  let i = 1;
  while (list.some((x) => x.name === `${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

export function addPool(st, args = {}) {
  if (!args.ranges) throw new RosError('failure: ranges not specified');
  if (!parseRanges(args.ranges)) throw new RosError('invalid value for argument ranges');
  const name = args.name || uniqueName(st.router.pools, 'pool');
  if (st.router.pools.some((p) => p.name === name)) throw new RosError('failure: pool with such name already exists');
  const item = { id: nextId(st), name, ranges: String(args.ranges).replace(/\s/g, ''), comment: String(args.comment ?? '') };
  st.router.pools.push(item);
  return item;
}

export function setPool(st, id, args) {
  const it = st.router.pools.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.ranges !== undefined) {
    if (!parseRanges(args.ranges)) throw new RosError('invalid value for argument ranges');
    it.ranges = String(args.ranges).replace(/\s/g, '');
  }
  if (args.name !== undefined) {
    const old = it.name;
    it.name = String(args.name);
    for (const srv of st.router.dhcpServers) if (srv.addressPool === old) srv.addressPool = it.name;
  }
  if (args.comment !== undefined) it.comment = String(args.comment);
}

// ---------------------------------------------------------------------------
// /ip dhcp-server
// ---------------------------------------------------------------------------
function checkPoolName(st, name) {
  if (name && name !== 'static-only' && !st.router.pools.some((p) => p.name === name)) {
    throw new RosError('input does not match any value of address-pool');
  }
}

function parseLeaseTime(v) {
  if (v === undefined) return undefined;
  if (!/^(\d+[wdhms])+$|^\d{1,2}:\d{2}:\d{2}$/.test(String(v))) throw new RosError('invalid value for argument lease-time');
  return String(v);
}

export function addDhcpServer(st, args = {}) {
  requireInterface(st, args.interface);
  if (st.router.dhcpServers.some((d) => d.interface === args.interface)) {
    throw new RosError('failure: there already is a dhcp server on this interface');
  }
  const name = args.name || uniqueName(st.router.dhcpServers, 'dhcp');
  if (st.router.dhcpServers.some((d) => d.name === name)) throw new RosError('failure: server with such name already exists');
  checkPoolName(st, args['address-pool']);
  const item = {
    id: nextId(st),
    name,
    interface: args.interface,
    addressPool: args['address-pool'] || 'static-only',
    leaseTime: parseLeaseTime(args['lease-time']) ?? '10m',
    disabled: yesNo(args.disabled, 'disabled') ?? true, // RouterOZ v6: default disabled=yes
    comment: String(args.comment ?? ''),
  };
  st.router.dhcpServers.push(item);
  return item;
}

export function setDhcpServer(st, id, args) {
  const it = st.router.dhcpServers.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.interface !== undefined) {
    requireInterface(st, args.interface);
    it.interface = args.interface;
  }
  if (args['address-pool'] !== undefined) {
    checkPoolName(st, args['address-pool']);
    it.addressPool = args['address-pool'];
  }
  if (args.name !== undefined) it.name = String(args.name);
  const lt = parseLeaseTime(args['lease-time']);
  if (lt) it.leaseTime = lt;
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
  if (args.comment !== undefined) it.comment = String(args.comment);
}

export function addDhcpNetwork(st, args = {}) {
  const c = parseCidr(args.address || '');
  if (!c) throw new RosError(args.address ? 'invalid value for argument address' : 'failure: address not specified');
  if (args.gateway && !isIp(args.gateway)) throw new RosError('invalid value for argument gateway');
  const dns = String(args['dns-server'] ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const d of dns) if (!isIp(d)) throw new RosError('invalid value for argument dns-server');
  const text = `${[c.network >>> 24, (c.network >>> 16) & 255, (c.network >>> 8) & 255, c.network & 255].join('.')}/${c.prefix}`;
  if (st.router.dhcpNetworks.some((n) => n.address === text)) throw new RosError('failure: network already exists');
  const item = { id: nextId(st), address: text, gateway: args.gateway || '', dnsServer: dns.join(','), comment: String(args.comment ?? '') };
  st.router.dhcpNetworks.push(item);
  return item;
}

export function setDhcpNetwork(st, id, args) {
  const it = st.router.dhcpNetworks.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.gateway !== undefined) {
    if (args.gateway && !isIp(args.gateway)) throw new RosError('invalid value for argument gateway');
    it.gateway = args.gateway;
  }
  if (args['dns-server'] !== undefined) {
    const dns = String(args['dns-server']).split(',').map((x) => x.trim()).filter(Boolean);
    for (const d of dns) if (!isIp(d)) throw new RosError('invalid value for argument dns-server');
    it.dnsServer = dns.join(',');
  }
  if (args.address !== undefined) {
    const c = parseCidr(args.address);
    if (!c) throw new RosError('invalid value for argument address');
    it.address = `${[c.network >>> 24, (c.network >>> 16) & 255, (c.network >>> 8) & 255, c.network & 255].join('.')}/${c.prefix}`;
  }
  if (args.comment !== undefined) it.comment = String(args.comment);
}

export function removeItem(st, list, id) {
  const arr = st.router[list];
  const it = arr.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (list === 'pools' && st.router.dhcpServers.some((d) => d.addressPool === it.name)) {
    throw new RosError('failure: pool is used by dhcp-server');
  }
  if (it.default) throw new RosError('failure: default entry can not be removed');
  if (list === 'hotspotProfiles' && st.router.hotspots.some((h) => h.profile === it.name)) {
    throw new RosError('failure: profile is used by hotspot server');
  }
  if (list === 'hotspotUserProfiles' && st.router.hotspotUsers.some((u) => u.profile === it.name)) {
    throw new RosError('failure: profile is used by user');
  }
  st.router[list] = arr.filter((x) => x.id !== id);
}

export function setDisabled(st, list, id, disabled) {
  const it = st.router[list].find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  it.disabled = disabled;
}

export function setIdentity(st, name) {
  if (!name || !String(name).trim()) throw new RosError('invalid value for argument name');
  st.router.identity = String(name).trim();
}

export function resetRouter(st) {
  const fresh = createInitialState().router;
  st.router = fresh;
  st.hotspotSessions = {};
  if (st.events) st.events.resets.push({ at: Date.now() });
}

// ---------------------------------------------------------------------------
// PC (Jendela 11)
// ---------------------------------------------------------------------------
export function setPcConfig(st, pc, cfg) {
  const p = st.pcs[pc];
  if (!p) throw new RosError('PC tidak dikenal');
  const mode = cfg.mode ?? p.mode;
  if (mode === 'static') {
    const ip = (cfg.ip ?? p.ip).trim();
    const mask = (cfg.mask ?? p.mask).trim();
    const gw = (cfg.gateway ?? p.gateway).trim();
    const dns = (cfg.dns ?? p.dns).trim();
    if (ip && !isIp(ip)) throw new RosError('Alamat IP tidak valid.');
    if (mask && maskToPrefix(mask) === null) throw new RosError('Subnet mask tidak valid.');
    if (gw && !isIp(gw)) throw new RosError('Default gateway tidak valid.');
    for (const d of dns.split(',').map((s) => s.trim()).filter(Boolean)) {
      if (!isIp(d)) throw new RosError('Alamat DNS tidak valid.');
    }
    Object.assign(p, { mode, ip, mask, gateway: gw, dns });
  } else {
    p.mode = 'dhcp';
  }
}

// ---------------------------------------------------------------------------
// /ip hotspot
// ---------------------------------------------------------------------------
const RATE_RE = /^\d+[kKM]?(\/\d+[kKM]?)?$/;

/** "1M/2M" → { up: bps, down: bps } (rx/tx dari sisi router: rx = upload klien). */
export function parseRate(text) {
  if (!text) return null;
  if (!RATE_RE.test(text)) return null;
  const conv = (v) => {
    const m = v.match(/^(\d+)([kKM]?)$/);
    const mult = { '': 1, k: 1e3, K: 1e3, M: 1e6 }[m[2]];
    return Number(m[1]) * mult;
  };
  const [rx, tx = rx] = text.split('/');
  return { up: conv(rx), down: conv(tx) };
}

function findByName(list, name, what) {
  const it = list.find((x) => x.name === name);
  if (!it) throw new RosError(`input does not match any value of ${what}`);
  return it;
}

export function addHotspotProfile(st, args = {}) {
  const r = st.router;
  const name = args.name || uniqueName(r.hotspotProfiles, 'hsprof');
  if (r.hotspotProfiles.some((p) => p.name === name)) throw new RosError('failure: profile with such name already exists');
  if (args['hotspot-address'] && !isIp(args['hotspot-address'])) throw new RosError('invalid value for argument hotspot-address');
  if (args['dns-name'] && !/^[a-z0-9.-]+$/i.test(args['dns-name'])) throw new RosError('invalid value for argument dns-name');
  const item = {
    id: nextId(st),
    name,
    dnsName: args['dns-name'] || '',
    hotspotAddress: args['hotspot-address'] || '',
    loginBy: args['login-by'] || 'cookie,http-chap',
  };
  r.hotspotProfiles.push(item);
  return item;
}

export function setHotspotProfile(st, id, args) {
  const it = st.router.hotspotProfiles.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args['hotspot-address'] !== undefined) {
    if (args['hotspot-address'] && !isIp(args['hotspot-address'])) throw new RosError('invalid value for argument hotspot-address');
    it.hotspotAddress = args['hotspot-address'];
  }
  if (args['dns-name'] !== undefined) {
    if (args['dns-name'] && !/^[a-z0-9.-]+$/i.test(args['dns-name'])) throw new RosError('invalid value for argument dns-name');
    it.dnsName = args['dns-name'];
  }
  if (args['login-by'] !== undefined) it.loginBy = args['login-by'];
  if (args.name !== undefined && !it.default) it.name = args.name;
}

export function addHotspot(st, args = {}) {
  const r = st.router;
  requireInterface(st, args.interface);
  if (r.hotspots.some((h) => h.interface === args.interface)) throw new RosError('failure: already have hotspot server on that interface');
  const name = args.name || uniqueName(r.hotspots, 'hotspot');
  if (r.hotspots.some((h) => h.name === name)) throw new RosError('failure: server with such name already exists');
  const profile = args.profile || 'default';
  findByName(r.hotspotProfiles, profile, 'profile');
  if (args['address-pool'] && args['address-pool'] !== 'none') findByName(r.pools, args['address-pool'], 'address-pool');
  const item = {
    id: nextId(st),
    name,
    interface: args.interface,
    addressPool: args['address-pool'] || 'none',
    profile,
    disabled: yesNo(args.disabled, 'disabled') ?? true, // RouterOZ v6: default disabled=yes
  };
  r.hotspots.push(item);
  return item;
}

export function setHotspot(st, id, args) {
  const r = st.router;
  const it = r.hotspots.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.interface !== undefined) {
    requireInterface(st, args.interface);
    it.interface = args.interface;
  }
  if (args.profile !== undefined) {
    findByName(r.hotspotProfiles, args.profile, 'profile');
    it.profile = args.profile;
  }
  if (args['address-pool'] !== undefined) {
    if (args['address-pool'] !== 'none') findByName(r.pools, args['address-pool'], 'address-pool');
    it.addressPool = args['address-pool'];
  }
  if (args.name !== undefined) it.name = args.name;
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
}

export function addHotspotUserProfile(st, args = {}) {
  const r = st.router;
  const name = args.name || uniqueName(r.hotspotUserProfiles, 'uprof');
  if (r.hotspotUserProfiles.some((p) => p.name === name)) throw new RosError('failure: profile with such name already exists');
  if (args['rate-limit'] && !parseRate(args['rate-limit'])) throw new RosError('invalid value for argument rate-limit');
  const shared = args['shared-users'] === undefined ? 1 : Number(args['shared-users']);
  if (!Number.isInteger(shared) || shared < 1) throw new RosError('invalid value for argument shared-users');
  const item = { id: nextId(st), name, rateLimit: args['rate-limit'] || '', sharedUsers: shared };
  r.hotspotUserProfiles.push(item);
  return item;
}

export function setHotspotUserProfile(st, id, args) {
  const it = st.router.hotspotUserProfiles.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args['rate-limit'] !== undefined) {
    if (args['rate-limit'] && !parseRate(args['rate-limit'])) throw new RosError('invalid value for argument rate-limit');
    it.rateLimit = args['rate-limit'];
  }
  if (args['shared-users'] !== undefined) {
    const n = Number(args['shared-users']);
    if (!Number.isInteger(n) || n < 1) throw new RosError('invalid value for argument shared-users');
    it.sharedUsers = n;
  }
  if (args.name !== undefined && !it.default) {
    const old = it.name;
    it.name = args.name;
    for (const u of st.router.hotspotUsers) if (u.profile === old) u.profile = it.name;
  }
}

export function addHotspotUser(st, args = {}) {
  const r = st.router;
  if (!args.name) throw new RosError('failure: name not specified');
  if (r.hotspotUsers.some((u) => u.name === args.name)) throw new RosError('failure: user with the same name already exists');
  const profile = args.profile || 'default';
  findByName(r.hotspotUserProfiles, profile, 'profile');
  const item = {
    id: nextId(st),
    name: String(args.name),
    password: String(args.password ?? ''),
    profile,
    disabled: yesNo(args.disabled, 'disabled') ?? false,
    comment: String(args.comment ?? ''),
  };
  r.hotspotUsers.push(item);
  return item;
}

export function setHotspotUser(st, id, args) {
  const it = st.router.hotspotUsers.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.profile !== undefined) {
    findByName(st.router.hotspotUserProfiles, args.profile, 'profile');
    it.profile = args.profile;
  }
  if (args.password !== undefined) it.password = String(args.password);
  if (args.name !== undefined) it.name = String(args.name);
  if (args.comment !== undefined) it.comment = String(args.comment);
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
}

export function hotspotLogout(st, pc) {
  delete st.hotspotSessions[pc];
}

// ---------------------------------------------------------------------------
// Urutan rule: place-before & move
// ---------------------------------------------------------------------------
function insertAt(arr, item, placeBefore) {
  if (placeBefore === undefined || placeBefore === '') {
    arr.push(item);
    return;
  }
  const idx = typeof placeBefore === 'number' ? placeBefore : arr.findIndex((x) => x.id === placeBefore);
  if (idx < 0 || idx > arr.length) throw new RosError('invalid value for argument place-before');
  arr.splice(idx, 0, item);
}

/** Pindahkan item `ids` ke sebelum posisi `destination` (indeks lama); tanpa destination = ke paling bawah. */
export function moveItems(st, list, ids, destination) {
  const arr = st.router[list];
  const moving = arr.filter((x) => ids.includes(x.id));
  if (!moving.length) throw new RosError('no such item');
  const anchor = destination === undefined || destination >= arr.length ? null : arr[destination];
  const rest = arr.filter((x) => !ids.includes(x.id));
  let pos = anchor ? rest.indexOf(anchor) : rest.length;
  if (anchor && ids.includes(anchor.id)) pos = Math.min(destination, rest.length);
  rest.splice(pos, 0, ...moving);
  st.router[list] = rest;
}

// ---------------------------------------------------------------------------
// /ip firewall filter & address-list
// ---------------------------------------------------------------------------
const FILTER_ACTIONS = ['accept', 'drop', 'reject', 'passthrough'];
const PROTOCOLS = ['icmp', 'tcp', 'udp'];
const CONN_STATES = ['established', 'related', 'new', 'invalid', 'untracked'];

function checkAddr(v, field) {
  if (!v) return '';
  const neg = v.startsWith('!');
  const c = parseCidr(neg ? v.slice(1) : v);
  if (!c) throw new RosError(`invalid value for argument ${field}`);
  return (neg ? '!' : '') + c.text.replace(/\/32$/, '');
}

function checkPorts(v) {
  if (!v) return '';
  for (const part of String(v).split(',')) {
    const [a, b = a] = part.split('-').map(Number);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 65535 || b < a) throw new RosError('invalid value for argument dst-port');
  }
  return String(v);
}

function filterFields(st, args, base = {}) {
  const out = { ...base };
  const set = (k, prop, fn = (x) => x) => {
    if (args[k] !== undefined) out[prop] = fn(args[k]);
  };
  set('chain', 'chain', (v) => {
    if (!['input', 'forward', 'output'].includes(v)) throw new RosError('invalid value for argument chain');
    return v;
  });
  set('action', 'action', (v) => {
    if (!FILTER_ACTIONS.includes(v)) throw new RosError('invalid value for argument action');
    return v;
  });
  set('protocol', 'protocol', (v) => {
    if (v && !PROTOCOLS.includes(v)) throw new RosError('invalid value for argument protocol');
    return v;
  });
  set('src-address', 'srcAddress', (v) => checkAddr(v, 'src-address'));
  set('dst-address', 'dstAddress', (v) => checkAddr(v, 'dst-address'));
  set('dst-port', 'dstPort', checkPorts);
  set('in-interface', 'inInterface', (v) => {
    if (v) requireInterface(st, v);
    return v;
  });
  set('out-interface', 'outInterface', (v) => {
    if (v) requireInterface(st, v);
    return v;
  });
  set('connection-state', 'connectionState', (v) => {
    const parts = String(v).split(',').filter(Boolean);
    for (const p of parts) if (!CONN_STATES.includes(p)) throw new RosError('invalid value for argument connection-state');
    return parts.join(',');
  });
  set('src-address-list', 'srcAddressList', String);
  set('dst-address-list', 'dstAddressList', String);
  set('comment', 'comment', String);
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) out.disabled = d;
  if (out.dstPort && !['tcp', 'udp'].includes(out.protocol)) {
    throw new RosError('failure: dst-port can be used only with protocol=tcp or protocol=udp');
  }
  return out;
}

export function addFilter(st, args = {}) {
  if (!args.chain) throw new RosError('failure: chain not specified');
  const item = filterFields(st, args, {
    id: nextId(st),
    chain: '',
    action: 'accept',
    protocol: '',
    srcAddress: '',
    dstAddress: '',
    dstPort: '',
    inInterface: '',
    outInterface: '',
    connectionState: '',
    srcAddressList: '',
    dstAddressList: '',
    comment: '',
    disabled: false,
  });
  insertAt(st.router.filter, item, placeBeforeIndex(args));
  return item;
}

function placeBeforeIndex(args) {
  if (args['place-before'] === undefined) return undefined;
  const n = Number(args['place-before']);
  if (!Number.isInteger(n) || n < 0) throw new RosError('invalid value for argument place-before');
  return n;
}

export function setFilter(st, id, args) {
  const i = st.router.filter.findIndex((x) => x.id === id);
  if (i < 0) throw new RosError('no such item');
  st.router.filter[i] = filterFields(st, args, st.router.filter[i]);
}

/** Domain (mis. detik.com) juga boleh — seperti RouterOZ 6.4x yang me-resolve nama domain. */
export function addAddressList(st, args = {}) {
  if (!args.list) throw new RosError('failure: list not specified');
  const a = String(args.address || '').trim();
  if (!a) throw new RosError('failure: address not specified');
  const isDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(a) && !isIp(a);
  if (!isDomain && !parseCidr(a)) throw new RosError('invalid value for argument address');
  if (st.router.addressLists.some((x) => x.list === args.list && x.address === a)) throw new RosError('failure: already have such entry');
  const item = { id: nextId(st), list: String(args.list), address: a, comment: String(args.comment ?? ''), disabled: yesNo(args.disabled, 'disabled') ?? false };
  st.router.addressLists.push(item);
  return item;
}

export function setAddressList(st, id, args) {
  const it = st.router.addressLists.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.list !== undefined) it.list = String(args.list);
  if (args.address !== undefined) it.address = String(args.address);
  if (args.comment !== undefined) it.comment = String(args.comment);
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
}

// ---------------------------------------------------------------------------
// /queue simple
// ---------------------------------------------------------------------------
function checkTarget(st, v) {
  const parts = String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (!parts.length) throw new RosError('failure: target not specified');
  for (const p of parts) if (!routerInterfaceNames(st).includes(p) && !parseCidr(p)) throw new RosError('invalid value for argument target');
  return parts.map((p) => (parseCidr(p) && !p.includes('/') ? `${p}/32` : p)).join(',');
}

function checkLimit(v, field) {
  if (!v) return '';
  if (!/^\d+[kKM]?\/\d+[kKM]?$/.test(v)) throw new RosError(`invalid value for argument ${field}`);
  return v;
}

export function addQueue(st, args = {}) {
  const r = st.router;
  const name = args.name || uniqueName(r.queues, 'queue');
  if (r.queues.some((q) => q.name === name)) throw new RosError('failure: queue with such name already exists');
  const item = {
    id: nextId(st),
    name,
    target: checkTarget(st, args.target),
    maxLimit: checkLimit(args['max-limit'], 'max-limit') || '0/0',
    limitAt: checkLimit(args['limit-at'], 'limit-at') || '0/0',
    comment: String(args.comment ?? ''),
    disabled: yesNo(args.disabled, 'disabled') ?? false,
  };
  insertAt(r.queues, item, placeBeforeIndex(args));
  return item;
}

export function setQueue(st, id, args) {
  const it = st.router.queues.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.name !== undefined) it.name = String(args.name);
  if (args.target !== undefined) it.target = checkTarget(st, args.target);
  if (args['max-limit'] !== undefined) it.maxLimit = checkLimit(args['max-limit'], 'max-limit') || '0/0';
  if (args['limit-at'] !== undefined) it.limitAt = checkLimit(args['limit-at'], 'limit-at') || '0/0';
  if (args.comment !== undefined) it.comment = String(args.comment);
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
}

// ---------------------------------------------------------------------------
// LHG Lima (LHG-5nD) — wireless PtP
// ---------------------------------------------------------------------------
export function defaultLhg(identity, azimuth) {
  return {
    identity,
    azimuth,
    wlan: { disabled: true, mode: 'station', ssid: 'MikroTek', frequency: 5180, channelWidth: '20mhz', protocol: '802.11', security: 'none', key: '' },
    bridge: { exists: false, ports: [] },
  };
}

export const LHG_MODES = ['station', 'station-bridge', 'bridge', 'ap-bridge'];
export const LHG_FREQS = [5180, 5200, 5220, 5240, 5745, 5765, 5785, 5805, 5825];
export const LHG_WIDTHS = ['20mhz', '20/40mhz-Ce'];
export const LHG_PROTOCOLS = ['802.11', 'nv2'];

export function setLhgWireless(st, id, args) {
  const w = st.lhg[id]?.wlan;
  if (!w) throw new RosError('LHG tidak dikenal');
  if (args.mode !== undefined) {
    if (!LHG_MODES.includes(args.mode)) throw new RosError('invalid value for argument mode');
    w.mode = args.mode;
  }
  if (args.ssid !== undefined) {
    const v = String(args.ssid).trim();
    if (!v || v.length > 32) throw new RosError('invalid value for argument ssid');
    w.ssid = v;
  }
  if (args.frequency !== undefined) {
    const f = Number(args.frequency);
    if (!LHG_FREQS.includes(f)) throw new RosError('invalid value for argument frequency');
    w.frequency = f;
  }
  if (args.channelWidth !== undefined) {
    if (!LHG_WIDTHS.includes(args.channelWidth)) throw new RosError('invalid value for argument channel-width');
    w.channelWidth = args.channelWidth;
  }
  if (args.protocol !== undefined) {
    if (!LHG_PROTOCOLS.includes(args.protocol)) throw new RosError('invalid value for argument wireless-protocol');
    w.protocol = args.protocol;
  }
  if (args.security !== undefined) {
    if (!['none', 'wpa2-psk'].includes(args.security)) throw new RosError('invalid value for argument security-profile');
    w.security = args.security;
  }
  if (args.key !== undefined) w.key = String(args.key);
  if (w.security === 'wpa2-psk' && w.key.length < 8) throw new RosError('WPA2 pre-shared key minimal 8 karakter');
  if (args.disabled !== undefined) w.disabled = !!args.disabled;
}

export function setLhgBridge(st, id, ports) {
  const l = st.lhg[id];
  if (!l) throw new RosError('LHG tidak dikenal');
  const ok = ports.filter((p) => ['ether1', 'wlan1'].includes(p));
  l.bridge = { exists: ok.length > 0 || l.bridge.exists, ports: ok };
}

export function setLhgAzimuth(st, id, deg) {
  const l = st.lhg[id];
  if (!l) throw new RosError('LHG tidak dikenal');
  const d = Math.round(Number(deg));
  if (!Number.isFinite(d)) throw new RosError('Azimuth tidak valid');
  l.azimuth = ((d % 360) + 360) % 360;
}

// ---------------------------------------------------------------------------
// /user, /ip service, /file, backup
// ---------------------------------------------------------------------------
export function defaultServices() {
  return [
    { name: 'telnet', port: 23, address: '', disabled: false },
    { name: 'ftp', port: 21, address: '', disabled: false },
    { name: 'www', port: 80, address: '', disabled: false },
    { name: 'ssh', port: 22, address: '', disabled: false },
    { name: 'www-ssl', port: 443, address: '', disabled: true },
    { name: 'api', port: 8728, address: '', disabled: false },
    { name: 'winbox', port: 8291, address: '', disabled: false },
    { name: 'api-ssl', port: 8729, address: '', disabled: true },
  ];
}

export const USER_GROUPS = ['full', 'write', 'read'];

function checkAddrList(v, field) {
  const parts = String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const p of parts) if (!parseCidr(p)) throw new RosError(`invalid value for argument ${field}`);
  return parts.map((p) => (p.includes('/') ? parseCidr(p).text : p)).join(',');
}

export function addUser(st, args = {}) {
  const r = st.router;
  if (!args.name) throw new RosError('failure: name not specified');
  if (r.users.some((u) => u.name === args.name)) throw new RosError('failure: user with the same name already exists');
  const group = args.group || 'read';
  if (!USER_GROUPS.includes(group)) throw new RosError('input does not match any value of group');
  const item = {
    id: nextId(st),
    name: String(args.name),
    group,
    password: String(args.password ?? ''),
    address: checkAddrList(args.address, 'address'),
    comment: String(args.comment ?? ''),
    disabled: yesNo(args.disabled, 'disabled') ?? false,
  };
  r.users.push(item);
  return item;
}

export function setUser(st, id, args) {
  const r = st.router;
  const it = r.users.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args.group !== undefined) {
    if (!USER_GROUPS.includes(args.group)) throw new RosError('input does not match any value of group');
    it.group = args.group;
  }
  if (args.password !== undefined) it.password = String(args.password);
  if (args.address !== undefined) it.address = checkAddrList(args.address, 'address');
  if (args.name !== undefined) it.name = String(args.name);
  if (args.comment !== undefined) it.comment = String(args.comment);
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
  if (!r.users.some((u) => u.group === 'full' && !u.disabled)) throw new RosError('failure: there must be at least one enabled user in group full');
}

export function changePassword(st, user, { 'old-password': oldP = '', 'new-password': newP, 'confirm-new-password': conf }) {
  const u = st.router.users.find((x) => x.name === user);
  if (!u) throw new RosError('no such user');
  if (newP === undefined) throw new RosError('failure: new-password not specified');
  if (u.password !== oldP) throw new RosError('failure: old password is not correct');
  if (conf !== undefined && conf !== newP) throw new RosError('failure: new passwords do not match');
  u.password = String(newP);
}

export function setService(st, name, args) {
  const sv = st.router.services.find((x) => x.name === name);
  if (!sv) throw new RosError('no such item');
  if (args.port !== undefined) {
    const p = Number(args.port);
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw new RosError('invalid value for argument port');
    sv.port = p;
  }
  if (args.address !== undefined) sv.address = checkAddrList(args.address, 'address');
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) sv.disabled = d;
}

/** Cek login router (WinBocks/WebFiq). `service` null = lewat MAC (tidak terkena /ip service). */
/** Apakah service (www, winbox, ...) menerima koneksi dari srcIp. */
export function checkService(st, service, srcIp = null) {
  const sv = st.router.services.find((x) => x.name === service);
  if (!sv || sv.disabled) return { ok: false, error: `connection refused (service ${service} disabled)` };
  if (sv.address && srcIp && !sv.address.split(',').some((a) => inSubnetText(srcIp, a))) {
    return { ok: false, error: `connection refused (${srcIp} tidak termasuk address service ${service}: ${sv.address})` };
  }
  return { ok: true };
}

export function checkLogin(st, { user, password, srcIp = null, service = null }) {
  const r = st.router;
  if (service) {
    const sv = checkService(st, service, srcIp);
    if (!sv.ok) return sv;
  }
  const u = r.users.find((x) => x.name === user && !x.disabled);
  if (!u || u.password !== password) return { ok: false, error: 'wrong username or password' };
  if (u.address && srcIp && !u.address.split(',').some((a) => inSubnetText(srcIp, a))) {
    return { ok: false, error: `user ${user} tidak boleh login dari ${srcIp}` };
  }
  return { ok: true, group: u.group, readOnly: u.group === 'read' };
}

function inSubnetText(ip, cidr) {
  const c = parseCidr(cidr);
  const n = ipToInt(ip);
  return !!c && n !== null && ((n & c.mask) >>> 0) === c.network;
}

export function saveFile(st, file) {
  st.files = (st.files || []).filter((f) => f.name !== file.name);
  st.files.push({ ...file, created: Date.now() });
}

export function removeFile(st, name) {
  const f = st.files.find((x) => x.name === name);
  if (!f) throw new RosError('no such item');
  if (f.type === 'directory') throw new RosError('failure: can not remove system directory');
  st.files = st.files.filter((x) => x.name !== name);
}

export function backupSave(st, name) {
  const n = (name || `${st.router.identity}-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`).replace(/\.backup$/, '') + '.backup';
  saveFile(st, { name: n, type: 'backup', data: JSON.parse(JSON.stringify(st.router)) });
  return n;
}

export function backupLoad(st, name) {
  const f = st.files.find((x) => x.name === name || x.name === `${name}.backup`);
  if (!f) throw new RosError('failure: no such file');
  if (f.type !== 'backup') throw new RosError('failure: file is not a backup (gunakan /import untuk .rsc)');
  st.router = JSON.parse(JSON.stringify(f.data));
  normalizeState(st);
  st.hotspotSessions = {};
  st.bootedAt = Date.now();
  st.events.restores.push({ at: Date.now(), file: f.name, type: 'backup' });
}

// ---------------------------------------------------------------------------
// /interface vlan & switch managed
// ---------------------------------------------------------------------------
export function addVlan(st, args = {}) {
  const r = st.router;
  const id = Number(args['vlan-id']);
  if (args['vlan-id'] === undefined) throw new RosError('failure: vlan-id not specified');
  if (!Number.isInteger(id) || id < 1 || id > 4094) throw new RosError('invalid value for argument vlan-id');
  if (!args.interface) throw new RosError('failure: interface not specified');
  if (!ROUTER_INTERFACES.some((i) => i.name === args.interface && i.type === 'ether')) throw new RosError('input does not match any value of interface');
  const name = args.name || `vlan${id}`;
  if (routerInterfaceNames(st).includes(name)) throw new RosError('failure: interface with such name exists');
  if (r.vlans.some((v) => v.interface === args.interface && v.vlanId === id)) throw new RosError('failure: vlan with such vlan-id already exists on that interface');
  const item = { id: nextId(st), name, vlanId: id, interface: args.interface, disabled: yesNo(args.disabled, 'disabled') ?? false, comment: String(args.comment ?? '') };
  r.vlans.push(item);
  return item;
}

export function setVlan(st, id, args) {
  const it = st.router.vlans.find((x) => x.id === id);
  if (!it) throw new RosError('no such item');
  if (args['vlan-id'] !== undefined) {
    const n = Number(args['vlan-id']);
    if (!Number.isInteger(n) || n < 1 || n > 4094) throw new RosError('invalid value for argument vlan-id');
    it.vlanId = n;
  }
  if (args.interface !== undefined) {
    if (!ROUTER_INTERFACES.some((i) => i.name === args.interface && i.type === 'ether')) throw new RosError('input does not match any value of interface');
    it.interface = args.interface;
  }
  if (args.name !== undefined) it.name = String(args.name);
  if (args.comment !== undefined) it.comment = String(args.comment);
  const d = yesNo(args.disabled, 'disabled');
  if (d !== undefined) it.disabled = d;
}

export function defaultSwitch() {
  return {
    identity: 'SW-Lab',
    ports: Object.fromEntries(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8'].map((p) => [p, { mode: 'access', pvid: 1, tagged: [] }])),
  };
}

/** Atur port switch: mode access (pvid) atau trunk (tagged + native/pvid). */
export function setSwitchPort(st, port, { mode, pvid, tagged }) {
  const p = st.sw?.ports?.[port];
  if (!p) throw new RosError(`Port ${port} tidak ada di switch`);
  if (mode !== undefined) {
    if (!['access', 'trunk'].includes(mode)) throw new RosError('Mode harus access atau trunk');
    p.mode = mode;
  }
  if (pvid !== undefined) {
    const n = Number(pvid);
    if (!Number.isInteger(n) || n < 1 || n > 4094) throw new RosError('PVID harus 1–4094');
    p.pvid = n;
  }
  if (tagged !== undefined) {
    const list = (Array.isArray(tagged) ? tagged : String(tagged).split(','))
      .map((x) => String(x).trim())
      .filter(Boolean)
      .map(Number);
    for (const n of list) if (!Number.isInteger(n) || n < 1 || n > 4094) throw new RosError('VLAN tagged harus angka 1–4094, pisahkan dengan koma');
    p.tagged = [...new Set(list)].sort((a, b) => a - b);
  }
  if (p.mode === 'access') p.tagged = [];
}
