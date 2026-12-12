// Mesin simulasi jaringan: link L2, DHCP, tabel routing, NAT, ping, traceroute, DNS.
// Model sengaja disederhanakan, tetapi aturan pentingnya mengikuti kenyataan:
//  - ONT hanya meneruskan ke Internet paket bersumber dari LAN-nya (192.168.100.0/24),
//    jadi LAN di belakang MikroTek butuh NAT masquerade.
//  - Host harus satu subnet dengan gateway-nya, dan gateway harus benar-benar ada di segmen.
//  - DNS remote ke router hanya dilayani bila allow-remote-requests=yes.

import { DEVICES, ONT, AP, ROUTER_INTERFACES, splitPort, cableAt, parseRanges, PC_MACS, parseRate, RosError } from './config.js';
import { parseCidr, ipToInt, intToIp, inSubnet, isPrivate, maskToPrefix, isIp, prefixToMask } from './ip.js';
import { ptpStatus } from './ptp.js';

// ---------------------------------------------------------------------------
// Lapisan fisik / L2
// ---------------------------------------------------------------------------

function vlanOf(st, dev, name) {
  return rtr(st, dev)?.vlans?.find((v) => v.name === name) || null;
}

/**
 * Port punya link bila ada kabel dan (untuk router) interface tidak disabled.
 * Interface VLAN router (mis. router:vlan10) "up" bila VLAN aktif dan port induknya up.
 */
export function portUp(st, port) {
  const [dev, name] = splitPort(port);
  if (isRouter(dev)) {
    const v = vlanOf(st, dev, name);
    if (v) return !v.disabled && portUp(st, `${dev}:${v.interface}`);
  }
  const c = cableAt(st, port);
  if (!c) return false;
  const peer = c.a === port ? c.b : c.a;
  return endpointEnabled(st, port) && endpointEnabled(st, peer);
}

function endpointEnabled(st, port) {
  const [dev, name] = splitPort(port);
  if (isRouter(dev)) return !rtr(st, dev)?.interfaces[name]?.disabled;
  return true;
}

export function peerOf(st, port) {
  const c = cableAt(st, port);
  if (!c) return null;
  return c.a === port ? c.b : c.a;
}

/**
 * Semua titik yang berada dalam satu domain broadcast dengan `port` (layer 2, sadar VLAN).
 * Frame ditelusuri bersama tag-nya: switch managed memakai PVID/tagged per port, perangkat
 * lain (ONT, AP, LHG) meneruskan frame apa adanya. Interface VLAN router muncul sebagai
 * titik virtual "router:vlan10" saat frame bertag 10 tiba di port induknya.
 */
export function segmentOf(st, port) {
  const result = new Set();
  let startPort = port;
  let startTag = null;
  const [d0, n0] = splitPort(port);
  if (isRouter(d0)) {
    const v = vlanOf(st, d0, n0);
    if (v) {
      if (v.disabled) return result;
      startPort = `${d0}:${v.interface}`;
      startTag = v.vlanId;
    }
  }
  if (!portUp(st, startPort)) return result;

  const addEndpoint = (p, tag) => {
    if (tag === null) {
      result.add(p);
      return;
    }
    const [dev, name] = splitPort(p);
    if (isRouter(dev)) {
      const v = (rtr(st, dev)?.vlans || []).find((x) => x.interface === name && x.vlanId === tag && !x.disabled);
      if (v) result.add(`${dev}:${v.name}`);
    }
  };

  const seen = new Set();
  const stack = [[startPort, startTag]];
  let ptp = null;
  while (stack.length) {
    const [p, tag] = stack.pop();
    const key = `${p}|${tag}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Frame berada di kabel milik port p: proses kedua ujungnya.
    const ends = [p];
    const peer = peerOf(st, p);
    if (peer && portUp(st, p)) {
      ends.push(peer);
      seen.add(`${peer}|${tag}`);
    }
    for (const e of ends) {
      addEndpoint(e, tag);
      const [dev, name] = splitPort(e);
      const swp = DEVICES[dev]?.switchPorts;
      if (swp && swp.includes(name)) {
        for (const o of swp) {
          const op = `${dev}:${o}`;
          if (op !== e && portUp(st, op)) stack.push([op, tag]);
        }
      }
      if (e === 'lhgA:ether1' || e === 'lhgB:ether1') {
        ptp = ptp || ptpStatus(st);
        const other = e === 'lhgA:ether1' ? 'lhgB:ether1' : 'lhgA:ether1';
        if (ptp.bridged && portUp(st, other)) stack.push([other, tag]);
      }
      if (DEVICES[dev]?.kind === 'mswitch') {
        const inP = st.sw?.ports?.[name];
        if (!inP) continue;
        let vid;
        if (tag === null) vid = inP.pvid;
        else if (inP.mode === 'trunk' && inP.tagged.includes(tag)) vid = tag;
        else continue; // frame bertag ditolak di port access / VLAN tidak diizinkan
        for (const o of DEVICES[dev].ports) {
          if (o === name) continue;
          const op = `${dev}:${o}`;
          if (!portUp(st, op)) continue;
          const q = st.sw.ports[o];
          if (q.mode === 'trunk' && q.tagged.includes(vid)) stack.push([op, vid]);
          else if (q.pvid === vid) stack.push([op, null]);
        }
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// DHCP
// ---------------------------------------------------------------------------
const ONT_LEASE = { 'router:ether1': 2, 'router:ether2': 3, 'router:ether3': 4, pc1: 10, pc2: 11, pc3: 12, pc4: 13 };

function segmentHasOnt(seg) {
  return [...seg].some((p) => p.startsWith('ont:LAN'));
}

function dhcpLease(seg, key) {
  if (!segmentHasOnt(seg)) return null;
  return {
    address: `192.168.100.${ONT_LEASE[key] ?? 50}/24`,
    gateway: ONT.lanIp,
    dns: ONT.dns,
    server: ONT.lanIp,
  };
}

// ---------------------------------------------------------------------------
// Router (bisa lebih dari satu: 'router' = hAP utama, 'r2' = router Gedung C)
// ---------------------------------------------------------------------------
export const ROUTER_DEVS = ['router', 'r2'];
/** Objek konfigurasi router `dev`. State "proxy" (CLI R2) menyimpan R1 asli di __r1. */
export function rtr(st, dev = 'router') {
  return dev === 'router' ? st.__r1 || st.router : st[dev];
}
const curDev = (st) => st.__dev || 'router';
export const isRouter = (n) => DEVICES[n]?.kind === 'router';
function routersOf(st) {
  return ROUTER_DEVS.filter((d) => rtr(st, d));
}

// ---------------------------------------------------------------------------
// Konfigurasi efektif router (statis + dinamis)
// ---------------------------------------------------------------------------
export function routerView(st, dev = curDev(st)) {
  const r = rtr(st, dev);
  const running = {};
  for (const i of ROUTER_INTERFACES) {
    running[i.name] = i.type === 'ether' ? portUp(st, `${dev}:${i.name}`) : false;
  }
  for (const v of r.vlans || []) running[v.name] = portUp(st, `${dev}:${v.name}`);

  const dhcp = r.dhcpClients.map((d) => {
    let status = 'stopped';
    let lease = null;
    if (!d.disabled) {
      if (running[d.interface]) {
        lease = dhcpLease(segmentOf(st, `${dev}:${d.interface}`), `${dev}:${d.interface}`);
        status = lease ? 'bound' : 'searching...';
      } else status = 'searching...';
    }
    return { ...d, status, lease };
  });

  const addresses = [
    ...r.addresses.map((a) => ({ ...a, dynamic: false })),
    ...dhcp
      .filter((d) => d.lease)
      .map((d) => ({ id: `dyn-${d.id}`, address: d.lease.address, interface: d.interface, dynamic: true, disabled: false, comment: '' })),
  ].map((a) => {
    const c = parseCidr(a.address);
    return { ...a, cidr: c, network: intToIp(c.network) };
  });

  const routes = [];
  // Rute dinamis dari DHCP
  for (const d of dhcp) {
    if (d.lease && d.addDefaultRoute) {
      routes.push({ id: `dyn-r-${d.id}`, dstAddress: '0.0.0.0/0', gateway: d.lease.gateway, distance: 1, dynamic: true, type: 'dhcp', disabled: false });
    }
  }
  for (const s of r.routes) routes.push({ ...s, dynamic: false, type: 'static' });
  // Rute connected
  for (const a of addresses) {
    if (a.disabled) continue;
    routes.push({
      id: `conn-${a.id}`,
      dstAddress: `${a.network}/${a.cidr.prefix}`,
      gateway: a.interface,
      prefSrc: a.address.split('/')[0],
      distance: 0,
      dynamic: true,
      type: 'connect',
      active: running[a.interface],
    });
  }
  // Aktifkan rute statis/dhcp bila gateway berada di jaringan connected yang aktif
  for (const rt of routes) {
    if (rt.type === 'connect') continue;
    if (rt.disabled) {
      rt.active = false;
      continue;
    }
    if (!isIp(rt.gateway)) {
      rt.active = !!running[rt.gateway];
      rt.outInterface = rt.gateway;
      continue;
    }
    const conn = routes.find((c) => c.type === 'connect' && c.active && inSubnet(rt.gateway, c.dstAddress));
    rt.active = !!conn;
    rt.outInterface = conn ? conn.gateway : null;
  }
  // Pilih satu rute aktif terbaik per dst (distance terkecil)
  const best = {};
  for (const rt of routes) {
    if (!rt.active) continue;
    const cur = best[rt.dstAddress];
    if (!cur || rt.distance < cur.distance) best[rt.dstAddress] = rt;
  }
  for (const rt of routes) rt.selected = best[rt.dstAddress] === rt;

  const dynamicDns = dhcp.filter((d) => d.lease && d.usePeerDns).map((d) => d.lease.dns);
  return {
    running,
    dhcp,
    addresses,
    routes,
    dns: { ...r.dns, dynamicServers: [...new Set(dynamicDns)] },
  };
}

function lookupRoute(view, dst) {
  const d = ipToInt(dst);
  let best = null;
  for (const rt of view.routes) {
    if (!rt.selected) continue;
    const c = parseCidr(rt.dstAddress);
    if (!inSubnet(d, c)) continue;
    if (!best || c.prefix > best.c.prefix) best = { rt, c };
  }
  return best?.rt ?? null;
}

// ---------------------------------------------------------------------------
// DHCP Server MikroTek
// ---------------------------------------------------------------------------
/**
 * Status tiap DHCP server + lease yang diberikan ke laptop bermode DHCP.
 * Server "invalid" bila interface-nya tidak punya IP yang satu subnet dengan pool.
 */
export function dhcpServerView(st, dev = curDev(st)) {
  const r = rtr(st, dev);
  return (r.dhcpServers || []).map((srv) => {
    const out = { ...srv, dev, status: 'ok', reason: '', leases: [], network: null, ifaceAddr: null };
    const running = !r.interfaces[srv.interface]?.disabled && portUp(st, `${dev}:${srv.interface}`);
    const addrs = r.addresses.filter((a) => a.interface === srv.interface && !a.disabled).map((a) => parseCidr(a.address));
    if (!addrs.length) {
      return { ...out, status: 'invalid', reason: `interface ${srv.interface} belum punya alamat IP` };
    }
    const pool = (r.pools || []).find((p) => p.name === srv.addressPool);
    if (srv.addressPool === 'static-only' || !pool) {
      return { ...out, ifaceAddr: addrs[0], reason: 'address-pool=static-only (tidak membagikan IP)' };
    }
    const ranges = parseRanges(pool.ranges) || [];
    const ifaceAddr = addrs.find((c) => ranges.every((rg) => inSubnet(rg.from, c) && inSubnet(rg.to, c)));
    if (!ifaceAddr) {
      return { ...out, status: 'invalid', ifaceAddr: addrs[0], reason: `pool ${pool.name} tidak satu subnet dengan IP ${srv.interface}` };
    }
    out.ifaceAddr = ifaceAddr;
    out.network = (r.dhcpNetworks || []).find((n) => inSubnet(ifaceAddr.ip, n.address)) || null;
    if (srv.disabled || !running) return out;

    // Alamat yang sudah dipakai secara statis di segmen ini tidak dibagikan.
    const seg = segmentOf(st, `${dev}:${srv.interface}`);
    const used = new Set(routersOf(st).flatMap((d) => rtr(st, d).addresses.map((a) => a.address.split('/')[0])));
    for (const [pc, cfg] of Object.entries(st.pcs)) if (cfg.mode === 'static' && cfg.ip) used.add(cfg.ip);
    const clients = Object.keys(st.pcs).filter((pc) => st.pcs[pc].mode === 'dhcp' && seg.has(`${pc}:eth0`));
    const free = [];
    for (const rg of ranges) {
      for (let n = rg.from; n <= rg.to && free.length < clients.length; n++) {
        const ip = intToIp(n);
        const c = ifaceAddr;
        if (n === c.network || n === c.broadcast || used.has(ip)) continue;
        free.push(ip);
      }
    }
    clients.forEach((pc, i) => {
      if (free[i]) out.leases.push({ pc, address: free[i], mac: PC_MACS[pc], host: `LAB-${pc.toUpperCase()}`, server: srv.name });
    });
    if (clients.length > free.length) out.reason = 'pool habis';
    return out;
  });
}

// ---------------------------------------------------------------------------
// Hotspot
// ---------------------------------------------------------------------------
/** Status server hotspot: invalid bila interface-nya belum punya IP. */
export function hotspotView(st, dev = curDev(st)) {
  const r = rtr(st, dev);
  return (r.hotspots || []).map((h) => {
    const addr = r.addresses.find((a) => a.interface === h.interface && !a.disabled);
    const profile = r.hotspotProfiles.find((p) => p.name === h.profile) || r.hotspotProfiles[0];
    const running = !r.interfaces[h.interface]?.disabled && portUp(st, `${dev}:${h.interface}`);
    const address = profile?.hotspotAddress || (addr ? addr.address.split('/')[0] : '');
    return {
      ...h,
      status: addr ? 'ok' : 'invalid',
      reason: addr ? '' : `interface ${h.interface} belum punya alamat IP`,
      address,
      dnsName: profile?.dnsName || '',
      active: !h.disabled && !!addr && running,
    };
  });
}

/** Keadaan hotspot dari sudut pandang laptop. */
export function pcHotspot(st, pc) {
  const port = `${pc}:eth0`;
  const none = { captive: false, loggedIn: false };
  if (!portUp(st, port)) return none;
  const seg = segmentOf(st, port);
  const srv = hotspotView(st, 'router').find((h) => h.active && seg.has(`router:${h.interface}`));
  if (!srv) return none;
  const sess = st.hotspotSessions?.[pc];
  const r1 = rtr(st, 'router');
  const user = sess && r1.hotspotUsers.find((u) => u.name === sess.user && !u.disabled);
  const profile = user && r1.hotspotUserProfiles.find((p) => p.name === user.profile);
  const loginUrl = `http://${srv.dnsName || srv.address}/login`;
  if (!user) return { captive: true, loggedIn: false, server: srv, loginUrl };
  return {
    captive: true,
    loggedIn: true,
    server: srv,
    user: user.name,
    profile: profile?.name || 'default',
    rateLimit: profile?.rateLimit || '',
    rate: parseRate(profile?.rateLimit || ''),
    since: sess.since,
    loginUrl,
  };
}

/** Daftar sesi aktif (untuk /ip hotspot active print). */
export function hotspotActive(st) {
  const out = [];
  for (const pc of Object.keys(st.pcs)) {
    const h = pcHotspot(st, pc);
    if (h.loggedIn) out.push({ pc, user: h.user, server: h.server.name, address: pcView(st, pc).ip, mac: PC_MACS[pc], since: h.since, rateLimit: h.rateLimit });
  }
  return out;
}

/** Login hotspot dari laptop. Mengubah `st` (draft). Melempar RosError bila gagal. */
export function hotspotLogin(st, pc, username, password) {
  const h = pcHotspot(st, pc);
  if (!h.captive) throw new RosError('Laptop ini tidak berada di jaringan hotspot.');
  if (!pcView(st, pc).ip) throw new RosError('Laptop belum punya alamat IP.');
  const user = st.router.hotspotUsers.find((u) => u.name === username);
  if (!user || user.password !== password) throw new RosError('invalid username or password');
  if (user.disabled) throw new RosError('user is disabled');
  const profile = st.router.hotspotUserProfiles.find((p) => p.name === user.profile);
  const shared = profile?.sharedUsers ?? 1;
  const others = Object.entries(st.hotspotSessions || {}).filter(([p, s]) => p !== pc && s.user === username && pcHotspot(st, p).loggedIn);
  if (others.length >= shared) throw new RosError(`no more sessions are allowed for user (shared-users=${shared})`);
  st.hotspotSessions = { ...(st.hotspotSessions || {}), [pc]: { user: username, since: Date.now() } };
}

// ---------------------------------------------------------------------------
// Konfigurasi efektif PC
// ---------------------------------------------------------------------------
export function pcView(st, pc) {
  const cfg = st.pcs[pc];
  const port = `${pc}:eth0`;
  const up = portUp(st, port);
  if (cfg.mode === 'dhcp' && up) {
    for (const srv of routersOf(st).flatMap((d) => dhcpServerView(st, d))) {
      const l = srv.leases.find((x) => x.pc === pc);
      if (!l) continue;
      const prefix = srv.ifaceAddr.prefix;
      return {
        up,
        mode: 'dhcp',
        ip: l.address,
        prefix,
        mask: intToIp(prefixToMask(prefix)),
        gateway: srv.network?.gateway || '',
        dns: (srv.network?.dnsServer || '').split(',').filter(Boolean),
        dhcpServer: intToIp(srv.ifaceAddr.ip),
        leaseTime: srv.leaseTime,
      };
    }
  }
  if (cfg.mode === 'dhcp') {
    const lease = up ? dhcpLease(segmentOf(st, port), pc) : null;
    if (lease) {
      const c = parseCidr(lease.address);
      return { up, mode: 'dhcp', ip: lease.address.split('/')[0], prefix: c.prefix, mask: '255.255.255.0', gateway: lease.gateway, dns: [lease.dns], dhcpServer: lease.server };
    }
    // APIPA bila tidak ada server DHCP
    return { up, mode: 'dhcp', ip: up ? `169.254.${{ pc1: 77, pc2: 78, pc3: 79, pc4: 81 }[pc] || 80}.12` : '', prefix: 16, mask: '255.255.0.0', gateway: '', dns: [], apipa: up };
  }
  const prefix = maskToPrefix(cfg.mask) ?? 24;
  return {
    up,
    mode: 'static',
    ip: cfg.ip,
    prefix,
    mask: cfg.mask,
    gateway: cfg.gateway,
    dns: cfg.dns.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

// ---------------------------------------------------------------------------
// Host yang terlihat di sebuah segmen L2
// ---------------------------------------------------------------------------
function hostsOnSegment(st, seg) {
  const hosts = [];
  for (const p of seg) {
    const [dev, name] = splitPort(p);
    if (dev === 'ont' && name.startsWith('LAN')) {
      if (!hosts.some((h) => h.node === 'ont')) hosts.push({ node: 'ont', ip: ONT.lanIp, prefix: ONT.prefix });
    } else if (dev === 'ap') {
      if (!hosts.some((h) => h.node === 'ap')) hosts.push({ node: 'ap', ip: AP.ip, prefix: AP.prefix });
    } else if (isRouter(dev) && rtr(st, dev)) {
      for (const a of routerView(st, dev).addresses) {
        if (a.interface === name && !a.disabled) {
          hosts.push({ node: dev, ip: a.address.split('/')[0], prefix: a.cidr.prefix, iface: name });
        }
      }
    } else if (DEVICES[dev]?.kind === 'pc') {
      const v = pcView(st, dev);
      if (v.ip) hosts.push({ node: dev, ip: v.ip, prefix: v.prefix });
    }
  }
  return hosts;
}

function nodeAddresses(st, node) {
  if (isRouter(node)) return rtr(st, node) ? routerView(st, node).addresses.filter((a) => !a.disabled).map((a) => a.address.split('/')[0]) : [];
  if (node === 'ont') return [ONT.lanIp, ONT.publicIp];
  if (node === 'ap') return [AP.ip];
  if (node === 'internet') return [];
  const v = pcView(st, node);
  return v.ip ? [v.ip] : [];
}

/** IP sumber yang dipakai node saat memulai paket ke `dst`. */
function sourceIp(st, node, dst) {
  if (isRouter(node)) {
    const view = routerView(st, node);
    const rt = lookupRoute(view, dst);
    if (!rt) return null;
    const iface = rt.type === 'connect' ? rt.gateway : rt.outInterface;
    const a = view.addresses.find((x) => x.interface === iface && !x.disabled);
    return a ? a.address.split('/')[0] : null;
  }
  if (node === 'ont') return ONT.lanIp;
  const v = pcView(st, node);
  return v.ip || null;
}

// ---------------------------------------------------------------------------
// Firewall filter
// ---------------------------------------------------------------------------
// Layanan paket yang sedang disimulasikan (diatur oleh reach()).
let SVC = { proto: 'icmp', port: null };

export const SERVICES = {
  ping: { proto: 'icmp', port: null },
  dns: { proto: 'udp', port: 53 },
  http: { proto: 'tcp', port: 80 },
  https: { proto: 'tcp', port: 443 },
  winbox: { proto: 'tcp', port: 8291 },
};

function ifaceFor(view, ip) {
  const rt = lookupRoute(view, ip);
  if (!rt) return '';
  return rt.type === 'connect' ? rt.gateway : rt.outInterface;
}

function addrMatch(spec, ip) {
  if (!spec) return true;
  const neg = spec.startsWith('!');
  const hit = inSubnet(ip, neg ? spec.slice(1) : spec);
  return neg ? !hit : hit;
}

/** Alamat dalam address-list (domain di-resolve seperti RouterOZ 6.4x). */
export function addressListMembers(st, list, dev = 'router') {
  const out = [];
  for (const e of rtr(st, dev)?.addressLists || []) {
    if (e.disabled || e.list !== list) continue;
    if (parseCidr(e.address)) out.push(e.address);
    else {
      const ip = fakeResolve(e.address);
      if (ip) out.push(ip);
    }
  }
  return out;
}

function listMatch(st, list, ip, dev) {
  if (!list) return true;
  return addressListMembers(st, list, dev).some((a) => inSubnet(ip, a));
}

function portMatch(spec, port) {
  if (!spec) return true;
  if (port === null || port === undefined) return false;
  return String(spec)
    .split(',')
    .some((part) => {
      const [a, b = a] = part.split('-').map(Number);
      return port >= a && port <= b;
    });
}

function describeRule(r) {
  const parts = [`chain=${r.chain}`, `action=${r.action}`];
  if (r.connectionState) parts.push(`connection-state=${r.connectionState}`);
  if (r.protocol) parts.push(`protocol=${r.protocol}`);
  if (r.srcAddress) parts.push(`src-address=${r.srcAddress}`);
  if (r.dstAddress) parts.push(`dst-address=${r.dstAddress}`);
  if (r.srcAddressList) parts.push(`src-address-list=${r.srcAddressList}`);
  if (r.dstAddressList) parts.push(`dst-address-list=${r.dstAddressList}`);
  if (r.dstPort) parts.push(`dst-port=${r.dstPort}`);
  if (r.inInterface) parts.push(`in-interface=${r.inInterface}`);
  if (r.outInterface) parts.push(`out-interface=${r.outInterface}`);
  return parts.join(' ');
}

/**
 * Evaluasi rule filter secara berurutan (first match). Paket tanpa rule yang cocok diterima.
 * pkt: { chain, src, dst, proto, port, inIface, outIface, state }
 */
export function filterVerdict(st, pkt, dev = 'router') {
  const rules = rtr(st, dev)?.filter || [];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (r.disabled || r.chain !== pkt.chain) continue;
    if (r.protocol && r.protocol !== pkt.proto) continue;
    if (!addrMatch(r.srcAddress, pkt.src) || !addrMatch(r.dstAddress, pkt.dst)) continue;
    if (!listMatch(st, r.srcAddressList, pkt.src, dev) || !listMatch(st, r.dstAddressList, pkt.dst, dev)) continue;
    if (!portMatch(r.dstPort, pkt.port)) continue;
    if (r.inInterface && r.inInterface !== pkt.inIface) continue;
    if (r.outInterface && r.outInterface !== pkt.outIface) continue;
    if (r.connectionState && !r.connectionState.split(',').includes(pkt.state)) continue;
    if (r.action === 'passthrough') continue;
    return { action: r.action, index: i, rule: r, text: `rule #${i} (${describeRule(r)})` };
  }
  return { action: 'accept', index: -1 };
}

function blocked(v, what, hops) {
  return fail(
    `Diblokir firewall filter ${v.text}${what ? ` — ${what}` : ''}.`,
    hops,
    v.action === 'reject' ? 'reject' : 'firewall'
  );
}

// ---------------------------------------------------------------------------
// Penerusan paket
// ---------------------------------------------------------------------------
const fail = (reason, hops, code = 'timeout') => ({ ok: false, reason, hops, code });

function inputCheck(st, dev, src, dst, hops) {
  const v = filterVerdict(st, { chain: 'input', src, dst, proto: SVC.proto, port: SVC.port, inIface: ifaceFor(routerView(st, dev), src), state: 'new' }, dev);
  return v.action !== 'accept' ? blocked(v, 'paket ke router ditolak', hops) : null;
}

/**
 * Kirim paket dari `node` ke `dst` dengan sumber `src`.
 * ctx.reply = true menandai paket balasan (firewall & cek jalur balik tidak diulang).
 * Mengembalikan { ok, node (penerima), hops: [ip router yang dilewati], reason }.
 */
function forward(st, node, dst, src, hops, depth = 0, ctx = {}) {
  if (depth > 10) return fail('TTL habis (loop routing — cek /ip route di semua router).', hops, 'ttl');
  if (nodeAddresses(st, node).includes(dst)) {
    if (isRouter(node) && !ctx.reply && !nodeAddresses(st, node).includes(src)) {
      const blk = inputCheck(st, node, src, dst, hops);
      if (blk) return blk;
    }
    return { ok: true, node, hops, src };
  }

  // --- PC ---
  if (DEVICES[node]?.kind === 'pc') {
    const v = pcView(st, node);
    if (!v.up) return fail('Kabel jaringan tidak terhubung (media disconnected).', hops, 'nolink');
    if (!v.ip) return fail('PC belum punya alamat IP.', hops, 'noip');
    const hosts = hostsOnSegment(st, segmentOf(st, `${node}:eth0`));
    const myNet = parseCidr(`${v.ip}/${v.prefix}`);
    if (inSubnet(dst, myNet)) {
      const h = hosts.find((x) => x.ip === dst);
      if (!h) return fail(`Tidak ada perangkat dengan IP ${dst} di jaringan lokal.`, hops, 'unreachable');
      return deliver(st, h.node, dst, src, hops, depth, ctx);
    }
    if (!v.gateway) return fail('PC tidak punya default gateway.', hops, 'nogw');
    if (!inSubnet(v.gateway, myNet)) return fail(`Gateway ${v.gateway} tidak satu subnet dengan IP PC.`, hops, 'nogw');
    const g = hosts.find((x) => x.ip === v.gateway);
    if (!g) return fail(`Gateway ${v.gateway} tidak ditemukan di segmen LAN.`, hops, 'nogw');
    return forward(st, g.node, dst, src, [...hops, v.gateway], depth + 1, ctx);
  }

  // --- Router MikroTek (R1 atau R2) ---
  if (isRouter(node)) {
    const r = rtr(st, node);
    const view = routerView(st, node);
    const name = node === 'router' ? 'Router' : node.toUpperCase();
    const rt = lookupRoute(view, dst);
    if (!rt) return fail(`${name} tidak punya rute ke ${dst} (cek /ip route di ${name}).`, hops, 'noroute');
    const iface = rt.type === 'connect' ? rt.gateway : rt.outInterface;
    const hosts = hostsOnSegment(st, segmentOf(st, `${node}:${iface}`));
    let newSrc = src;
    const myIfaceIp = view.addresses.find((a) => a.interface === iface && !a.disabled)?.address.split('/')[0];
    const fromSelf = nodeAddresses(st, node).includes(src);
    if (!fromSelf && !ctx.reply) {
      // Firewall chain forward: paket baru, lalu balasannya (established).
      const inIface = ifaceFor(view, src);
      const vNew = filterVerdict(st, { chain: 'forward', src, dst, proto: SVC.proto, port: SVC.port, inIface, outIface: iface, state: 'new' }, node);
      if (vNew.action !== 'accept') return blocked(vNew, '', hops);
      const vRep = filterVerdict(st, { chain: 'forward', src: dst, dst: src, proto: SVC.proto, port: null, inIface: iface, outIface: inIface, state: 'established' }, node);
      if (vRep.action !== 'accept') {
        return blocked(vRep, 'balasan dari tujuan ikut terblokir; taruh rule accept connection-state=established,related di atasnya', hops);
      }
      const rule = (r.nat || []).find(
        (n) =>
          !n.disabled &&
          n.chain === 'srcnat' &&
          (n.action === 'masquerade' || n.action === 'src-nat') &&
          (!n.outInterface || n.outInterface === iface) &&
          (!n.srcAddress || inSubnet(src, n.srcAddress))
      );
      if (rule) newSrc = rule.action === 'src-nat' ? rule.toAddresses : myIfaceIp;
    }
    let res;
    if (rt.type === 'connect') {
      const h = hosts.find((x) => x.ip === dst);
      if (!h) return fail(`Tidak ada host ${dst} di ${iface} (${name}).`, hops, 'unreachable');
      res = deliver(st, h.node, dst, newSrc, hops, depth, ctx);
    } else {
      const g = hosts.find((x) => x.ip === rt.gateway);
      if (!g) return fail(`Gateway ${rt.gateway} tidak menjawab di ${iface} (${name}).`, hops, 'nogw');
      res = forward(st, g.node, dst, newSrc, [...hops, rt.gateway], depth + 1, ctx);
    }
    // NAT: balasan kembali ke router ini (conntrack), lalu router harus punya jalan ke sumber asli.
    if (res.ok && newSrc !== src && !ctx.reply) {
      const back = forward(st, node, src, dst, [], depth + 1, { reply: true });
      if (!back.ok) {
        return fail(`Balasan dari ${dst} sampai di ${name} (NAT), tetapi ${name} tidak bisa meneruskannya ke ${src}: ${back.reason}`, res.hops, 'noreturn');
      }
    }
    return res;
  }

  // --- ONT (router ISP) ---
  if (node === 'ont') {
    const lan = parseCidr(`${ONT.lanIp}/${ONT.prefix}`);
    if (inSubnet(dst, lan)) {
      const hosts = hostsOnSegment(st, segmentOf(st, firstUpOntLan(st)));
      const h = hosts.find((x) => x.ip === dst);
      if (!h) return fail(`Tidak ada host ${dst} di LAN ONT.`, hops, 'unreachable');
      return deliver(st, h.node, dst, src, hops, depth, ctx);
    }
    if (isPrivate(dst)) return fail(`ONT tidak punya rute ke jaringan privat ${dst}.`, hops, 'noroute');
    if (!inSubnet(src, lan)) {
      return fail(
        `Paket sampai di ONT dengan sumber ${src}, tetapi ONT tidak punya rute balik ke jaringan itu. Aktifkan NAT masquerade di MikroTek (out-interface ke arah ONT).`,
        hops,
        'nonat'
      );
    }
    return { ok: true, node: 'internet', hops: [...hops, '36.85.20.1', '180.240.191.1'], src, internet: true };
  }

  if (node === 'ap') return fail('AP dalam mode Access Point tidak merutekan paket.', hops, 'noroute');
  return fail('Tujuan tidak dapat dijangkau.', hops);
}

function firstUpOntLan(st) {
  for (const p of DEVICES.ont.switchPorts) if (portUp(st, `ont:${p}`)) return `ont:${p}`;
  return 'ont:LAN1';
}

/** Paket tiba di host tujuan; pastikan balasan benar-benar bisa kembali ke sumber. */
function deliver(st, node, dst, src, hops, depth = 0, ctx = {}) {
  const res = { ok: true, node, hops, src };
  if (isRouter(node)) {
    if (!ctx.reply && !nodeAddresses(st, node).includes(src)) {
      const blk = inputCheck(st, node, src, dst, hops);
      if (blk) return blk;
    }
    if (ctx.reply) return res;
    // Router membalas memakai tabel routing-nya sendiri.
    const back = forward(st, node, src, dst, [], depth + 1, { reply: true });
    if (!back.ok) return fail(`${dst} menerima paket, tetapi balasannya tidak bisa kembali ke ${src}: ${back.reason}`, hops, 'noreturn');
    return res;
  }
  if (node === 'ont') {
    if (inSubnet(src, parseCidr(`${ONT.lanIp}/${ONT.prefix}`))) return res;
    return fail(`ONT menerima paket dari ${src}, tetapi tidak punya rute balik ke jaringan itu. Aktifkan NAT masquerade di MikroTek.`, hops, 'nonat');
  }
  if (ctx.reply) return res;
  if (node === 'ap') {
    return inSubnet(src, parseCidr(`${AP.ip}/${AP.prefix}`)) ? res : fail(`${dst} menerima paket, tetapi AP tidak punya gateway ke ${src}.`, hops, 'noreturn');
  }
  // Host akhir (PC): balasan dikirim lewat jalurnya sendiri.
  const back = forward(st, node, src, dst, [], depth + 1, { reply: true });
  if (!back.ok) return fail(`${dst} menerima paket, tetapi balasannya tidak bisa kembali ke ${src}: ${back.reason}`, hops, 'noreturn');
  return res;
}

// ---------------------------------------------------------------------------
// API publik: ping, traceroute, DNS
// ---------------------------------------------------------------------------
export function reach(st, fromNode, dst, svc = SERVICES.ping) {
  const prev = SVC;
  SVC = svc;
  try {
    return reachInner(st, fromNode, dst);
  } finally {
    SVC = prev;
  }
}

function anyRouterIp(st, ip) {
  return routersOf(st).find((d) => nodeAddresses(st, d).includes(ip)) || null;
}

function reachInner(st, fromNode, dst) {
  if (!isIp(dst)) return fail('Alamat tujuan tidak valid.', [], 'invalid');
  if (DEVICES[fromNode]?.kind === 'pc') {
    const v = pcView(st, fromNode);
    if (!v.up) return fail('Kabel jaringan tidak terhubung (media disconnected).', [], 'nolink');
    const hs = pcHotspot(st, fromNode);
    if (hs.captive && !hs.loggedIn && v.ip) {
      const local = inSubnet(dst, parseCidr(`${v.ip}/${v.prefix}`));
      const routerIp = nodeAddresses(st, 'router').includes(dst);
      if (!local && !routerIp) {
        return fail(`Hotspot: ${fromNode.toUpperCase()} belum login. Buka browser laptop dan login di ${hs.loginUrl}`, v.gateway ? [v.gateway] : [], 'hotspot');
      }
    }
  }
  if (dst === '127.0.0.1') return { ok: true, node: fromNode, hops: [] };
  const src = sourceIp(st, fromNode, dst);
  if (!src) {
    if (isRouter(fromNode)) return fail(`no route to host`, [], 'noroute');
    return fail('PC belum punya alamat IP.', [], 'noip');
  }
  if (isRouter(fromNode) && nodeAddresses(st, fromNode).includes(dst)) return { ok: true, node: fromNode, hops: [], src };
  const res = forward(st, fromNode, dst, src, [], 0);
  if (res.ok && res.node === 'internet' && isPrivate(dst)) return fail('Tujuan tidak dapat dijangkau.', res.hops);
  if (res.ok && isRouter(fromNode)) {
    // Balasan untuk paket milik router masuk lewat chain input (established).
    const v = filterVerdict(st, { chain: 'input', src: dst, dst: src, proto: SVC.proto, port: null, inIface: ifaceFor(routerView(st, fromNode), dst), state: 'established' }, fromNode);
    if (v.action !== 'accept') return blocked(v, 'balasan ke router terblokir; tambahkan accept connection-state=established,related', res.hops);
  }
  return { ...res, src };
}

/** Perkiraan waktu (ms) per balasan ping. */
export function latency(res, seq = 0) {
  const jitter = [0.3, 0.8, 0.1, 0.5, 0.2][seq % 5];
  if (res.internet) return Math.round(14 + res.hops.length * 2 + jitter * 6);
  return Math.max(1, Math.round(res.hops.length * 1 + jitter));
}

// Tabel nama domain untuk simulasi DNS.
export const HOSTS = {
  'google.com': '142.251.10.100',
  'www.google.com': '142.251.10.104',
  'mikrotik.com': '159.148.147.196',
  'www.mikrotik.com': '159.148.147.196',
  'detik.com': '203.190.242.211',
  'kemdikbud.go.id': '118.98.223.18',
  'github.com': '20.205.243.166',
  'dns.google': '8.8.8.8',
  'one.one.one.one': '1.1.1.1',
};

function fakeResolve(name) {
  const n = name.toLowerCase().replace(/\.$/, '');
  if (HOSTS[n]) return HOSTS[n];
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(n)) return null;
  let h = 0;
  for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `104.${(h >>> 16) & 127}.${(h >>> 8) & 255}.${(h & 253) + 1}`;
}

/**
 * Resolusi nama dari sudut pandang `fromNode`.
 * Mengembalikan { ok, ip, server, reason }.
 */
export function resolveName(st, fromNode, name) {
  if (isIp(name)) return { ok: true, ip: name, server: null };
  if (DEVICES[fromNode]?.kind === 'pc') {
    const hs = pcHotspot(st, fromNode);
    if (hs.captive && hs.server.dnsName && hs.server.dnsName.toLowerCase() === name.toLowerCase()) {
      return { ok: true, ip: hs.server.address, server: hs.server.address };
    }
  }
  let servers;
  if (isRouter(fromNode)) servers = [...rtr(st, fromNode).dns.servers, ...routerView(st, fromNode).dns.dynamicServers];
  else servers = pcView(st, fromNode).dns;
  if (!servers.length) return { ok: false, reason: 'Tidak ada server DNS yang diset.', code: 'nodns' };

  let lastReason = 'Server DNS tidak menjawab.';
  for (const server of servers) {
    const r = reach(st, fromNode, server, SERVICES.dns);
    if (!r.ok) {
      lastReason = `Server DNS ${server} tidak bisa dijangkau: ${r.reason}`;
      continue;
    }
    const owner = anyRouterIp(st, server);
    if (owner && owner !== fromNode) {
      if (!rtr(st, owner).dns.allowRemoteRequests) {
        lastReason = `Router ${server} menolak query DNS (allow-remote-requests=no).`;
        continue;
      }
      const up = resolveName(st, owner, name);
      if (!up.ok) {
        lastReason = `Router ${server} tidak bisa meneruskan query: ${up.reason}`;
        continue;
      }
      return { ok: true, ip: up.ip, server };
    }
    if (server === ONT.lanIp || r.internet) {
      const ip = fakeResolve(name);
      if (!ip) return { ok: false, reason: `Nama ${name} tidak ditemukan (NXDOMAIN).`, code: 'nxdomain', server };
      return { ok: true, ip, server };
    }
    lastReason = `${server} bukan server DNS.`;
  }
  return { ok: false, reason: lastReason, code: 'dnsfail' };
}

/** Status ringkas untuk HUD/LED. */
export function linkSummary(st) {
  const view = routerView(st);
  return {
    ether1: view.running.ether1,
    ether2: view.running.ether2,
    ether3: view.running.ether3,
  };
}

// ---------------------------------------------------------------------------
// Bandwidth (Simple Queue, rate-limit hotspot, paket ISP)
// ---------------------------------------------------------------------------
export const ISP_PLAN = { down: 50e6, up: 20e6 };

function parseLimit(text) {
  const m = String(text || '').match(/^(\d+)([kKM]?)\/(\d+)([kKM]?)$/);
  if (!m) return null;
  const mult = (u) => ({ '': 1, k: 1e3, K: 1e3, M: 1e6 })[u];
  return { up: Number(m[1]) * mult(m[2]), down: Number(m[3]) * mult(m[4]) };
}

/** Queue pertama (dari atas) yang targetnya cocok dengan laptop. */
export function queueFor(st, pc) {
  const v = pcView(st, pc);
  if (!v.ip) return null;
  const seg = segmentOf(st, `${pc}:eth0`);
  const qs = rtr(st, 'router').queues || [];
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    if (q.disabled) continue;
    const hit = q.target.split(',').some((t) => (parseCidr(t) ? inSubnet(v.ip, t) : seg.has(`router:${t}`)));
    if (hit) return { ...q, index: i };
  }
  return null;
}

/** Kecepatan efektif laptop ke Internet + apa saja yang membatasinya. */
export function pcBandwidth(st, pc) {
  const r = reach(st, pc, '8.8.8.8', SERVICES.https);
  if (!r.ok) return { ok: false, reason: r.reason };
  let down = Math.min(ISP_PLAN.down, 94e6);
  let up = Math.min(ISP_PLAN.up, 94e6);
  const by = [`paket ISP ${ISP_PLAN.down / 1e6}/${ISP_PLAN.up / 1e6} Mbps`];
  const hs = pcHotspot(st, pc);
  if (hs.loggedIn && hs.rate) {
    if (hs.rate.down < down || hs.rate.up < up) by.push(`rate-limit hotspot ${hs.rateLimit}`);
    down = Math.min(down, hs.rate.down);
    up = Math.min(up, hs.rate.up);
  }
  const seg = segmentOf(st, `${pc}:eth0`);
  if (seg.has('lhgA:ether1') && seg.has('lhgB:ether1')) {
    const p = ptpStatus(st);
    const cap = p.throughput * 1e6;
    if (cap < down || cap < up) by.push(`link PtP LHG ${p.throughput} Mbps (sinyal ${p.signal} dBm)`);
    down = Math.min(down, cap);
    up = Math.min(up, cap);
  }
  const q = queueFor(st, pc);
  if (q) {
    const lim = parseLimit(q.maxLimit);
    if (lim) {
      if (lim.down) down = Math.min(down, lim.down);
      if (lim.up) up = Math.min(up, lim.up);
      if (lim.down || lim.up) by.push(`queue "${q.name}" max-limit=${q.maxLimit}`);
    }
  }
  return { ok: true, down, up, by, queue: q };
}
