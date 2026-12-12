// Modul praktikum + penilaian otomatis. Setiap langkah punya poin, status, dan petunjuk.

import { routerView, pcView, segmentOf, reach, resolveName, portUp, dhcpServerView, hotspotView, pcHotspot, SERVICES, HOSTS, addressListMembers, queueFor, pcBandwidth, ISP_PLAN, filterVerdict } from './netsim.js';
import { cableAt, ONT, parseRanges, parseRate, setLhgWireless, setLhgBridge, setLhgAzimuth, checkLogin, checkService, setSwitchPort } from './config.js';
import { ptpStatus, PTP } from './ptp.js';
import { inSubnet, ipToInt, parseCidr } from './ip.js';

export const MODULES = [
  {
    id: 'm01',
    code: 'Modul 01',
    title: 'Gateway Internet Dasar & NAT Masquerade',
    level: 'Dasar',
    minutes: 25,
    summary:
      'Sambungkan ONT ke ether1 MikroTek, ambil IP WAN lewat DHCP dari ONT, beri alamat LAN 192.168.10.1/24 di ether2, aktifkan DNS untuk klien, pasang NAT masquerade, lalu atur Laptop PC1 sampai bisa ping 8.8.8.8 dan membuka google.com.',
    topology: [
      'Internet ── fiber ── ONT HG8245 (mode router, LAN 192.168.100.1/24, DHCP aktif)',
      'ONT LAN1 ──► ether1 MikroTek (DHCP client → 192.168.100.x/24)',
      'ether2 MikroTek 192.168.10.1/24 ──► (AP TL-WR840 sebagai switch, opsional) ──► PC1 192.168.10.10/24',
    ],
    solution: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/interface set ether1 comment=Internet',
    ],
    note: 'Kenapa perlu NAT? ONT hanya mengenal jaringannya sendiri (192.168.100.0/24). Paket dari 192.168.10.0/24 harus "menyamar" memakai IP ether1 agar balasannya bisa kembali.',
    pc: { pc: 'pc1', mode: 'static', ip: '192.168.10.10', mask: '255.255.255.0', gateway: '192.168.10.1', dns: '192.168.10.1' },
    pcNote: 'Laptop PC1: IP 192.168.10.10, mask 255.255.255.0, gateway 192.168.10.1, DNS 192.168.10.1',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'cable-wan',
        points: 10,
        title: 'Kabel ONT (port LAN) → ether1',
        hint: 'Di meja 3D klik port LAN1 pada ONT, lalu klik ether1 pada hAPi mini. Bisa juga lewat menu "Pasang kabel".',
        check: (st) => {
          const seg = segmentOf(st, 'router:ether1');
          return [...seg].some((p) => p.startsWith('ont:LAN'));
        },
      },
      {
        id: 'cable-lan',
        points: 10,
        title: 'Kabel ether2 → Laptop PC1 (langsung atau lewat AP)',
        hint: 'Sambungkan ether2 ke port LAN AP, lalu port LAN AP lain ke PC1. Atau langsung ether2 → PC1.',
        check: (st) => segmentOf(st, 'router:ether2').has('pc1:eth0'),
      },
      {
        id: 'wan-ip',
        points: 15,
        title: 'ether1 mendapat IP dari ONT (192.168.100.x/24)',
        hint: '/ip dhcp-client add interface=ether1 disabled=no  — lalu cek dengan /ip dhcp-client print (status harus bound).',
        check: (st) => {
          const v = routerView(st);
          return v.addresses.some(
            (a) => a.interface === 'ether1' && !a.disabled && inSubnet(a.address.split('/')[0], '192.168.100.0/24') && a.address !== '192.168.100.1/24'
          ) && v.running.ether1;
        },
      },
      {
        id: 'default-route',
        points: 10,
        title: 'Default route aktif ke 192.168.100.1',
        hint: 'DHCP client dengan add-default-route=yes membuatnya otomatis. Kalau pakai IP statis: /ip route add gateway=192.168.100.1',
        check: (st) =>
          routerView(st).routes.some((r) => r.dstAddress === '0.0.0.0/0' && r.selected && r.gateway === ONT.lanIp),
      },
      {
        id: 'lan-ip',
        points: 10,
        title: 'IP LAN 192.168.10.1/24 di ether2',
        hint: '/ip address add address=192.168.10.1/24 interface=ether2',
        check: (st) =>
          st.router.addresses.some((a) => a.address === '192.168.10.1/24' && a.interface === 'ether2' && !a.disabled),
      },
      {
        id: 'dns',
        points: 10,
        title: 'DNS: server terisi & allow-remote-requests=yes',
        hint: '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
        check: (st) => {
          const v = routerView(st);
          return v.dns.allowRemoteRequests && (v.dns.servers.length > 0 || v.dns.dynamicServers.length > 0);
        },
      },
      {
        id: 'nat',
        points: 15,
        title: 'NAT srcnat masquerade keluar lewat ether1',
        hint: '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
        check: (st) =>
          st.router.nat.some(
            (n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade' && (n.outInterface === 'ether1' || (!n.outInterface && n.srcAddress))
          ),
      },
      {
        id: 'pc-ip',
        points: 10,
        title: 'PC1: IP 192.168.10.10/24, gateway & DNS 192.168.10.1',
        hint: 'Buka tab "Laptop PC1" → Pengaturan IP → Manual, isi sesuai topologi.',
        check: (st) => {
          const p = pcView(st, 'pc1');
          return p.mode === 'static' && p.ip === '192.168.10.10' && p.prefix === 24 && p.gateway === '192.168.10.1' && p.dns.includes('192.168.10.1');
        },
      },
      {
        id: 'test',
        points: 10,
        title: 'Uji akhir: PC1 bisa ping 8.8.8.8 dan resolve google.com',
        hint: 'Di Command Prompt PC1 jalankan: ping 8.8.8.8 lalu nslookup google.com',
        check: (st) => reach(st, 'pc1', '8.8.8.8').ok && resolveName(st, 'pc1', 'google.com').ok,
      },
    ],
  },
  {
    id: 'm02',
    code: 'Modul 02',
    title: 'DHCP Server untuk LAN',
    level: 'Dasar',
    minutes: 30,
    summary:
      'Lanjutan Modul 01. Daripada mengisi IP laptop satu per satu, MikroTek membagikan IP otomatis: buat pool 192.168.10.100–200, pasang DHCP server di ether2, isi network (gateway & DNS), lalu ubah Laptop PC1 ke mode Otomatis (DHCP) sampai mendapat IP dan bisa ke Internet.',
    topology: [
      'Internet ── ONT (192.168.100.1) ──► ether1 (DHCP client)  [sama seperti Modul 01]',
      'ether2 192.168.10.1/24 + DHCP Server (pool 192.168.10.100-192.168.10.200)',
      '        └─► AP TL-WR840 (switch) ──► PC1 & PC2 (IP otomatis, gateway & DNS 192.168.10.1)',
    ],
    note: 'Kenapa pool tidak dimulai dari .2? Alamat kecil biasanya disisakan untuk perangkat statis (printer, server, AP). Server DHCP juga butuh IP di interface yang sama subnetnya dengan pool — kalau tidak, statusnya invalid.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
    ],
    solution: [
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
      '/ip dhcp-server lease print',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Laptop PC1 & PC2: Pengaturan IP → Otomatis (DHCP) → Simpan',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Dasar Modul 01 aktif: Internet router, IP LAN, NAT',
        hint: 'Kerjakan ulang Modul 01 (atau tekan "Terapkan prasyarat"). Router harus bisa ping 8.8.8.8 dan ether2 = 192.168.10.1/24.',
        check: (st) =>
          reach(st, 'router', '8.8.8.8').ok &&
          st.router.addresses.some((a) => a.address === '192.168.10.1/24' && a.interface === 'ether2' && !a.disabled) &&
          st.router.nat.some((n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade'),
      },
      {
        id: 'pool',
        points: 15,
        title: 'IP pool di 192.168.10.0/24 yang tidak memuat 192.168.10.1',
        hint: '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
        check: (st) =>
          st.router.pools.some((p) => {
            const r = parseRanges(p.ranges) || [];
            const gw = ipToInt('192.168.10.1');
            return r.length && r.every((x) => inSubnet(x.from, '192.168.10.0/24') && inSubnet(x.to, '192.168.10.0/24') && !(x.from <= gw && gw <= x.to));
          }),
      },
      {
        id: 'server',
        points: 20,
        title: 'DHCP server di ether2 memakai pool tersebut, aktif & valid',
        hint: '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no  — ingat: default RouterOZ v6 adalah disabled=yes.',
        check: (st) => dhcpServerView(st).some((d) => d.interface === 'ether2' && !d.disabled && d.status === 'ok' && d.addressPool !== 'static-only'),
      },
      {
        id: 'network',
        points: 15,
        title: 'DHCP network 192.168.10.0/24: gateway & DNS 192.168.10.1',
        hint: '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
        check: (st) =>
          st.router.dhcpNetworks.some((n) => n.address === '192.168.10.0/24' && n.gateway === '192.168.10.1' && n.dnsServer.split(',').includes('192.168.10.1')),
      },
      {
        id: 'dns',
        points: 10,
        title: 'DNS router melayani klien (allow-remote-requests=yes)',
        hint: '/ip dns set allow-remote-requests=yes',
        check: (st) => {
          const v = routerView(st);
          return v.dns.allowRemoteRequests && (v.dns.servers.length > 0 || v.dns.dynamicServers.length > 0);
        },
      },
      {
        id: 'pc-dhcp',
        points: 15,
        title: 'PC1 mode Otomatis (DHCP) & mendapat IP dari pool',
        hint: 'Tab "Laptop PC1" → Otomatis (DHCP) → Simpan. Cek dengan ipconfig /all (DHCP Server harus 192.168.10.1).',
        check: (st) => {
          const p = pcView(st, 'pc1');
          return p.mode === 'dhcp' && p.dhcpServer === '192.168.10.1' && inSubnet(p.ip, '192.168.10.0/24');
        },
      },
      {
        id: 'test',
        points: 15,
        title: 'Uji akhir: PC1 (DHCP) bisa ping 8.8.8.8 dan resolve google.com',
        hint: 'Kalau IP sudah dapat tapi tidak bisa internet, cek gateway & dns-server di /ip dhcp-server network.',
        check: (st) => pcView(st, 'pc1').mode === 'dhcp' && reach(st, 'pc1', '8.8.8.8').ok && resolveName(st, 'pc1', 'google.com').ok,
      },
    ],
  },

  {
    id: 'm03',
    code: 'Modul 03',
    title: 'Hotspot Login & Batas Kecepatan',
    level: 'Menengah',
    minutes: 35,
    summary:
      'Lanjutan Modul 02. Jadikan LAN di ether2 sebuah hotspot: laptop harus login lewat halaman web sebelum bisa ke Internet. Buat server profile dengan dns-name login.lab, server hotspot di ether2, user profile dengan rate-limit, dan user untuk siswa. Lalu login dari browser Laptop PC1.',
    topology: [
      'Internet ── ONT ──► ether1 (DHCP client, NAT)            [Modul 01]',
      'ether2 192.168.10.1/24 + DHCP Server 192.168.10.100-200   [Modul 02]',
      '       + Hotspot hs-lab (dns-name login.lab) ──► AP ──► PC1 / PC2 (wajib login)',
    ],
    note: 'rate-limit ditulis "upload/download" dari sisi klien, misalnya 1M/2M = upload 1 Mbps, download 2 Mbps. shared-users=1 artinya satu akun hanya boleh dipakai satu perangkat sekaligus.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/ip hotspot profile add name=hsprof-lab dns-name=login.lab',
      '/ip hotspot add name=hs-lab interface=ether2 address-pool=dhcp-lan profile=hsprof-lab disabled=no',
      '/ip hotspot user profile add name=siswa rate-limit=1M/2M shared-users=1',
      '/ip hotspot user add name=siswa1 password=lab123 profile=siswa',
      '/ip hotspot active print',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    login: { pc: 'pc1', user: 'siswa1', password: 'lab123' },
    pcNote: 'Laptop PC1: tab Browser → buka situs apa saja → login siswa1 / lab123',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Dasar Modul 01–02 aktif: Internet, NAT, DHCP server di ether2',
        hint: 'Tekan "Terapkan prasyarat" bila ingin langsung mulai dari hotspot.',
        check: (st) =>
          reach(st, 'router', '8.8.8.8').ok &&
          st.router.nat.some((n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade') &&
          dhcpServerView(st).some((d) => d.interface === 'ether2' && !d.disabled && d.status === 'ok'),
      },
      {
        id: 'profile',
        points: 10,
        title: 'Server profile dengan dns-name (mis. login.lab)',
        hint: '/ip hotspot profile add name=hsprof-lab dns-name=login.lab',
        check: (st) => st.router.hotspotProfiles.some((p) => p.dnsName),
      },
      {
        id: 'server',
        points: 20,
        title: 'Hotspot server aktif di ether2 memakai profile ber-dns-name',
        hint: '/ip hotspot add name=hs-lab interface=ether2 address-pool=dhcp-lan profile=hsprof-lab disabled=no',
        check: (st) => hotspotView(st).some((h) => h.interface === 'ether2' && !h.disabled && h.status === 'ok' && h.dnsName),
      },
      {
        id: 'uprofile',
        points: 15,
        title: 'User profile dengan rate-limit & shared-users=1',
        hint: '/ip hotspot user profile add name=siswa rate-limit=1M/2M shared-users=1',
        check: (st) => st.router.hotspotUserProfiles.some((p) => parseRate(p.rateLimit) && p.sharedUsers === 1),
      },
      {
        id: 'user',
        points: 15,
        title: 'User hotspot ber-password memakai profile tersebut',
        hint: '/ip hotspot user add name=siswa1 password=lab123 profile=siswa',
        check: (st) =>
          st.router.hotspotUsers.some((u) => !u.disabled && u.password && parseRate(st.router.hotspotUserProfiles.find((p) => p.name === u.profile)?.rateLimit)),
      },
      {
        id: 'login',
        points: 15,
        title: 'PC1 login lewat halaman hotspot dengan user ber-rate-limit',
        hint: 'Tab "Browser" (di Laptop PC1) → buka http://login.lab atau situs apa saja → isi username & password.',
        check: (st) => {
          const h = pcHotspot(st, 'pc1');
          return h.loggedIn && !!h.rate;
        },
      },
      {
        id: 'test',
        points: 15,
        title: 'Uji akhir: setelah login, PC1 bisa ping 8.8.8.8 dan resolve google.com',
        hint: 'Sebelum login, ping 8.8.8.8 harus gagal (diblokir hotspot). Setelah login harus berhasil.',
        check: (st) => pcHotspot(st, 'pc1').loggedIn && reach(st, 'pc1', '8.8.8.8').ok && resolveName(st, 'pc1', 'google.com').ok,
      },
    ],
  },

  {
    id: 'm04',
    code: 'Modul 04',
    title: 'Firewall Filter: Blokir Situs & Lindungi Router',
    level: 'Menengah',
    minutes: 40,
    summary:
      'Lanjutan Modul 02. Blokir detik.com untuk seluruh LAN memakai address-list, lalu lindungi router dari arah Internet (ether1) tanpa memutus koneksi router sendiri. Kuncinya: urutan rule dan connection-state=established,related.',
    topology: [
      'Internet ── ONT ──► ether1  ◄── chain=input: drop dari WAN, kecuali balasan (established,related)',
      'ether2 LAN 192.168.10.0/24 ──► chain=forward: drop dst-address-list=situs-terlarang',
      '        └─► AP ──► PC1 / PC2 (DHCP)',
    ],
    note: 'chain=input = paket untuk router itu sendiri (ping ke router, WinBocks, DNS). chain=forward = paket yang melewati router (laptop ke Internet). Rule dibaca dari atas; paket yang tidak cocok dengan rule apa pun diterima.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/ip firewall address-list add list=situs-terlarang address=detik.com',
      '/ip firewall filter add chain=forward action=drop dst-address-list=situs-terlarang comment="Blokir situs"',
      '/ip firewall filter add chain=input action=accept connection-state=established,related comment="Balasan untuk router"',
      '/ip firewall filter add chain=input action=drop in-interface=ether1 comment="Lindungi router dari WAN"',
      '/ip firewall filter print',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Uji dari Laptop PC1: curl google.com (berhasil) dan curl detik.com (harus diblokir)',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Dasar Modul 01–02 aktif: Internet, NAT, DHCP di ether2',
        hint: 'Tekan "Terapkan prasyarat" untuk langsung mulai dari firewall.',
        check: (st) =>
          st.router.nat.some((n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade') &&
          dhcpServerView(st).some((d) => d.interface === 'ether2' && !d.disabled && d.status === 'ok') &&
          !!routerView(st).routes.find((r) => r.dstAddress === '0.0.0.0/0' && r.selected),
      },
      {
        id: 'addrlist',
        points: 10,
        title: 'Address-list berisi detik.com',
        hint: '/ip firewall address-list add list=situs-terlarang address=detik.com',
        check: (st) => st.router.addressLists.some((a) => !a.disabled && addressListMembers(st, a.list).includes(HOSTS['detik.com'])),
      },
      {
        id: 'fw-block',
        points: 15,
        title: 'Rule forward drop ke address-list tersebut',
        hint: '/ip firewall filter add chain=forward action=drop dst-address-list=situs-terlarang',
        check: (st) =>
          st.router.filter.some(
            (r) => !r.disabled && r.chain === 'forward' && ['drop', 'reject'].includes(r.action) && r.dstAddressList && addressListMembers(st, r.dstAddressList).includes(HOSTS['detik.com'])
          ),
      },
      {
        id: 'input-est',
        points: 15,
        title: 'Rule input accept established,related berada di atas rule drop input',
        hint: '/ip firewall filter add chain=input action=accept connection-state=established,related  — lalu pastikan urutannya di atas rule drop (pakai move atau place-before).',
        check: (st) => {
          const rules = st.router.filter;
          const acc = rules.findIndex((r) => !r.disabled && r.chain === 'input' && r.action === 'accept' && r.connectionState.split(',').includes('established'));
          const drop = rules.findIndex((r) => !r.disabled && r.chain === 'input' && ['drop', 'reject'].includes(r.action));
          return acc >= 0 && (drop < 0 || acc < drop);
        },
      },
      {
        id: 'input-drop',
        points: 15,
        title: 'Rule input drop untuk paket dari ether1 (WAN)',
        hint: '/ip firewall filter add chain=input action=drop in-interface=ether1',
        check: (st) => st.router.filter.some((r) => !r.disabled && r.chain === 'input' && ['drop', 'reject'].includes(r.action) && r.inInterface === 'ether1' && !r.connectionState),
      },
      {
        id: 'still-ok',
        points: 15,
        title: 'Router tetap bisa ping 8.8.8.8 dan PC1 tetap bisa membuka google.com',
        hint: 'Kalau router tidak bisa ping lagi, berarti balasan dari Internet ikut di-drop: rule accept established,related harus di atas.',
        check: (st) =>
          reach(st, 'router', '8.8.8.8').ok &&
          resolveName(st, 'pc1', 'google.com').ok &&
          reach(st, 'pc1', HOSTS['google.com'], SERVICES.http).ok,
      },
      {
        id: 'test',
        points: 20,
        title: 'Uji akhir: detik.com tidak bisa dibuka dari PC1',
        hint: 'Di Command Prompt PC1: curl detik.com harus gagal, curl google.com harus berhasil.',
        check: (st) => {
          const r = reach(st, 'pc1', HOSTS['detik.com'], SERVICES.http);
          return !r.ok && ['firewall', 'reject'].includes(r.code) && reach(st, 'pc1', HOSTS['google.com'], SERVICES.http).ok;
        },
      },
    ],
  },
  {
    id: 'm05',
    code: 'Modul 05',
    title: 'Simple Queue: Bagi Bandwidth per IP & per LAN',
    level: 'Menengah',
    minutes: 30,
    summary:
      'Lanjutan Modul 02. Paket ISP lab 50/20 Mbps. Batasi Laptop PC1 (192.168.10.100) maksimal upload 2 Mbps / download 5 Mbps, dan sisa LAN 192.168.10.0/24 maksimal 10/20 Mbps. Buktikan dengan speedtest di kedua laptop.',
    topology: [
      'Internet (paket 50/20 Mbps) ── ONT ──► ether1',
      'ether2 LAN 192.168.10.0/24 ──► AP ──► PC1 192.168.10.100 (queue "pc1" 2M/5M)',
      '                                └──► PC2 192.168.10.101 (queue "lan" 10M/20M)',
    ],
    note: 'max-limit ditulis upload/download dari sisi target. Simple queue diperiksa dari atas dan hanya queue pertama yang cocok yang dipakai — jadi queue khusus PC1 harus di atas queue seluruh LAN.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/queue simple add name=pc1 target=192.168.10.100/32 max-limit=2M/5M',
      '/queue simple add name=lan target=192.168.10.0/24 max-limit=10M/20M',
      '/queue simple print',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Laptop PC1 & PC2 (DHCP): jalankan speedtest di Command Prompt masing-masing',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Dasar Modul 01–02 aktif & PC1/PC2 dapat IP DHCP',
        hint: 'Tekan "Terapkan prasyarat". PC1 harus 192.168.10.100 dan PC2 192.168.10.101.',
        check: (st) => pcView(st, 'pc1').ip === '192.168.10.100' && pcView(st, 'pc2').ip === '192.168.10.101' && reach(st, 'pc1', '8.8.8.8').ok,
      },
      {
        id: 'q-pc1',
        points: 20,
        title: 'Queue untuk 192.168.10.100/32 dengan max-limit 2M/5M',
        hint: '/queue simple add name=pc1 target=192.168.10.100/32 max-limit=2M/5M',
        check: (st) => st.router.queues.some((q) => !q.disabled && q.target === '192.168.10.100/32' && q.maxLimit === '2M/5M'),
      },
      {
        id: 'q-lan',
        points: 20,
        title: 'Queue untuk seluruh LAN (192.168.10.0/24) dengan max-limit 10M/20M',
        hint: '/queue simple add name=lan target=192.168.10.0/24 max-limit=10M/20M',
        check: (st) => st.router.queues.some((q) => !q.disabled && (q.target === '192.168.10.0/24' || q.target === 'ether2') && q.maxLimit === '10M/20M'),
      },
      {
        id: 'order',
        points: 15,
        title: 'Urutan benar: queue PC1 berada di atas queue LAN',
        hint: 'Kalau queue LAN di atas, PC1 ikut kena 10M/20M. Perbaiki dengan /queue simple move <nomor-pc1> 0',
        check: (st) => {
          const q = queueFor(st, 'pc1');
          return !!q && q.target === '192.168.10.100/32';
        },
      },
      {
        id: 'pc1-speed',
        points: 15,
        title: 'Speedtest PC1 dibatasi 5 Mbps download / 2 Mbps upload',
        hint: 'Command Prompt PC1: speedtest',
        check: (st) => {
          const b = pcBandwidth(st, 'pc1');
          return b.ok && b.down === 5e6 && b.up === 2e6;
        },
      },
      {
        id: 'test',
        points: 20,
        title: 'Uji akhir: PC2 dibatasi 20/10 Mbps (queue LAN), bukan 50/20 Mbps',
        hint: 'Command Prompt PC2: speedtest. Download harus ±20 Mbps.',
        check: (st) => {
          const b = pcBandwidth(st, 'pc2');
          return b.ok && b.down === 20e6 && b.up === 10e6 && b.down < ISP_PLAN.down;
        },
      },
    ],
  },

  {
    id: 'm06',
    code: 'Modul 06',
    title: 'Wireless PtP LHG Lima: Sambungkan Gedung B',
    level: 'Lanjut',
    minutes: 45,
    summary:
      'Gedung B berjarak 1.5 km. Sambungkan lewat sepasang MikroTek LHG Lima: LHG-A (mode bridge) di Gedung A terhubung ke ether3 router, LHG-B (mode station-bridge) di Gedung B terhubung ke Laptop PC3. Samakan SSID, protokol, dan WPA2, arahkan kedua antena, buat bridge L2, lalu beri jaringan 192.168.20.0/24 untuk Gedung B.',
    topology: [
      'Internet ── ONT ──► ether1 MikroTek (DHCP client, NAT)            [Modul 01]',
      'ether3 192.168.20.1/24 ──PoE──► LHG-A (bridge, ssid PTP-LAB, WPA2)',
      '        ~~~~~ 5 GHz · 1.5 km ~~~~~► LHG-B (station-bridge) ──PoE──► PC3 192.168.20.10/24',
    ],
    note: 'Mode station biasa hanya bekerja di layer 3 (tidak bisa mem-bridge MAC laptop di belakangnya) — untuk PtP transparan pakai station-bridge di sisi klien. Beamwidth LHG Lima hanya ±7°, jadi meleset beberapa derajat saja sinyal turun drastis.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
    ],
    solution: [
      '/ip address add address=192.168.20.1/24 interface=ether3 comment=GedungB',
      '# LHG-A: /interface wireless security-profiles add name=ptp mode=dynamic-keys authentication-types=wpa2-psk wpa2-pre-shared-key=ptplab2026',
      '# LHG-A: /interface wireless set wlan1 mode=bridge ssid=PTP-LAB frequency=5180 wireless-protocol=nv2 security-profile=ptp disabled=no',
      '# LHG-B: /interface wireless set wlan1 mode=station-bridge ssid=PTP-LAB wireless-protocol=nv2 security-profile=ptp disabled=no',
      '# LHG-A & LHG-B: /interface bridge add name=bridge1 ; /interface bridge port add bridge=bridge1 interface=ether1 ; ... interface=wlan1',
      `# Arahkan antena: LHG-A azimuth ${PTP.bearing.lhgA}°, LHG-B azimuth ${PTP.bearing.lhgB}°`,
    ],
    applyExtra: (d) => {
      const w = { ssid: 'PTP-LAB', frequency: 5180, protocol: 'nv2', channelWidth: '20mhz', security: 'wpa2-psk', key: 'ptplab2026', disabled: false };
      setLhgWireless(d, 'lhgA', { ...w, mode: 'bridge' });
      setLhgWireless(d, 'lhgB', { ...w, mode: 'station-bridge' });
      for (const id of ['lhgA', 'lhgB']) {
        setLhgBridge(d, id, ['ether1', 'wlan1']);
        setLhgAzimuth(d, id, PTP.bearing[id]);
      }
    },
    pc: { pc: 'pc3', mode: 'static', ip: '192.168.20.10', mask: '255.255.255.0', gateway: '192.168.20.1', dns: '192.168.20.1' },
    pcList: ['pc3'],
    pcNote: 'Laptop PC3: IP 192.168.20.10, mask 255.255.255.0, gateway & DNS 192.168.20.1',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['router:ether3', 'lhgA:ether1', 'abu'],
      ['lhgB:ether1', 'pc3:eth0', 'abu'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Router online (Modul 01): DHCP client ether1, DNS, NAT masquerade',
        hint: 'Tekan "Terapkan prasyarat".',
        check: (st) => reach(st, 'router', '8.8.8.8').ok && st.router.nat.some((n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade' && (n.outInterface === 'ether1' || !n.outInterface)),
      },
      {
        id: 'cables',
        points: 10,
        title: 'Kabel: ether3 → LHG-A ether1, LHG-B ether1 → PC3 (keduanya dapat daya PoE)',
        hint: 'Di meja 3D klik ether3 hAP lalu port ether1 di kaki tiang LHG-A; lalu port LHG-B ke laptop PC3 di Gedung B.',
        check: (st) => {
          const a = cableAt(st, 'lhgA:ether1');
          const b = cableAt(st, 'lhgB:ether1');
          return !!a && [a.a, a.b].includes('router:ether3') && !!b && [b.a, b.b].includes('pc3:eth0');
        },
      },
      {
        id: 'lhg-a',
        points: 15,
        title: 'LHG-A: wlan1 aktif, mode bridge/ap-bridge, SSID & WPA2 diisi',
        hint: 'Tab "LHG Lima PtP" → LHG-A: Enable wlan1, mode bridge, SSID PTP-LAB, Security WPA2-PSK.',
        check: (st) => {
          const w = st.lhg.lhgA.wlan;
          return !w.disabled && ['bridge', 'ap-bridge'].includes(w.mode) && w.ssid !== 'MikroTek' && w.security === 'wpa2-psk';
        },
      },
      {
        id: 'lhg-b',
        points: 15,
        title: 'LHG-B: wlan1 aktif, mode station-bridge, cocok dengan LHG-A (SSID, protokol, WPA2)',
        hint: 'Samakan SSID, wireless-protocol, channel-width dan key dengan LHG-A. Mode harus station-bridge (bukan station).',
        check: (st) => {
          const a = st.lhg.lhgA.wlan;
          const b = st.lhg.lhgB.wlan;
          return !b.disabled && b.mode === 'station-bridge' && a.ssid === b.ssid && a.protocol === b.protocol && a.channelWidth === b.channelWidth && a.security === b.security && a.key === b.key;
        },
      },
      {
        id: 'align',
        points: 10,
        title: `Antena terarah: sinyal ≥ ${PTP.goodSignal} dBm`,
        hint: 'Geser slider azimuth kedua LHG sambil memperhatikan sinyal RX. Tepat sasaran berarti selisih ≤ 3°.',
        check: (st) => ptpStatus(st).signal >= PTP.goodSignal,
      },
      {
        id: 'bridge',
        points: 15,
        title: 'Link terhubung dan ter-bridge L2 di kedua LHG (ether1 + wlan1)',
        hint: 'Di masing-masing LHG centang ether1 dan wlan1 ke bridge1. Status di atas harus "TERHUBUNG + BRIDGE L2".',
        check: (st) => ptpStatus(st).bridged,
      },
      {
        id: 'ether3',
        points: 10,
        title: 'Router: IP 192.168.20.1/24 di ether3 & PC3 satu subnet (192.168.20.x)',
        hint: '/ip address add address=192.168.20.1/24 interface=ether3  — lalu atur IP Laptop PC3.',
        check: (st) =>
          st.router.addresses.some((a) => a.address === '192.168.20.1/24' && a.interface === 'ether3' && !a.disabled) && inSubnet(pcView(st, 'pc3').ip || '0.0.0.0', '192.168.20.0/24'),
      },
      {
        id: 'test',
        points: 15,
        title: 'Uji akhir: PC3 di Gedung B bisa ping 8.8.8.8 dan resolve google.com',
        hint: 'Command Prompt PC3: ping 8.8.8.8, nslookup google.com, lalu speedtest untuk melihat batas link PtP.',
        check: (st) => reach(st, 'pc3', '8.8.8.8').ok && resolveName(st, 'pc3', 'google.com').ok,
      },
    ],
  },

  {
    id: 'm07',
    code: 'Modul 07',
    title: 'Keamanan Dasar Router: User, Password & Service',
    level: 'Menengah',
    minutes: 30,
    summary:
      'Router baru punya user admin tanpa password dan banyak service terbuka. Amankan: beri password admin (minimal 8 karakter), buat user untuk guru/monitoring dengan grup read, matikan telnet, ftp, dan api, batasi WinBocks hanya dari LAN 192.168.10.0/24, dan ganti identity router.',
    topology: [
      'Internet ── ONT ──► ether1   (WinBocks/telnet dari arah ini harus ditolak)',
      'ether2 LAN 192.168.10.0/24 ──► AP ──► PC1 / PC2   (admin login WinBocks dari sini)',
    ],
    note: 'Password admin bisa diganti lewat /password atau /user set admin password=... . WinBocks lewat MAC tidak diatur oleh /ip service — itu sebabnya MAC WinBocks tetap berguna saat salah konfigurasi IP. Coba login WinBocks/WebFiq dengan user read: semua tombol ubah akan ditolak.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/user set admin password=Lab#2026aman',
      '/user add name=guru group=read password=guru2026',
      '/ip service disable telnet,ftp,api',
      '/ip service set winbox address=192.168.10.0/24',
      '/system identity set name=R-LAB-SMK',
      '/user print',
      '/ip service print',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Uji: WinBocks dari Laptop PC1 → Connect ke 192.168.10.1 login admin dengan password baru, lalu coba login sebagai guru',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Dasar Modul 01–02 aktif (Internet, LAN, DHCP)',
        hint: 'Tekan "Terapkan prasyarat".',
        check: (st) => reach(st, 'router', '8.8.8.8').ok && dhcpServerView(st).some((d) => d.interface === 'ether2' && !d.disabled && d.status === 'ok'),
      },
      {
        id: 'admin-pass',
        points: 15,
        title: 'Password admin sudah diganti (minimal 8 karakter)',
        hint: '/user set admin password=PasswordKuat123  atau  /password',
        check: (st) => {
          const a = st.router.users.find((u) => u.name === 'admin');
          return !!a && a.password.length >= 8;
        },
      },
      {
        id: 'read-user',
        points: 10,
        title: 'Ada user grup read yang ber-password',
        hint: '/user add name=guru group=read password=guru2026',
        check: (st) => st.router.users.some((u) => u.group === 'read' && !u.disabled && u.password.length >= 6),
      },
      {
        id: 'services',
        points: 15,
        title: 'Service telnet, ftp, dan api dinonaktifkan',
        hint: '/ip service disable telnet,ftp,api',
        check: (st) => ['telnet', 'ftp', 'api'].every((n) => st.router.services.find((x) => x.name === n)?.disabled),
      },
      {
        id: 'winbox',
        points: 15,
        title: 'WinBocks hanya menerima koneksi dari 192.168.10.0/24',
        hint: '/ip service set winbox address=192.168.10.0/24',
        check: (st) => checkService(st, 'winbox', '192.168.10.100').ok && !checkService(st, 'winbox', '203.0.113.50').ok,
      },
      {
        id: 'identity',
        points: 10,
        title: 'Identity router diganti (bukan "MikroTek")',
        hint: '/system identity set name=R-LAB-SMK',
        check: (st) => st.router.identity !== 'MikroTek',
      },
      {
        id: 'test',
        points: 25,
        title: 'Uji akhir: login admin tanpa password ditolak, WinBocks dari PC1 tetap bisa, dari luar LAN ditolak',
        hint: 'Coba WinBocks dari Laptop PC1 ke 192.168.10.1 — harus minta password baru.',
        check: (st) => {
          const ip = pcView(st, 'pc1').ip;
          return !checkLogin(st, { user: 'admin', password: '' }).ok && !!ip && checkService(st, 'winbox', ip).ok && !checkService(st, 'winbox', '203.0.113.50').ok;
        },
      },
    ],
  },
  {
    id: 'm08',
    code: 'Modul 08',
    title: 'Backup, Reset & Restore Konfigurasi',
    level: 'Menengah',
    minutes: 25,
    summary:
      'Sebelum mengutak-atik router, selalu simpan cadangan. Buat export skrip (.rsc) dan file backup (.backup), lakukan reset konfigurasi untuk mensimulasikan router rusak/tertukar, lalu pulihkan dengan /system backup load atau /import sampai PC1 kembali mendapat IP DHCP dan Internet.',
    topology: [
      'Konfigurasi Modul 01–02  ──► /export file=konfig-lab  (teks, tanpa user/password)',
      '                         ──► /system backup save name=harian  (lengkap, termasuk password)',
      '/system reset-configuration  ──►  /system backup load name=harian.backup  atau  /import konfig-lab.rsc',
    ],
    note: 'File di menu /file tetap ada setelah reset-configuration. File .rsc bisa diunduh, diedit, dan dipakai di router lain; .backup hanya untuk router yang sama. Import pada router yang belum direset akan gagal karena entri sudah ada.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/export file=konfig-lab',
      '/system backup save name=harian',
      '/file print',
      '/system reset-configuration',
      '/system backup load name=harian.backup',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Setelah restore: Laptop PC1 → ipconfig /renew lalu ping 8.8.8.8',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Konfigurasi Modul 01–02 aktif sebelum dicadangkan',
        hint: 'Tekan "Terapkan prasyarat".',
        check: (st) => (st.files || []).some((f) => f.type === 'backup' || f.type === 'script') || dhcpServerView(st).some((d) => d.interface === 'ether2' && !d.disabled && d.status === 'ok'),
      },
      {
        id: 'export',
        points: 15,
        title: 'File export .rsc berisi konfigurasi DHCP server',
        hint: '/export file=konfig-lab  — cek dengan /file print',
        check: (st) => (st.files || []).some((f) => f.type === 'script' && f.content.includes('/ip dhcp-server')),
      },
      {
        id: 'backup',
        points: 15,
        title: 'File .backup berisi konfigurasi lengkap',
        hint: '/system backup save name=harian',
        check: (st) => (st.files || []).some((f) => f.type === 'backup' && f.data?.dhcpServers?.length),
      },
      {
        id: 'reset',
        points: 15,
        title: 'Reset konfigurasi dilakukan setelah cadangan dibuat',
        hint: '/system reset-configuration  (atau WinBocks: System › Files & Backup › Reset Configuration)',
        check: (st) => {
          const first = Math.min(...(st.files || []).filter((f) => f.type !== 'directory').map((f) => f.created));
          return (st.events?.resets || []).some((r) => r.at >= first);
        },
      },
      {
        id: 'restore',
        points: 20,
        title: 'Konfigurasi dipulihkan setelah reset (backup load atau import)',
        hint: '/system backup load name=harian.backup  atau  /import file-name=konfig-lab.rsc',
        check: (st) => {
          const lastReset = Math.max(0, ...(st.events?.resets || []).map((r) => r.at));
          return lastReset > 0 && (st.events?.restores || []).some((r) => r.at >= lastReset);
        },
      },
      {
        id: 'test',
        points: 25,
        title: 'Uji akhir: PC1 kembali mendapat IP dari DHCP router dan bisa ke Internet',
        hint: 'Laptop PC1 harus mode DHCP. Jalankan ipconfig /renew lalu ping 8.8.8.8.',
        check: (st) => {
          const p = pcView(st, 'pc1');
          return p.mode === 'dhcp' && p.dhcpServer === '192.168.10.1' && reach(st, 'pc1', '8.8.8.8').ok && (st.events?.restores || []).length > 0;
        },
      },
    ],
  },

  {
    id: 'm09',
    code: 'Modul 09',
    title: 'Routing Statis antar-Router (R1 ⇄ R2)',
    level: 'Lanjut',
    minutes: 40,
    summary:
      'Gedung C punya router sendiri (R2) dengan LAN 192.168.30.0/24. Hubungkan ether3 router utama (R1) ke ether1 R2 memakai subnet point-to-point 10.10.10.0/30, beri R2 default route ke R1, dan beri R1 rute statis ke 192.168.30.0/24 lewat R2. Hasilnya PC1 dan PC4 bisa saling ping, dan PC4 bisa ke Internet.',
    topology: [
      'Internet ── ONT ──► ether1 R1 (DHCP client, NAT)   LAN R1: ether2 192.168.10.1/24 ──► PC1',
      'ether3 R1 10.10.10.1/30 ════ 10.10.10.2/30 ether1 R2',
      'ether2 R2 192.168.30.1/24 ──► PC4 192.168.30.10 (gateway 192.168.30.1, DNS 8.8.8.8)',
    ],
    note: 'Routing harus dua arah: paket pergi lewat rute di router pengirim, balasannya lewat rute di router lawan. Kalau hanya R2 yang punya rute, ping PC4→PC1 sampai tetapi balasan PC1 dibuang ke default route (ONT). Subnet /30 hanya punya dua IP host — pas untuk link antar-router.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
      '/ip pool add name=dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.1 dns-server=192.168.10.1',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/ip address add address=10.10.10.1/30 interface=ether3 comment=ke-R2',
      '/ip route add dst-address=192.168.30.0/24 gateway=10.10.10.2 comment=LAN-GedungC',
    ],
    solutionR2: [
      '/ip address add address=10.10.10.2/30 interface=ether1 comment=ke-R1',
      '/ip address add address=192.168.30.1/24 interface=ether2 comment=LAN-GedungC',
      '/ip route add gateway=10.10.10.1',
    ],
    pc: { pc: 'pc4', mode: 'static', ip: '192.168.30.10', mask: '255.255.255.0', gateway: '192.168.30.1', dns: '8.8.8.8' },
    pcList: ['pc4'],
    pcNote: 'Laptop PC4: IP 192.168.30.10/24, gateway 192.168.30.1, DNS 8.8.8.8. Konfigurasi R2 lewat tab "Terminal R2".',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['router:ether3', 'r2:ether1', 'hijau'],
      ['r2:ether2', 'pc4:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'R1 online dengan LAN & DHCP (Modul 01–02)',
        hint: 'Tekan "Terapkan prasyarat".',
        check: (st) => reach(st, 'router', '8.8.8.8').ok && pcView(st, 'pc1').dhcpServer === '192.168.10.1',
      },
      {
        id: 'cables',
        points: 10,
        title: 'Kabel: R1 ether3 → R2 ether1, R2 ether2 → PC4',
        hint: 'Kamera "Gedung C" memperlihatkan R2 dan PC4.',
        check: (st) => segmentOf(st, 'router:ether3').has('r2:ether1') && segmentOf(st, 'r2:ether2').has('pc4:eth0'),
      },
      {
        id: 'p2p',
        points: 15,
        title: 'Link /30: R1 ether3 = 10.10.10.1/30, R2 ether1 = 10.10.10.2/30 (bisa saling ping)',
        hint: 'Terminal: /ip address add address=10.10.10.1/30 interface=ether3 — Terminal R2: /ip address add address=10.10.10.2/30 interface=ether1',
        check: (st) =>
          st.router.addresses.some((a) => a.address === '10.10.10.1/30' && a.interface === 'ether3' && !a.disabled) &&
          st.r2.addresses.some((a) => a.address === '10.10.10.2/30' && a.interface === 'ether1' && !a.disabled) &&
          reach(st, 'router', '10.10.10.2').ok,
      },
      {
        id: 'r2-lan',
        points: 10,
        title: 'LAN R2: 192.168.30.1/24 di ether2 & PC4 di subnet itu',
        hint: 'Terminal R2: /ip address add address=192.168.30.1/24 interface=ether2 — lalu atur IP Laptop PC4.',
        check: (st) => st.r2.addresses.some((a) => a.address === '192.168.30.1/24' && a.interface === 'ether2' && !a.disabled) && reach(st, 'pc4', '192.168.30.1').ok,
      },
      {
        id: 'r2-default',
        points: 15,
        title: 'R2: default route ke 10.10.10.1 (aktif)',
        hint: 'Terminal R2: /ip route add gateway=10.10.10.1',
        check: (st) => routerView(st, 'r2').routes.some((r) => r.dstAddress === '0.0.0.0/0' && r.selected && r.gateway === '10.10.10.1'),
      },
      {
        id: 'r1-static',
        points: 15,
        title: 'R1: rute statis 192.168.30.0/24 lewat 10.10.10.2 (aktif)',
        hint: 'Terminal: /ip route add dst-address=192.168.30.0/24 gateway=10.10.10.2',
        check: (st) => routerView(st, 'router').routes.some((r) => r.dstAddress === '192.168.30.0/24' && r.selected && r.gateway === '10.10.10.2'),
      },
      {
        id: 'pc1-pc4',
        points: 10,
        title: 'PC1 ⇄ PC4 bisa saling ping',
        hint: 'Dari Laptop PC1: ping 192.168.30.10. Dari PC4: ping ke IP PC1 (lihat ipconfig di PC1).',
        check: (st) => {
          const ip1 = pcView(st, 'pc1').ip;
          return !!ip1 && reach(st, 'pc1', '192.168.30.10').ok && reach(st, 'pc4', ip1).ok;
        },
      },
      {
        id: 'test',
        points: 15,
        title: 'Uji akhir: PC4 bisa ping 8.8.8.8 dan resolve google.com',
        hint: 'Kalau gagal, cek apakah R1 punya rute balik ke 192.168.30.0/24 (balasan dari Internet di-NAT di R1 lalu diteruskan ke R2).',
        check: (st) => reach(st, 'pc4', '8.8.8.8').ok && resolveName(st, 'pc4', 'google.com').ok,
      },
    ],
  },
  {
    id: 'm10',
    code: 'Modul 10',
    title: 'Troubleshooting: Perbaiki Jaringan yang Rusak',
    level: 'Lanjut',
    minutes: 45,
    summary:
      'Tekan "Muat skenario rusak": router di-reset lalu diisi konfigurasi Modul 01–02 yang sengaja dirusak di lima tempat. Laporannya cuma satu: "Laptop PC1 tidak bisa internet." Temukan dan perbaiki semua kesalahan memakai ipconfig, ping, tracert, nslookup, dan perintah print di router — tanpa melihat solusi.',
    topology: [
      'Internet ── ONT ──► ether1 (DHCP client)',
      'ether2 192.168.10.1/24 + DHCP Server ──► AP ──► PC1 (DHCP) / PC2 (DHCP)',
      'Gejala: PC1 tidak bisa membuka google.com',
    ],
    note: 'Cara kerja troubleshooting: mulai dari lapisan bawah (kabel & IP laptop), lalu gateway, lalu DNS, lalu NAT/firewall. Perbaiki satu masalah, uji lagi, lanjut ke masalah berikutnya. Petunjuk di bawah sengaja hanya menyebut alat diagnosanya.',
    resetFirst: true,
    prereqLabel: 'Muat skenario rusak',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip address add address=192.168.10.1/24 interface=ether2 comment=LAN',
      '/ip dns set servers=8.8.8.8 allow-remote-requests=no',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade disabled=yes comment="NAT internet"',
      '/ip pool add name=dhcp-lan ranges=192.168.1.100-192.168.1.200',
      '/ip dhcp-server add name=dhcp-lan interface=ether2 address-pool=dhcp-lan disabled=no',
      '/ip dhcp-server network add address=192.168.10.0/24 gateway=192.168.10.254 dns-server=192.168.10.1',
      '/ip firewall filter add chain=forward action=drop src-address=192.168.10.100 comment="sementara - jangan dihapus"',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/ip pool set dhcp-lan ranges=192.168.10.100-192.168.10.200',
      '/ip dhcp-server network set 0 gateway=192.168.10.1',
      '/ip dns set allow-remote-requests=yes',
      '/ip firewall nat enable 0',
      '/ip firewall filter remove 0',
    ],
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Laptop PC1 tetap mode DHCP — setelah perbaikan jalankan ipconfig /renew',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'ap:LAN1', 'kuning'],
      ['ap:LAN2', 'pc1:eth0', 'kuning'],
      ['ap:LAN3', 'pc2:eth0', 'kuning'],
    ],
    steps: [
      {
        id: 'f-ip',
        points: 15,
        title: 'Masalah 1: PC1 mendapat IP yang benar dari router',
        hint: 'Alat: ipconfig /all di PC1 (perhatikan alamat 169.254.x.x), /ip dhcp-server print, /ip pool print.',
        check: (st) => pcView(st, 'pc1').dhcpServer === '192.168.10.1' && dhcpServerView(st, 'router').some((d) => d.interface === 'ether2' && d.status === 'ok' && !d.disabled),
      },
      {
        id: 'f-gw',
        points: 15,
        title: 'Masalah 2: gateway yang dibagikan DHCP benar',
        hint: 'Alat: ipconfig di PC1 (Default Gateway) lalu ping gateway itu; /ip dhcp-server network print.',
        check: (st) => pcView(st, 'pc1').gateway === '192.168.10.1',
      },
      {
        id: 'f-dns',
        points: 15,
        title: 'Masalah 3: DNS router mau melayani klien',
        hint: 'Alat: nslookup google.com di PC1; /ip dns print.',
        check: (st) => st.router.dns.allowRemoteRequests,
      },
      {
        id: 'f-nat',
        points: 15,
        title: 'Masalah 4: NAT ke Internet aktif',
        hint: 'Alat: ping 8.8.8.8 dari router (berhasil?) lalu dari PC1 (gagal?); /ip firewall nat print — perhatikan flag X.',
        check: (st) => st.router.nat.some((n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade'),
      },
      {
        id: 'f-fw',
        points: 15,
        title: 'Masalah 5: tidak ada rule firewall yang memblokir PC1',
        hint: 'Alat: curl google.com di PC1 (pesannya menyebut rule?); /ip firewall filter print.',
        check: (st) => {
          const ips = new Set(['192.168.10.100', pcView(st, 'pc1').ip].filter((x) => x && x.startsWith('192.168.10.')));
          return [...ips].every(
            (ip) => filterVerdict(st, { chain: 'forward', src: ip, dst: '8.8.8.8', proto: 'icmp', port: null, inIface: 'ether2', outIface: 'ether1', state: 'new' }).action === 'accept'
          );
        },
      },
      {
        id: 'test',
        points: 25,
        title: 'Uji akhir: PC1 (DHCP) bisa ping 8.8.8.8 dan membuka google.com',
        hint: 'Di PC1: ipconfig /renew, ping 8.8.8.8, nslookup google.com, curl google.com.',
        check: (st) => pcView(st, 'pc1').mode === 'dhcp' && reach(st, 'pc1', '8.8.8.8').ok && resolveName(st, 'pc1', 'google.com').ok && reach(st, 'pc1', HOSTS['google.com'], SERVICES.http).ok,
      },
    ],
  },

  {
    id: 'm11',
    code: 'Modul 11',
    title: 'VLAN: Pisahkan Jaringan Guru & Siswa',
    level: 'Lanjut',
    minutes: 45,
    summary:
      'Satu kabel dari ether2 MikroTek ke switch managed harus membawa dua jaringan: VLAN 10 untuk Guru (192.168.11.0/24, PC1) dan VLAN 20 untuk Siswa (192.168.12.0/24, PC2). Atur port switch (trunk & access), buat interface VLAN di router, beri IP dan DHCP server per VLAN, lalu blokir Siswa agar tidak bisa mengakses jaringan Guru.',
    topology: [
      'Internet ── ONT ──► ether1 MikroTek (DHCP client, NAT)',
      'ether2 (trunk: vlan10 192.168.11.1/24 + vlan20 192.168.12.1/24) ──► Switch P1 (trunk, tagged 10,20)',
      'Switch P2 (access PVID 10) ──► PC1 Guru     ·     Switch P3 (access PVID 20) ──► PC2 Siswa',
    ],
    note: 'Port access mengeluarkan frame tanpa tag sehingga laptop tidak perlu tahu soal VLAN. Port trunk membawa tag 802.1Q — VLAN yang tidak ada di daftar tagged akan dibuang. Antar-VLAN baru bisa berkomunikasi lewat router (inter-VLAN routing), jadi pembatasannya dilakukan di firewall router.',
    prerequisites: [
      '/ip dhcp-client add interface=ether1 disabled=no',
      '/ip dns set servers=8.8.8.8,1.1.1.1 allow-remote-requests=yes',
      '/ip firewall nat add chain=srcnat out-interface=ether1 action=masquerade',
    ],
    prereqPc: { mode: 'dhcp' },
    solution: [
      '/interface vlan add name=vlan10 vlan-id=10 interface=ether2 comment=Guru',
      '/interface vlan add name=vlan20 vlan-id=20 interface=ether2 comment=Siswa',
      '/ip address add address=192.168.11.1/24 interface=vlan10',
      '/ip address add address=192.168.12.1/24 interface=vlan20',
      '/ip pool add name=pool-guru ranges=192.168.11.100-192.168.11.200',
      '/ip pool add name=pool-siswa ranges=192.168.12.100-192.168.12.200',
      '/ip dhcp-server add name=dhcp-guru interface=vlan10 address-pool=pool-guru disabled=no',
      '/ip dhcp-server add name=dhcp-siswa interface=vlan20 address-pool=pool-siswa disabled=no',
      '/ip dhcp-server network add address=192.168.11.0/24 gateway=192.168.11.1 dns-server=192.168.11.1',
      '/ip dhcp-server network add address=192.168.12.0/24 gateway=192.168.12.1 dns-server=192.168.12.1',
      '/ip firewall filter add chain=forward action=drop in-interface=vlan20 out-interface=vlan10 comment="Siswa tidak boleh ke Guru"',
      '# Switch (tab Switch VLAN): P1 trunk tagged 10,20 · P2 access PVID 10 · P3 access PVID 20',
    ],
    applyExtra: (d) => {
      setSwitchPort(d, 'P1', { mode: 'trunk', pvid: 1, tagged: '10,20' });
      setSwitchPort(d, 'P2', { mode: 'access', pvid: 10 });
      setSwitchPort(d, 'P3', { mode: 'access', pvid: 20 });
    },
    pc: { pc: 'pc1', mode: 'dhcp' },
    pcNote: 'Laptop PC1 & PC2 tetap DHCP — setelah VLAN jadi, jalankan ipconfig /renew',
    cables: [
      ['ont:LAN1', 'router:ether1', 'biru'],
      ['router:ether2', 'sw:P1', 'hijau'],
      ['sw:P2', 'pc1:eth0', 'kuning'],
      ['sw:P3', 'pc2:eth0', 'merah'],
    ],
    steps: [
      {
        id: 'base',
        points: 10,
        title: 'Router online: DHCP client ether1, DNS, NAT masquerade',
        hint: 'Tekan "Terapkan prasyarat".',
        check: (st) => reach(st, 'router', '8.8.8.8').ok && st.router.nat.some((n) => !n.disabled && n.chain === 'srcnat' && n.action === 'masquerade'),
      },
      {
        id: 'cables',
        points: 10,
        title: 'Kabel: ether2 → Switch P1, P2 → PC1, P3 → PC2',
        hint: 'Kamera "Switch" memperlihatkan port P1–P8.',
        check: (st) => {
          const is = (a, b) => {
            const c = cableAt(st, a);
            return !!c && [c.a, c.b].includes(b);
          };
          return is('router:ether2', 'sw:P1') && is('sw:P2', 'pc1:eth0') && is('sw:P3', 'pc2:eth0');
        },
      },
      {
        id: 'switch',
        points: 15,
        title: 'Switch: P1 trunk (tagged 10,20), P2 access PVID 10, P3 access PVID 20',
        hint: 'Tab "Switch VLAN".',
        check: (st) => {
          const p = st.sw.ports;
          return p.P1.mode === 'trunk' && [10, 20].every((v) => p.P1.tagged.includes(v)) && p.P2.mode === 'access' && p.P2.pvid === 10 && p.P3.mode === 'access' && p.P3.pvid === 20;
        },
      },
      {
        id: 'vlans',
        points: 15,
        title: 'Router: interface VLAN 10 dan VLAN 20 di ether2',
        hint: '/interface vlan add name=vlan10 vlan-id=10 interface=ether2  (lalu vlan20)',
        check: (st) => [10, 20].every((id) => st.router.vlans.some((v) => v.vlanId === id && v.interface === 'ether2' && !v.disabled)),
      },
      {
        id: 'ips',
        points: 10,
        title: 'IP 192.168.11.1/24 di VLAN 10 dan 192.168.12.1/24 di VLAN 20',
        hint: '/ip address add address=192.168.11.1/24 interface=vlan10',
        check: (st) => {
          const ifOf = (id) => st.router.vlans.find((v) => v.vlanId === id)?.name;
          return st.router.addresses.some((a) => a.address === '192.168.11.1/24' && a.interface === ifOf(10) && !a.disabled) && st.router.addresses.some((a) => a.address === '192.168.12.1/24' && a.interface === ifOf(20) && !a.disabled);
        },
      },
      {
        id: 'dhcp',
        points: 15,
        title: 'DHCP per VLAN: PC1 dapat 192.168.11.x, PC2 dapat 192.168.12.x',
        hint: 'Buat pool, DHCP server (interface=vlan10 / vlan20), dan network untuk tiap VLAN. Lalu ipconfig /renew di laptop.',
        check: (st) => {
          const a = pcView(st, 'pc1');
          const b = pcView(st, 'pc2');
          return a.mode === 'dhcp' && inSubnet(a.ip || '0.0.0.0', '192.168.11.0/24') && a.gateway === '192.168.11.1' && b.mode === 'dhcp' && inSubnet(b.ip || '0.0.0.0', '192.168.12.0/24') && b.gateway === '192.168.12.1';
        },
      },
      {
        id: 'isolate',
        points: 10,
        title: 'Siswa (PC2) tidak bisa menjangkau jaringan Guru (PC1)',
        hint: '/ip firewall filter add chain=forward action=drop in-interface=vlan20 out-interface=vlan10',
        check: (st) => {
          const ip1 = pcView(st, 'pc1').ip;
          return !!ip1 && inSubnet(ip1, '192.168.11.0/24') && inSubnet(pcView(st, 'pc2').ip || '0.0.0.0', '192.168.12.0/24') && !reach(st, 'pc2', ip1).ok;
        },
      },
      {
        id: 'test',
        points: 15,
        title: 'Uji akhir: PC1 dan PC2 sama-sama bisa ping 8.8.8.8 dan resolve google.com',
        hint: 'Kalau firewall terlalu luas (mis. drop semua dari vlan20), Internet Siswa ikut terputus.',
        check: (st) => ['pc1', 'pc2'].every((pc) => reach(st, pc, '8.8.8.8').ok && resolveName(st, pc, 'google.com').ok),
      },
    ],
  },
];

export function getModule(id) {
  return MODULES.find((m) => m.id === id) || MODULES[0];
}

export function gradeModule(st, moduleId = st.moduleId || 'm01') {
  const mod = getModule(moduleId);
  const results = mod.steps.map((s) => {
    let pass = false;
    try {
      pass = !!s.check(st);
    } catch {
      pass = false;
    }
    return { id: s.id, title: s.title, hint: s.hint, points: s.points, pass, earned: pass ? s.points : 0 };
  });
  const score = results.reduce((a, r) => a + r.earned, 0);
  const max = results.reduce((a, r) => a + r.points, 0);
  return { module: mod, results, score, max };
}

/** Diagnosis singkat untuk uji akhir — membantu siswa tahu bagian mana yang salah. */
export function diagnosePc(st, pc = 'pc1') {
  const r = reach(st, pc, '8.8.8.8');
  if (!r.ok) return r.reason;
  const d = resolveName(st, pc, 'google.com');
  if (!d.ok) return d.reason;
  return null;
}

export { portUp, cableAt };
