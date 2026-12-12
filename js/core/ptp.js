// Simulasi link PtP 5 GHz antara dua MikroTek LHG Lima (LHG-5nD).
// Angka mengikuti datasheet secara garis besar: antena 24.5 dBi, beamwidth ±7°, TX 20 dBm,
// dan port Ethernet 10/100 (throughput TCP mentok sekitar 94 Mbps).

import { cableAt } from './config.js';

export const PTP = {
  distanceKm: 1.5,
  txPowerDbm: 20,
  gainDbi: 24.5,
  beamwidthDeg: 7,
  bearing: { lhgA: 75, lhgB: 255 }, // arah yang benar (derajat)
  minSignal: -80,
  goodSignal: -65,
};

const AP_MODES = ['bridge', 'ap-bridge'];
const STA_MODES = ['station', 'station-bridge'];

export function angleOff(az, target) {
  const d = Math.abs((((az - target) % 360) + 540) % 360 - 180);
  return d;
}

export function pointingLoss(offDeg) {
  return Math.min(40, 12 * (offDeg / PTP.beamwidthDeg) ** 2);
}

export function fspl(distanceKm, freqMhz) {
  return 20 * Math.log10(distanceKm) + 20 * Math.log10(freqMhz) + 32.44;
}

/** Status lengkap link PtP. Tidak memanggil fungsi segmen (aman dipakai di segmentOf). */
export function ptpStatus(st) {
  const L = st.lhg;
  if (!L) return { connected: false, bridged: false, reasons: ['LHG belum ada'], signal: -120 };
  const A = L.lhgA;
  const B = L.lhgB;
  const powered = { lhgA: !!cableAt(st, 'lhgA:ether1'), lhgB: !!cableAt(st, 'lhgB:ether1') };
  const reasons = [];

  const apSide = AP_MODES.includes(A.wlan.mode) ? 'lhgA' : AP_MODES.includes(B.wlan.mode) ? 'lhgB' : null;
  const freq = (apSide ? L[apSide] : A).wlan.frequency;
  const offA = angleOff(A.azimuth, PTP.bearing.lhgA);
  const offB = angleOff(B.azimuth, PTP.bearing.lhgB);
  const loss = fspl(PTP.distanceKm, freq);
  const signal = Math.round(PTP.txPowerDbm + 2 * PTP.gainDbi - loss - pointingLoss(offA) - pointingLoss(offB));

  if (!powered.lhgA) reasons.push('LHG-A mati: pasang kabel ke port ether1-nya (lewat PoE injector)');
  if (!powered.lhgB) reasons.push('LHG-B mati: pasang kabel ke port ether1-nya (lewat PoE injector)');
  if (A.wlan.disabled) reasons.push('wlan1 di LHG-A masih disabled');
  if (B.wlan.disabled) reasons.push('wlan1 di LHG-B masih disabled');
  const modeA = A.wlan.mode;
  const modeB = B.wlan.mode;
  const pairOk = (AP_MODES.includes(modeA) && STA_MODES.includes(modeB)) || (STA_MODES.includes(modeA) && AP_MODES.includes(modeB));
  if (!pairOk) reasons.push(`mode tidak berpasangan (${modeA} ↔ ${modeB}): satu sisi bridge/ap-bridge, sisi lain station-bridge`);
  if (A.wlan.ssid !== B.wlan.ssid) reasons.push(`SSID berbeda ("${A.wlan.ssid}" vs "${B.wlan.ssid}")`);
  if (A.wlan.protocol !== B.wlan.protocol) reasons.push(`wireless-protocol berbeda (${A.wlan.protocol} vs ${B.wlan.protocol})`);
  if (A.wlan.channelWidth !== B.wlan.channelWidth) reasons.push(`channel-width berbeda (${A.wlan.channelWidth} vs ${B.wlan.channelWidth})`);
  if (A.wlan.security !== B.wlan.security || (A.wlan.security === 'wpa2-psk' && A.wlan.key !== B.wlan.key)) {
    reasons.push('autentikasi gagal: security profile / WPA2 pre-shared key tidak sama');
  }
  if (signal < PTP.minSignal) reasons.push(`sinyal terlalu lemah (${signal} dBm) — arahkan kedua antena (azimuth)`);

  const connected = reasons.length === 0;
  const bridgedOk = (l) => l.bridge.exists && l.bridge.ports.includes('ether1') && l.bridge.ports.includes('wlan1');
  const bReasons = [];
  if (connected) {
    if (!bridgedOk(A)) bReasons.push('LHG-A: bridge1 belum berisi ether1 + wlan1');
    if (!bridgedOk(B)) bReasons.push('LHG-B: bridge1 belum berisi ether1 + wlan1');
    const sta = STA_MODES.includes(modeA) ? modeA : modeB;
    if (sta === 'station') bReasons.push('mode station tidak bisa mem-bridge L2 transparan — pakai station-bridge');
  }
  const bridged = connected && bReasons.length === 0;

  // Kualitas link → data rate & throughput
  const maxRate = A.wlan.channelWidth === '20/40mhz-Ce' ? 300 : 144.4;
  const q = signal >= -60 ? 1 : signal >= -65 ? 0.8 : signal >= -70 ? 0.6 : signal >= -75 ? 0.35 : signal >= -80 ? 0.12 : 0;
  const rate = connected ? Math.round(maxRate * q * 10) / 10 : 0;
  const eff = A.wlan.protocol === 'nv2' ? 0.7 : 0.55;
  const throughput = connected ? Math.min(94, Math.round(rate * eff * 10) / 10) : 0;
  const ccq = connected ? Math.max(20, Math.min(99, Math.round(100 + (signal + 55) * 1.5))) : 0;

  return {
    powered,
    apSide,
    freq,
    offA,
    offB,
    signal,
    fspl: Math.round(loss * 10) / 10,
    connected,
    bridged,
    reasons: connected ? bReasons : reasons,
    rate,
    throughput,
    ccq,
    quality: signal >= PTP.goodSignal ? 'baik' : signal >= PTP.minSignal ? 'lemah' : 'tidak ada',
  };
}
