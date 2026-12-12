# NetLab 3D — Simulator Lab Jaringan

Simulator lab jaringan yang berjalan sepenuhnya di browser. Siswa memasang kabel UTP di meja lab 3D, mengonfigurasi MikroTek hAPi mini lewat **Terminal (CLI RouterOZ)**, **WinBocks**, atau **WebFiq**, mengatur IP laptop Jendela 11, lalu langsung **dinilai otomatis**.

![Tampilan NetLab 3D](docs/screenshot.png)

Tanpa server, tanpa proses build. Cukup file HTML, CSS, dan JavaScript, jadi bisa langsung di-hosting di **GitHub Pages** atau **Vercel**.

## Fitur

- **Meja lab 3D** (three.js) dengan model perangkat bermerek plesetan (stiker logo, label port, LED, alas meja berzona, poster dinding): ONT HuaWay EchoLive HG8245, MikroTek hAPi mini (RB931-2nD), TePe-Link TL-WR840 (mode AP/switch), dua laptop, sepasang MikroTek LHG Lima di tiang dan meja "Gedung B" dengan laptop PC3, meja "Gedung C" berisi router kedua (R2) dan laptop PC4, serta switch managed 8-port untuk praktik VLAN. Piringan LHG ikut berputar sesuai azimuth dan garis link muncul saat tersambung.
  - Klik satu port lalu klik port lain untuk memasang kabel. Bisa juga lewat daftar di bawah meja.
  - Jalur kabel dihitung otomatis dan rapi: keluar lurus dari port, merambat tegak lurus di permukaan meja menghindari perangkat (pathfinding A* di grid 1 cm dengan penalti belok), kabel berikutnya mengambil jalur sejajar, dan kabel antar-meja turun ke lantai lalu naik ke meja tujuan. Ujung kabel diberi konektor RJ45.
  - LED port menyala saat link aktif. Layar laptop menampilkan IP dan status Internet secara langsung.
  - Kamera interaktif: scroll untuk zoom ke arah kursor, seret kiri untuk memutar, seret kanan (atau Shift+seret) untuk menggeser, klik ganda untuk fokus ke perangkat/titik, plus tombol +/−/rumah di pojok kanan bawah. Di HP: cubit untuk zoom, dua jari untuk geser.
  - Kamera preset: isometrik, topologi atas, close-up hAPi mini, ONT, PC1, PtP LHG, Gedung C, Switch, dan Fiber ISP.
  - **Jalur FTTH ISP Telkon dari luar rumah**: ODP di tiang luar (terlihat lewat jendela) → drop cable hitam masuk lewat lubang dinding → Roset FO → patch cord kuning → port PON ONT. Data titik sambungnya (`FTTH` di `js/core/config.js`: nama ODP, port, SN ONU, daya Rx) disiapkan untuk dihubungkan ke simulasi jaringan FTTH.
- **Panel kanan bisa diciutkan** ke samping (tombol » di baris tab) supaya meja 3D lebih lega. Klik tab atau perangkat di meja untuk membukanya lagi. Pilihan ini diingat browser.
- **CLI RouterOZ v6**: navigasi menu (`/ip address`, `..`, `/`), `add/print/set/remove/enable/disable`, `ping`, `export`, Tab completion, riwayat ↑/↓, serta pesan error seperti RouterOZ asli.
  - Menu yang didukung: `/interface`, `/ip address`, `/ip dhcp-client`, `/ip pool`, `/ip dhcp-server` (+ `network`, `lease`), `/ip hotspot` (+ `profile`, `user`, `user profile`, `active`), `/ip dns`, `/ip route`, `/interface vlan`, `/ip firewall filter|nat|address-list`, `/ip service`, `/queue simple`, `/user`, `/password`, `/file`, `/import`, `/export file=`, `/system identity|resource|clock|backup|reboot|reset-configuration`.
- **WinBocks**: daftar Neighbors (MNDP) hanya muncul dari interface yang benar-benar tersambung ke laptop. Login lewat MAC bisa dipakai walau router belum punya IP.
- **Browser laptop**: membuka WebFiq (hanya bila IP router benar-benar bisa dijangkau), halaman login & status Hotspot, serta mengecek apakah situs luar bisa dibuka (termasuk resolusi DNS).
- **VLAN**: `/interface vlan` di MikroTek dan tab "Switch VLAN" untuk mengatur port switch (access/trunk, PVID, tagged). Simulasi layer 2 menelusuri frame beserta tag 802.1Q-nya, jadi VLAN yang tidak di-tag di trunk atau PVID yang salah benar-benar memutus laptop.
- **Dua router**: tab "Terminal R2" membuka CLI router kedua yang punya IP, rute, NAT, firewall, dan DHCP server sendiri. Simulasi memeriksa jalur pergi **dan** jalur balik paket, jadi rute statis yang hanya satu arah akan gagal seperti di jaringan nyata.
- **User & keamanan**: login WinBocks/WebFiq memakai user dan password sungguhan dari `/user`. User grup `read` hanya bisa melihat (setiap perubahan ditolak dengan *not enough permissions*). `/ip service` bisa mematikan service atau membatasi alamat yang boleh terhubung.
- **Files & Backup**: export `.rsc`, backup `.backup`, unduh/unggah `.rsc`, import, restore, dan reset konfigurasi. File tetap ada setelah reset. Export tidak memuat user/password, sedangkan backup memuatnya.
- **CLI Sync**: setiap perubahan dari WinBocks/WebFiq ditampilkan sebagai perintah CLI yang setara di Terminal.
- **LHG Lima PtP**: konfigurasi wireless (mode, SSID, frekuensi, channel width, protokol 802.11/nv2, WPA2-PSK), bridge L2 (ether1 + wlan1), dan penyelarasan antena dengan slider azimuth. Sinyal dihitung dari FSPL (1.5 km), gain antena 24.5 dBi, dan beamwidth ±7°, lalu menentukan CCQ, data rate, dan throughput (dibatasi port 100 Mbps).
- **Laptop Jendela 11** (PC1–PC4, dalam satu tab dengan sub-tab): pengaturan IPv4 (DHCP/Manual) dan Command Prompt (`ipconfig /all`, `ipconfig /renew`, `ping`, `tracert`, `nslookup`, `curl`, `speedtest`). Tanpa server DHCP, Windows memakai alamat APIPA 169.254.x.x seperti aslinya.
- **Modul praktikum + penilaian otomatis** (masing-masing 100 poin, dengan petunjuk per langkah dan diagnosa bila uji akhir gagal):
  - **Modul 01** — Gateway Internet Dasar & NAT Masquerade
  - **Modul 02** — DHCP Server untuk LAN (pool, server, network, lease)
  - **Modul 03** — Hotspot Login & Batas Kecepatan (server profile + dns-name, user profile rate-limit/shared-users, login dari browser laptop)
  - **Modul 04** — Firewall Filter: blokir situs dengan address-list, lindungi router dari WAN, connection-state & urutan rule
  - **Modul 05** — Simple Queue: batas bandwidth per IP dan per LAN, dibuktikan dengan `speedtest`
  - **Modul 06** — Wireless PtP LHG Lima: sambungkan Gedung B (bridge ↔ station-bridge, WPA2, alignment antena, bridge L2, subnet 192.168.20.0/24)
  - **Modul 07** — Keamanan Dasar Router: password admin, user grup read, matikan telnet/ftp/api, batasi WinBocks ke LAN, ganti identity
  - **Modul 08** — Backup, Reset & Restore: `/export file=`, `/system backup save`, reset konfigurasi, lalu pulihkan dengan `backup load` atau `/import`
  - **Modul 09** — Routing Statis antar-Router: link /30 R1 ⇄ R2, default route di R2, rute statis di R1, PC1 ⇄ PC4 dan Internet dari Gedung C
  - **Modul 10** — Troubleshooting: skenario rusak dengan lima kesalahan tersembunyi (pool salah subnet, gateway DHCP salah, DNS remote mati, NAT disabled, rule firewall pemblokir) yang harus ditemukan memakai alat diagnosa
  - **Modul 11** — VLAN: jaringan Guru (VLAN 10) dan Siswa (VLAN 20) lewat satu trunk, DHCP per VLAN, dan isolasi antar-VLAN dengan firewall
  - Tombol "Terapkan prasyarat" memasang konfigurasi modul sebelumnya secara otomatis.
- **Laporan praktikum**: isi nama/NIM/kelas lalu cetak atau simpan sebagai PDF. Laporan memuat rincian nilai dan `/export` konfigurasi.
- Progres tersimpan otomatis di browser (localStorage), mode gelap, dan tampilan responsif untuk HP.

## Simulasi yang konsisten

Topologi Modul 01 dibuat konsisten dari ujung ke ujung:

```
Internet ── fiber ── ONT HG8245 (mode router, LAN 192.168.100.1/24, DHCP aktif)
ONT LAN1 ──► ether1 MikroTek (DHCP client → 192.168.100.x/24)
ether2 MikroTek 192.168.10.1/24 ──► AP TL-WR840 (switch) ──► PC1 192.168.10.10/24
```

Aturan yang disimulasikan:

- ONT hanya meneruskan ke Internet paket bersumber dari LAN-nya sendiri. Tanpa **NAT masquerade** di MikroTek, PC1 tidak bisa ke Internet, padahal router sendiri bisa. Ini persis kasus nyata yang ingin dipahami siswa.
- `/ip dhcp-client add` default-nya `disabled=yes` seperti RouterOZ v6.
- DNS ke router hanya dijawab bila `allow-remote-requests=yes`.
- Gateway PC harus satu subnet dan benar-benar ada di segmen LAN.
- Mencabut kabel atau men-disable interface langsung memengaruhi DHCP, rute, dan konektivitas.
- `/ip dhcp-server add` juga default-nya `disabled=yes`. Server berstatus *invalid* bila interface-nya tidak punya IP yang satu subnet dengan pool. Tanpa `/ip dhcp-server network`, klien mendapat IP tetapi tanpa gateway dan DNS. IP yang sudah dipakai secara statis tidak dibagikan ulang.
- Laptop di jaringan hotspot yang belum login tetap bisa menjangkau router dan DNS, tetapi tidak bisa ke Internet. `shared-users` membatasi jumlah perangkat per akun, dan `/ip hotspot active remove` memaksa user logout.
- Firewall filter dievaluasi per layanan (ping/ICMP, DNS udp/53, HTTP tcp/80, WinBocks tcp/8291) di chain `input` dan `forward`, termasuk paket balasan (`established`). Rule `drop` tanpa `accept connection-state=established,related` di atasnya akan memutus koneksi router sendiri, seperti di perangkat asli. WinBocks lewat MAC tidak terkena firewall IP.
- Link PtP LHG hanya tersambung bila kedua LHG mendapat daya, wlan1 aktif, mode berpasangan, SSID/protokol/channel-width/WPA2 sama, dan sinyal ≥ −80 dBm. Mode `station` biasa tersambung tetapi tidak bisa mem-bridge laptop di belakangnya. Panel menampilkan alasan spesifik bila link gagal.
- Simple queue memakai queue pertama yang cocok (dari atas). Kecepatan akhir laptop = yang terkecil dari paket ISP lab (50/20 Mbps), throughput link PtP, rate-limit hotspot, dan max-limit queue.

## Menjalankan di komputer sendiri

Karena memakai ES modules, buka lewat server lokal (bukan klik dua kali `index.html`):

```bash
# pilih salah satu
npx serve .
python3 -m http.server 5173
```

Lalu buka `http://localhost:5173` (atau alamat yang ditampilkan). Koneksi Internet dibutuhkan untuk memuat three.js dan font dari CDN.

Uji otomatis mesin simulasi (butuh Node.js 18+):

```bash
npm test
```

## Upload ke GitHub

1. Buat repository baru di GitHub, misalnya `netlab-3d` (tanpa README, karena sudah ada).
2. Dari folder proyek ini:

   ```bash
   git remote add origin https://github.com/USERNAME/netlab-3d.git
   git branch -M main
   git push -u origin main
   ```

   Kalau foldernya belum berupa repo git, jalankan dulu `git init`, `git add .`, dan `git commit -m "NetLab 3D"`.

### Publikasi dengan GitHub Pages

Settings → Pages → *Build and deployment* → Source: **Deploy from a branch** → Branch: `main` / `(root)` → Save. Situs akan tersedia di `https://USERNAME.github.io/netlab-3d/`.

### Publikasi dengan Vercel

Import repository di vercel.com. Framework Preset: **Other**, tanpa build command, output directory `.` (root).

## Struktur proyek

```
index.html            Halaman utama + import map three.js
css/style.css         Gaya antarmuka (terang/gelap, responsif, cetak)
js/main.js            Merangkai semua komponen
js/core/              Logika murni (tanpa DOM, bisa diuji di Node)
  ip.js               Utilitas IPv4/CIDR
  config.js           Model perangkat, kabel, dan operasi konfigurasi + validasi
  netsim.js           Simulasi L2, DHCP, routing, NAT, ping, traceroute, DNS
  routeros.js         Emulator CLI RouterOZ + export .rsc
  ptp.js              Simulasi link wireless PtP LHG Lima
  grader.js           Definisi modul praktikum + penilaian
  store.js            State + penyimpanan localStorage
  devstore.js         Proxy store agar CLI yang sama bisa mengonfigurasi R2
js/ui/                Komponen antarmuka
  scene3d.js          Meja lab 3D
  cabling.js          Bilah pasang kabel
  cableRouter.js      Perutean kabel rapi (A* tegak lurus, antar-meja lewat lantai)
  terminal.js         Komponen terminal
  gui.js              GUI router (dipakai WinBocks & WebFiq)
  access.js           WinBocks loader & browser WebFiq
  pc.js               Laptop Jendela 11 (IPv4 + Command Prompt)
  module.js           Panel modul, nilai, dan laporan
  ptp.js              Tab LHG Lima PtP (wireless, bridge, alignment)
  switch.js           Tab Switch VLAN (port access/trunk)
tests/                Uji otomatis (node --test)
```

## Menambah modul praktikum

Modul didefinisikan di `js/core/grader.js` dalam array `MODULES`. Setiap modul berisi teks, topologi, kabel untuk "Pasang kabel otomatis", contoh solusi, dan daftar `steps`. Setiap langkah berisi `check(state)` yang mengembalikan `true/false`. Gunakan fungsi dari `netsim.js` (`routerView`, `pcView`, `reach`, `resolveName`, `segmentOf`) untuk memeriksa kondisi lab.

Ide modul berikutnya: OSPF, VPN antar-gedung, dan monitoring (Torch/Netwatch).

## Nama perangkat (plesetan)

Semua merek di simulator memakai nama plesetan supaya tidak memakai merek dagang asli. Perilakunya tetap meniru perangkat yang menjadi inspirasinya, jadi perintah dan konsep yang dipelajari bisa langsung dipakai di perangkat sungguhan.

| Di simulator | Terinspirasi dari |
|---|---|
| MikroTek hAPi mini, RouterOZ v6, WinBocks, WebFiq | MikroTik hAP mini, RouterOS v6, WinBox, WebFig |
| MikroTek LHG Lima | MikroTik LHG 5 |
| HuaWay EchoLive HG8245 | ONT Huawei HG8245H |
| TePe-Link TL-WR840, TePe-Link TL-SG108M | TP-Link TL-WR840N, switch managed TP-Link |
| AZUS TUFF, Jendela 11 | Laptop gaming ASUS TUF, Windows 11 |
| ISP Telkon, Speedtes by Okla | Telkom, Speedtest by Ookla |

## Catatan

Proyek pendidikan ini tidak berafiliasi dengan, disponsori, atau didukung oleh MikroTik, Huawei, TP-Link, ASUS, Microsoft, Telkom, maupun Ookla. Nama-nama di simulator sengaja dipelesetkan; nama asli hanya disebut di tabel di atas sebagai rujukan. Simulasi ini menyederhanakan perilaku perangkat asli.

Lisensi: MIT.
