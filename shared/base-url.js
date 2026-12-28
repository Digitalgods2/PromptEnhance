// Validates and normalizes Ollama / LM Studio base URLs. Local providers are
// loopback-only by default so a saved or caller-supplied URL cannot be used to
// reach LAN hosts, cloud metadata endpoints, or other SSRF targets.

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

const BLOCKED_HOSTNAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

function fail(message) {
  throw new Error(message);
}

function stripBrackets(hostname) {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function parseIPv4(hostname) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  if (octets.some((part) => part > 255)) return null;
  return octets;
}

function ipv4FromMappedIPv6(hostname) {
  const host = hostname.toLowerCase();
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(host);
  if (dotted) return parseIPv4(dotted[1]);

  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1], 16);
  const lo = Number.parseInt(hex[2], 16);
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function isLoopbackIPv4(octets) {
  return Boolean(octets && octets[0] === 127);
}

function isUnspecifiedIPv4(octets) {
  return Boolean(octets && octets.every((part) => part === 0));
}

function isLinkLocalIPv4(octets) {
  return Boolean(octets && octets[0] === 169 && octets[1] === 254);
}

function isPrivateIPv4(octets) {
  if (!octets) return false;
  if (octets[0] === 10) return true;
  if (octets[0] === 192 && octets[1] === 168) return true;
  if (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) return true;
  if (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) return true;
  return false;
}

function isMetadataIPv4(octets) {
  return Boolean(
    octets &&
      ((octets[0] === 169 && octets[1] === 254 && octets[2] === 169 && octets[3] === 254) ||
        (octets[0] === 169 && octets[1] === 254 && octets[2] === 170 && octets[3] === 2))
  );
}

function classifyIPv4(octets) {
  if (!octets) return null;
  if (isLoopbackIPv4(octets)) return 'loopback';
  if (isMetadataIPv4(octets) || isLinkLocalIPv4(octets)) return 'metadata';
  if (isUnspecifiedIPv4(octets) || isPrivateIPv4(octets)) return 'private';
  return 'public';
}

function expandIPv6(hostname) {
  const host = hostname.toLowerCase();
  if (host.includes('.')) return host;
  const halves = host.split('::');
  if (halves.length > 2) return host;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1) {
    return head.map((part) => part.padStart(4, '0')).join(':');
  }
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return host;
  return [...head, ...Array(missing).fill('0'), ...tail]
    .map((part) => part.padStart(4, '0'))
    .join(':');
}

function classifyIPv6(hostname) {
  const mapped = ipv4FromMappedIPv6(hostname);
  if (mapped) return classifyIPv4(mapped);

  const expanded = expandIPv6(hostname);
  const parts = expanded.split(':');
  if (parts.length === 8 && parts.slice(0, 7).every((part) => part === '0000') && parts[7] === '0001') {
    return 'loopback';
  }
  if (parts.length === 8 && parts.every((part) => part === '0000')) {
    return 'private';
  }

  const first = Number.parseInt(expanded.split(':')[0], 16);
  if (Number.isNaN(first)) return 'public';
  // fc00::/7 unique local, fe80::/10 link-local
  if ((first & 0xfe00) === 0xfc00) return 'private';
  if ((first & 0xffc0) === 0xfe80) return 'metadata';
  return 'public';
}

export function classifyLocalHostname(hostname) {
  const host = stripBrackets((hostname || '').trim().toLowerCase());
  if (!host) return 'invalid';
  if (host === 'localhost') return 'loopback';
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.internal')) return 'metadata';

  const ipv4 = parseIPv4(host);
  if (ipv4) return classifyIPv4(ipv4);
  if (host.includes(':')) return classifyIPv6(host);
  return 'public';
}

export function normalizeLocalBaseUrl(value, defaultUrl) {
  const raw = String(value || defaultUrl || '').trim();
  if (!raw) fail('Base URL is required.');

  let url;
  try {
    url = new URL(raw);
  } catch {
    fail('Base URL is not a valid URL.');
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    fail('Base URL must use http:// or https://.');
  }
  if (url.username || url.password) {
    fail('Base URL must not include credentials.');
  }

  const kind = classifyLocalHostname(url.hostname);
  if (kind === 'loopback') {
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${path === '/' ? '' : path}`;
  }
  if (kind === 'metadata') {
    fail('Base URL cannot target link-local or cloud metadata addresses.');
  }
  if (kind === 'private') {
    fail('Base URL cannot target private or unspecified network addresses.');
  }
  fail('Base URL must point to localhost or a loopback address.');
}
