// Utilitas IPv4: parsing, validasi, dan perhitungan subnet.

export function ipToInt(ip) {
  const parts = String(ip).trim().split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n >>> 0;
}

export function intToIp(n) {
  n = n >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export const isIp = (s) => ipToInt(s) !== null;

export function prefixToMask(prefix) {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

export function maskToPrefix(mask) {
  const m = ipToInt(mask);
  if (m === null) return null;
  const bits = m.toString(2).padStart(32, '0');
  if (!/^1*0*$/.test(bits)) return null;
  return bits.indexOf('0') === -1 ? 32 : bits.indexOf('0');
}

/** Parse "a.b.c.d/nn" (atau tanpa prefix = /32). Mengembalikan null bila tidak valid. */
export function parseCidr(str) {
  const m = String(str).trim().match(/^([\d.]+)(?:\/(\d{1,2}))?$/);
  if (!m) return null;
  const ip = ipToInt(m[1]);
  const prefix = m[2] === undefined ? 32 : Number(m[2]);
  if (ip === null || prefix > 32) return null;
  const mask = prefixToMask(prefix);
  return {
    ip,
    prefix,
    mask,
    network: (ip & mask) >>> 0,
    broadcast: (ip | (~mask >>> 0)) >>> 0,
    text: `${intToIp(ip)}/${prefix}`,
  };
}

export function inSubnet(ip, cidr) {
  const a = typeof ip === 'number' ? ip : ipToInt(ip);
  const c = typeof cidr === 'string' ? parseCidr(cidr) : cidr;
  if (a === null || !c) return false;
  return ((a & c.mask) >>> 0) === c.network;
}

export function networkText(cidr) {
  const c = typeof cidr === 'string' ? parseCidr(cidr) : cidr;
  return c ? intToIp(c.network) : '';
}

/** Alamat privat (RFC1918) atau loopback — tidak dirutekan di Internet. */
export function isPrivate(ip) {
  const n = typeof ip === 'number' ? ip : ipToInt(ip);
  if (n === null) return false;
  return (
    inSubnet(n, '10.0.0.0/8') ||
    inSubnet(n, '172.16.0.0/12') ||
    inSubnet(n, '192.168.0.0/16') ||
    inSubnet(n, '127.0.0.0/8') ||
    inSubnet(n, '169.254.0.0/16')
  );
}
