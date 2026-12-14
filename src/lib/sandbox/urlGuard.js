const isPrivateIpv4 = (parts) => {
  const [first, second] = parts;
  if (first === 10 || first === 127 || first === 0) {
    return true;
  }
  if (first === 169 && second === 254) {
    return true;
  }
  if (first === 172 && second >= 16 && second <= 31) {
    return true;
  }
  if (first === 192 && second === 168) {
    return true;
  }
  if (first === 100 && second >= 64 && second <= 127) {
    return true;
  }
  // multicast and reserved
  return first >= 224;
};

const parseIpv4Part = (segment) => {
  if (!segment) return null;
  if (/^0x[0-9a-f]+$/i.test(segment)) {
    const n = Number.parseInt(segment.slice(2), 16);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (/^0[0-7]+$/.test(segment)) {
    const n = Number.parseInt(segment, 8);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  if (/^\d+$/.test(segment)) {
    const n = Number.parseInt(segment, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  }
  return null;
};

const parseNonCanonicalIpv4 = (host) => {
  const parts = host.split('.');
  if (parts.length === 0 || parts.length > 4) return null;
  const nums = parts.map(parseIpv4Part);
  if (nums.some((n) => n === null)) return null;

  if (nums.length === 1) {
    const v = nums[0];
    if (v > 0xffffffff) return null;
    /* eslint-disable no-bitwise */
    return [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
    /* eslint-enable no-bitwise */
  }
  if (nums.length === 2) {
    const [a, b] = nums;
    if (a > 0xff || b > 0xffffff) return null;
    /* eslint-disable no-bitwise */
    return [a, (b >>> 16) & 0xff, (b >>> 8) & 0xff, b & 0xff];
    /* eslint-enable no-bitwise */
  }
  if (nums.length === 3) {
    const [a, b, c] = nums;
    if (a > 0xff || b > 0xff || c > 0xffff) return null;
    /* eslint-disable no-bitwise */
    return [a, b, (c >>> 8) & 0xff, c & 0xff];
    /* eslint-enable no-bitwise */
  }
  if (nums.some((n) => n > 0xff)) return null;
  return nums;
};

const parseIpv6Hextets = (raw) => {
  let addr = raw;
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) {
    addr = addr.slice(0, zoneIdx);
  }
  if (!addr) return null;

  const lastColon = addr.lastIndexOf(':');
  let embeddedIpv4 = null;
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const tail = addr.slice(lastColon + 1);
    const v4Parts = tail.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
    if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return null;
    }
    /* eslint-disable no-bitwise */
    embeddedIpv4 = [(v4Parts[0] << 8) | v4Parts[1], (v4Parts[2] << 8) | v4Parts[3]];
    /* eslint-enable no-bitwise */
    addr = addr.slice(0, lastColon + 1);
    if (addr.endsWith(':') && !addr.endsWith('::')) {
      addr = addr.slice(0, -1);
    }
  }

  const dblParts = addr.split('::');
  if (dblParts.length > 2) return null;

  const parseSide = (side) => {
    if (!side) return [];
    const groups = side.split(':');
    const out = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
      out.push(Number.parseInt(g, 16));
    }
    return out;
  };

  const head = parseSide(dblParts[0]);
  if (!head) return null;
  const tail = dblParts.length === 2 ? parseSide(dblParts[1]) : [];
  if (!tail) return null;

  const targetLen = embeddedIpv4 ? 6 : 8;
  if (dblParts.length === 1) {
    if (head.length !== targetLen) return null;
    return embeddedIpv4 ? [...head, ...embeddedIpv4] : head;
  }

  const missing = targetLen - head.length - tail.length;
  if (missing < 0) return null;
  const zeros = new Array(missing).fill(0);
  return embeddedIpv4 ? [...head, ...zeros, ...tail, ...embeddedIpv4] : [...head, ...zeros, ...tail];
};

const isPrivateIpv6 = (hextets) => {
  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
  const isAllZeroPrefix = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0;

  // Unspecified (::) and Loopback (::1)
  if (isAllZeroPrefix && h4 === 0 && h5 === 0 && h6 === 0 && (h7 === 0 || h7 === 1)) {
    return true;
  }
  // IPv4-mapped (::ffff:0:0/96) and IPv4-translated (::ffff:0:0:0/96) and IPv4-compatible (::/96)
  if (
    isAllZeroPrefix &&
    ((h4 === 0 && h5 === 0xffff) || (h4 === 0xffff && h5 === 0) || (h4 === 0 && h5 === 0))
  ) {
    /* eslint-disable no-bitwise */
    return isPrivateIpv4([(h6 >>> 8) & 0xff, h6 & 0xff, (h7 >>> 8) & 0xff, h7 & 0xff]);
    /* eslint-enable no-bitwise */
  }
  // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
  if (h0 === 0x0064 && (h1 === 0xff9b || h1 === 0xff9b) && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return true;
  }
  if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0x0001) {
    return true;
  }
  // Discard (100::/64)
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) {
    return true;
  }
  // Teredo (2001::/32) & documentation (2001:db8::/32)
  if (h0 === 0x2001 && (h1 === 0x0000 || h1 === 0x0db8)) {
    return true;
  }
  // 6to4 (2002::/16) — check embedded IPv4
  if (h0 === 0x2002) {
    /* eslint-disable no-bitwise */
    return isPrivateIpv4([(h1 >>> 8) & 0xff, h1 & 0xff, (h2 >>> 8) & 0xff, h2 & 0xff]);
    /* eslint-enable no-bitwise */
  }
  /* eslint-disable no-bitwise */
  // Unique Local (fc00::/7)
  if ((h0 & 0xfe00) === 0xfc00) {
    return true;
  }
  // Link-Local (fe80::/10) and deprecated Site-Local (fec0::/10)
  if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) {
    return true;
  }
  // Multicast (ff00::/8)
  if ((h0 & 0xff00) === 0xff00) {
    return true;
  }
  /* eslint-enable no-bitwise */
  return false;
};

export const isPrivateHostname = (hostname) => {
  const normalized = (hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');

  if (
    normalized === '' ||
    normalized === 'localhost' ||
    normalized === 'ip6-localhost' ||
    normalized === 'ip6-loopback' ||
    normalized === '::1' ||
    normalized === '::' ||
    normalized === '0.0.0.0' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.localdomain') ||
    normalized.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Parts = parseNonCanonicalIpv4(normalized);
  if (ipv4Parts) {
    return isPrivateIpv4(ipv4Parts);
  }

  if (normalized.includes(':')) {
    const hextets = parseIpv6Hextets(normalized);
    if (!hextets) return true;
    return isPrivateIpv6(hextets);
  }

  return false;
};

export const validateProviderUrl = (value) => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error('Provider URL is required');
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Provider URL is not valid');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Provider URL is not allowed');
  }
  if (url.username || url.password) {
    throw new Error('Provider URL is not allowed');
  }
  if (isPrivateHostname(url.hostname)) {
    throw new Error('Provider URL is not allowed');
  }
  return url;
};
