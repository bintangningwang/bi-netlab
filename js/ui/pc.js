// Panel laptop Jendela 11: pengaturan IPv4 + Command Prompt (ipconfig, ping, tracert, nslookup).

import { el, toast } from './dom.js';
import { createTerminal } from './terminal.js';
import { pcView, reach, resolveName, latency, peerOf, segmentOf, pcHotspot, pcBandwidth, SERVICES } from '../core/netsim.js';
import { setPcConfig, portLabel, RosError, PC_MACS } from '../core/config.js';
import { isIp } from '../core/ip.js';

const MACS = Object.fromEntries(Object.entries(PC_MACS).map(([k, v]) => [k, v.replace(/:/g, '-')]));

export function mountPc(container, store, pc) {
  const name = pc.toUpperCase();
  const status = el('div', { class: 'card' });

  // ---- Form IPv4 ----
  const modeDhcp = el('input', { type: 'radio', name: `${pc}-mode`, value: 'dhcp' });
  const modeStatic = el('input', { type: 'radio', name: `${pc}-mode`, value: 'static' });
  const ip = el('input', { type: 'text', placeholder: '192.168.10.10' });
  const mask = el('input', { type: 'text', placeholder: '255.255.255.0' });
  const gw = el('input', { type: 'text', placeholder: '192.168.10.1' });
  const dns1 = el('input', { type: 'text', placeholder: '192.168.10.1' });
  const dns2 = el('input', { type: 'text', placeholder: '(opsional)' });
  const notice = el('div', { class: 'notice' });
  const staticFields = [ip, mask, gw, dns1, dns2];

  function loadForm() {
    const c = store.get().pcs[pc];
    modeDhcp.checked = c.mode === 'dhcp';
    modeStatic.checked = c.mode === 'static';
    ip.value = c.ip;
    mask.value = c.mask;
    gw.value = c.gateway;
    const [a = '', b = ''] = c.dns.split(',').map((s) => s.trim());
    dns1.value = a;
    dns2.value = b;
    syncDisabled();
  }
  function syncDisabled() {
    for (const f of staticFields) f.disabled = modeDhcp.checked;
  }
  modeDhcp.addEventListener('change', syncDisabled);
  modeStatic.addEventListener('change', syncDisabled);

  function save() {
    try {
      store.update((d) =>
        setPcConfig(d, pc, {
          mode: modeDhcp.checked ? 'dhcp' : 'static',
          ip: ip.value,
          mask: mask.value || '255.255.255.0',
          gateway: gw.value,
          dns: [dns1.value, dns2.value].map((s) => s.trim()).filter(Boolean).join(','),
        })
      );
      notice.className = 'notice ok';
      notice.textContent = 'Pengaturan IP disimpan.';
    } catch (e) {
      if (!(e instanceof RosError)) throw e;
      notice.className = 'notice err';
      notice.textContent = e.message;
    }
  }

  const form = el(
    'div',
    { class: 'card' },
    el('h3', {}, 'Pengaturan IP Ethernet (IPv4)'),
    el('p', { class: 'sub' }, 'Settings › Network & internet › Ethernet › IP assignment › Edit'),
    el(
      'div',
      { class: 'radio-row' },
      el('label', { class: 'check' }, modeDhcp, 'Otomatis (DHCP)'),
      el('label', { class: 'check' }, modeStatic, 'Manual')
    ),
    el(
      'div',
      { class: 'form-grid' },
      el('label', { class: 'field' }, el('span', {}, 'Alamat IP'), ip),
      el('label', { class: 'field' }, el('span', {}, 'Subnet mask'), mask),
      el('label', { class: 'field' }, el('span', {}, 'Gateway'), gw),
      el('label', { class: 'field' }, el('span', {}, 'DNS utama'), dns1),
      el('label', { class: 'field' }, el('span', {}, 'DNS alternatif'), dns2),
      el('button', { class: 'btn primary', onclick: save }, 'Simpan')
    ),
    notice
  );

  // ---- Command Prompt ----
  const cmdHost = el('div', { style: 'display:flex;flex-direction:column;flex:1;min-height:0' });
  const cmdCard = el(
    'div',
    { class: 'pc-cmd' },
    el('div', { class: 'titlebar' }, el('span', {}, `Command Prompt — ${name}`), el('span', {}, 'ipconfig · ping · tracert · nslookup · cls')),
    cmdHost
  );
  const term = createTerminal(cmdHost, {
    prompt: () => 'C:\\Users\\Siswa> ',
    exec: (line) => winCmd(store, pc, line),
    banner: [
      { text: 'Mikrosof Jendela [Versi 11.0.22631]', cls: 'muted' },
      { text: '(c) Mikrosof Korporasi. Semua hak dilindungi.', cls: 'muted' },
      '',
    ],
  });

  const quick = el(
    'div',
    { class: 'actions' },
    ['ipconfig /all', 'ipconfig /renew', 'ping 8.8.8.8', 'nslookup google.com', 'tracert 8.8.8.8', 'curl detik.com', 'speedtest'].map((c) =>
      el('button', { class: 'btn small', onclick: () => term.run(c) }, c)
    )
  );

  container.append(el('div', { class: 'pad' }, status, form, el('div', { class: 'card' }, el('h3', {}, 'Command Prompt'), quick, el('div', { style: 'margin-top:10px' }, cmdCard))));

  function renderStatus() {
    const st = store.get();
    const v = pcView(st, pc);
    const peer = peerOf(st, `${pc}:eth0`);
    const seg = segmentOf(st, `${pc}:eth0`);
    const viaRouter = [...seg].find((p) => p.startsWith('router:'));
    const net = v.up && v.ip ? reach(st, pc, '8.8.8.8').ok : false;
    const hs = pcHotspot(st, pc);
    status.replaceChildren(
      el(
        'div',
        { class: 'pc-head' },
        el('span', { class: 'big' }, `Laptop ${name}`),
        el('span', { class: `badge ${v.up ? 'ok' : 'err'}` }, v.up ? 'Ethernet: terhubung' : 'Ethernet: kabel tidak terpasang'),
        el('span', { class: `badge ${net ? 'ok' : ''}` }, net ? 'Internet: OK' : 'Internet: tidak ada'),
        hs.captive ? el('span', { class: `badge ${hs.loggedIn ? 'ok' : 'err'}` }, hs.loggedIn ? `Hotspot: ${hs.user}` : 'Hotspot: belum login (buka tab Browser)') : null
      ),
      el(
        'p',
        { class: 'sub', style: 'margin:8px 0 0' },
        `Kabel: ${peer ? portLabel(peer) : '—'}${viaRouter ? ` · terhubung ke ${portLabel(viaRouter)}` : ''} · IP aktif: ${v.ip ? `${v.ip}/${v.prefix}` : '—'}${v.apipa ? ' (APIPA — tidak ada DHCP server)' : v.dhcpServer ? ` (DHCP dari ${v.dhcpServer})` : ''} · Gateway: ${v.gateway || '—'} · DNS: ${v.dns.join(', ') || '—'}`
      )
    );
  }

  loadForm();
  renderStatus();
  store.subscribe((_, meta) => {
    renderStatus();
    if (meta.reset || meta.pcForm) loadForm();
  });
  return { term, loadForm };
}

// ---------------------------------------------------------------------------
// Perintah Windows
// ---------------------------------------------------------------------------
const L = (text, cls) => ({ text, cls });

export function winCmd(store, pc, line) {
  const st = store.get();
  const [cmdRaw, ...args] = line.trim().split(/\s+/);
  const cmd = (cmdRaw || '').toLowerCase();
  const v = pcView(st, pc);
  if (!cmd) return { lines: [] };

  switch (cmd) {
    case 'cls':
      return { lines: [], clear: true };
    case 'help':
      return {
        lines: [
          L('Perintah yang tersedia:'),
          L('  ipconfig [/all]       Tampilkan konfigurasi IP'),
          L('  ipconfig /renew       Minta ulang IP dari server DHCP'),
          L('  ping <host> [-n N]    Uji konektivitas'),
          L('  tracert <host>        Lacak rute paket'),
          L('  nslookup <nama>       Uji resolusi DNS'),
          L('  speedtest             Uji kecepatan Internet (Okla CLI)'),
          L('  curl <url>            Coba buka situs (HTTP)'),
          L('  getmac, hostname, cls'),
        ],
      };
    case 'hostname':
      return { lines: [L(`LAB-${pc.toUpperCase()}`)] };
    case 'getmac':
      return { lines: [L(`${MACS[pc]}   \\Device\\Tcpip_{8F3A}`)] };
    case 'ipconfig': {
      const flag = (args[0] || '').toLowerCase();
      if (flag === '/renew' || flag === '/release') {
        if (v.mode !== 'dhcp') return { lines: [L(''), L('An error occurred while renewing interface Ethernet : DHCP is not enabled on this adapter.', 'warn')] };
        if (!v.up) return { lines: [L(''), L('No operation can be performed on Ethernet while it has its media disconnected.', 'warn')] };
        if (flag === '/release') return { lines: [L(''), L('Windows IP Configuration'), L(''), L('   (IP dilepas — simulator otomatis meminta ulang saat ada server DHCP)', 'muted')] };
        const lines = winCmd(store, pc, 'ipconfig').lines;
        if (v.apipa) lines.push(L('# Tidak ada server DHCP yang menjawab — Windows memakai alamat APIPA 169.254.x.x.', 'hint'));
        return { lines };
      }
      const all = flag === '/all';
      const lines = [L(''), L('Windows IP Configuration'), L('')];
      if (all) {
        lines.push(L(`   Host Name . . . . . . . . . . . . : LAB-${pc.toUpperCase()}`), L(''));
      }
      lines.push(L('Ethernet adapter Ethernet:'), L(''));
      if (!v.up) {
        lines.push(L('   Media State . . . . . . . . . . . : Media disconnected'));
      } else {
        lines.push(L('   Connection-specific DNS Suffix  . :'));
        if (all) {
          lines.push(L('   Description . . . . . . . . . . . : RealTech Gaming GbE Controller'));
          lines.push(L(`   Physical Address. . . . . . . . . : ${MACS[pc]}`));
          lines.push(L(`   DHCP Enabled. . . . . . . . . . . : ${v.mode === 'dhcp' ? 'Yes' : 'No'}`));
        }
        if (v.ip) {
          lines.push(L(`   ${v.apipa ? 'Autoconfiguration IPv4 Address' : 'IPv4 Address'}. . . . . . . . . . . : ${v.ip}`));
          lines.push(L(`   Subnet Mask . . . . . . . . . . . : ${v.mask}`));
        }
        lines.push(L(`   Default Gateway . . . . . . . . . : ${v.gateway}`));
        if (all) {
          if (v.dhcpServer) {
            lines.push(L(`   Lease Obtained. . . . . . . . . . : ${new Date().toLocaleString('en-US')}`));
            lines.push(L(`   DHCP Server . . . . . . . . . . . : ${v.dhcpServer}`));
          }
          v.dns.forEach((d, i) => lines.push(L(i ? `                                       ${d}` : `   DNS Servers . . . . . . . . . . . : ${d}`)));
        }
      }
      return { lines };
    }
    case 'ping': {
      const target = args.find((a) => !a.startsWith('-') && !/^\d+$/.test(a)) || args.find((a) => isIp(a));
      const nIdx = args.findIndex((a) => a.toLowerCase() === '-n');
      const count = Math.min(Math.max(nIdx >= 0 ? Number(args[nIdx + 1]) || 4 : 4, 1), 10);
      if (!target) return { lines: [L('Usage: ping <host> [-n count]')] };
      let ipAddr = target;
      let label = target;
      if (!isIp(target)) {
        const r = resolveName(st, pc, target);
        if (!r.ok) {
          return { lines: [L(`Ping request could not find host ${target}. Please check the name and try again.`, 'warn'), L(`# ${r.reason}`, 'hint')] };
        }
        ipAddr = r.ip;
        label = `${target} [${r.ip}]`;
      }
      if (!v.up || !v.ip) {
        return { lines: [L(`Pinging ${label} with 32 bytes of data:`), L('PING: transmit failed. General failure.', 'warn'), L(`# ${!v.up ? 'Kabel jaringan tidak terpasang.' : 'PC belum punya alamat IP.'}`, 'hint')] };
      }
      const res = reach(st, pc, ipAddr);
      const stream = [];
      const times = [];
      for (let i = 0; i < count; i++) {
        if (res.ok) {
          const t = latency(res, i);
          times.push(t);
          const ttl = res.internet ? 117 : res.node === 'router' ? 64 : 128;
          stream.push(L(`Reply from ${ipAddr}: bytes=32 time${t < 1 ? '<1' : '='}${t}ms TTL=${ttl}`));
        } else if (['nogw', 'noroute'].includes(res.code) && v.gateway && res.hops.length === 0) {
          stream.push(L(`Reply from ${v.ip}: Destination host unreachable.`, 'warn'));
        } else {
          stream.push(L('Request timed out.', 'warn'));
        }
      }
      const recv = times.length;
      stream.push(L(''), L(`Ping statistics for ${ipAddr}:`));
      stream.push(L(`    Packets: Sent = ${count}, Received = ${recv}, Lost = ${count - recv} (${Math.round(((count - recv) / count) * 100)}% loss),`, recv ? 'ok' : 'warn'));
      if (recv) {
        stream.push(L('Approximate round trip times in milli-seconds:'));
        stream.push(L(`    Minimum = ${Math.min(...times)}ms, Maximum = ${Math.max(...times)}ms, Average = ${Math.round(times.reduce((a, b) => a + b, 0) / recv)}ms`));
      } else stream.push(L(`# ${res.reason}`, 'hint'));
      return { lines: [L(''), L(`Pinging ${label} with 32 bytes of data:`)], stream, delay: 420 };
    }
    case 'tracert': {
      const target = args.find((a) => !a.startsWith('-'));
      if (!target) return { lines: [L('Usage: tracert <host>')] };
      let ipAddr = target;
      if (!isIp(target)) {
        const r = resolveName(st, pc, target);
        if (!r.ok) return { lines: [L(`Unable to resolve target system name ${target}.`, 'warn'), L(`# ${r.reason}`, 'hint')] };
        ipAddr = r.ip;
      }
      const res = reach(st, pc, ipAddr);
      const stream = [];
      const hops = [...(res.hops || [])];
      hops.forEach((h, i) => {
        const t = i === 0 ? '<1 ms' : `${String(i * 3 + 1).padStart(2)} ms`;
        stream.push(L(`  ${String(i + 1).padStart(2)}    ${t.padStart(5)}    ${t.padStart(5)}    ${t.padStart(5)}  ${h}`));
      });
      if (res.ok) {
        const t = `${latency(res)} ms`;
        stream.push(L(`  ${String(hops.length + 1).padStart(2)}    ${t.padStart(5)}    ${t.padStart(5)}    ${t.padStart(5)}  ${ipAddr}`));
      } else {
        for (let i = 0; i < 3; i++) stream.push(L(`  ${String(hops.length + 1 + i).padStart(2)}       *        *        *     Request timed out.`, 'warn'));
        stream.push(L(`# ${res.reason}`, 'hint'));
      }
      stream.push(L(''), L('Trace complete.'));
      return { lines: [L(''), L(`Tracing route to ${target}${target !== ipAddr ? ` [${ipAddr}]` : ''}`), L('over a maximum of 30 hops:'), L('')], stream, delay: 380 };
    }
    case 'nslookup': {
      const target = args[0];
      if (!target) return { lines: [L('Usage: nslookup <nama>')] };
      const server = v.dns[0];
      if (!server) return { lines: [L('*** Default servers are not available', 'warn'), L('# PC belum punya server DNS.', 'hint')] };
      const r = resolveName(st, pc, target);
      const head = [L(`Server:  UnKnown`), L(`Address:  ${r.server || server}`), L('')];
      if (!r.ok) {
        if (r.code === 'nxdomain') return { lines: [...head, L(`*** UnKnown can't find ${target}: Non-existent domain`, 'warn')] };
        return { lines: [L(`DNS request timed out.`, 'warn'), L('    timeout was 2 seconds.', 'warn'), ...head, L(`*** Request to UnKnown timed-out`, 'warn'), L(`# ${r.reason}`, 'hint')] };
      }
      return { lines: [...head, L('Non-authoritative answer:'), L(`Name:    ${target}`), L(`Address:  ${r.ip}`, 'ok')] };
    }
    case 'speedtest': {
      const b = pcBandwidth(st, pc);
      if (!b.ok) return { lines: [L(''), L('   Speedtes by Okla'), L(''), L('[error] Cannot retrieve speedtest configuration', 'warn'), L(`# ${b.reason}`, 'hint')] };
      const mb = (x) => (x / 1e6).toFixed(2).padStart(7);
      return {
        lines: [L(''), L('   Speedtes by Okla'), L(''), L('     Server: Telkon Indonesia - Jakarta (id: 7582)'), L('        ISP: Telkon Indonesia')],
        stream: [
          L(`Idle Latency:    ${latency({ internet: true, hops: [1, 2, 3] })}.00 ms`),
          L(`    Download: ${mb(b.down * 0.96)} Mbps (data used: ${Math.round((b.down * 0.96 * 10) / 8e6)} MB)`, 'ok'),
          L(`      Upload: ${mb(b.up * 0.95)} Mbps (data used: ${Math.round((b.up * 0.95 * 10) / 8e6)} MB)`, 'ok'),
          L(` Packet Loss:     0.0%`),
          L(`# Dibatasi oleh: ${b.by.join(' → ')}`, 'hint'),
        ],
        delay: 600,
      };
    }
    case 'curl': {
      const target = (args.find((a) => !a.startsWith('-')) || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!target) return { lines: [L('curl: try \'curl --help\' for more information')] };
      let ipAddr = target;
      if (!isIp(target)) {
        const r = resolveName(st, pc, target);
        if (!r.ok) return { lines: [L(`curl: (6) Could not resolve host: ${target}`, 'warn'), L(`# ${r.reason}`, 'hint')] };
        ipAddr = r.ip;
      }
      const r = reach(st, pc, ipAddr, SERVICES.http);
      if (!r.ok) return { lines: [L(`curl: (28) Failed to connect to ${target} port 80 after 21000 ms: Timed out`, 'warn'), L(`# ${r.reason}`, 'hint')] };
      return { lines: [L(`HTTP/1.1 200 OK  (${target} → ${ipAddr})`, 'ok')] };
    }
    default:
      return { lines: [L(`'${cmdRaw}' is not recognized as an internal or external command,`, 'warn'), L('operable program or batch file. Ketik "help".', 'warn')] };
  }
}

export { toast };
