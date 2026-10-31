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

export const isPrivateHostname = (hostname) => {
  const normalized = (hostname || '').toLowerCase().replace(/^\[|\]$/g, '');

  if (
    normalized === '' ||
    normalized === 'localhost' ||
    normalized === '::1' ||
    normalized === '::' ||
    normalized === '0.0.0.0' ||
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4 = normalized.split('.');
  if (ipv4.length === 4) {
    const parts = ipv4.map(Number);
    if (
      parts.every(part => Number.isInteger(part) && part >= 0 && part <= 255)
    ) {
      return isPrivateIpv4(parts);
    }
  }

  if (normalized.includes(':')) {
    const mappedIpv4 = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedIpv4) {
      const mappedParts = mappedIpv4[1].split('.').map(Number);
      return isPrivateIpv4(mappedParts);
    }
    return (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    );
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

export const isSafeExternalUrl = (value) => {
  if (typeof value !== 'string' || !value.trim()) {
    return false;
  }
  try {
    const {protocol} = new URL(value.trim());
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

export const isSameSite = (a, b) => {
  const left = (a || '').toLowerCase().replace(/^www\./, '');
  const right = (b || '').toLowerCase().replace(/^www\./, '');
  if (left === right) {
    return true;
  }
  const leftParts = left.split('.').slice(-2).join('.');
  const rightParts = right.split('.').slice(-2).join('.');
  return Boolean(leftParts && rightParts && leftParts === rightParts);
};
