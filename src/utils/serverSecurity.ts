export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Checks whether an IPv4 quartet falls inside any loopback, RFC1918 private,
 * link-local / cloud metadata, CGNAT, documentation, multicast, or reserved range.
 */
export function isPrivateIPv4Parts(a: number, b: number, c: number, d: number): boolean {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    !Number.isInteger(d) ||
    a < 0 ||
    a > 255 ||
    b < 0 ||
    b > 255 ||
    c < 0 ||
    c > 255 ||
    d < 0 ||
    d > 255
  ) {
    return true;
  }
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local / Cloud Metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & Reserved & Broadcast
  return false;
}

/**
 * Parses an IPv6 literal (with optional trailing embedded IPv4 and `::` compression)
 * into eight 16-bit integers. Returns null if malformed.
 */
function parseIpv6ToHextets(raw: string): number[] | null {
  let addr = raw.trim().toLowerCase();
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) addr = addr.slice(0, zoneIdx);
  if (!addr || !addr.includes(':')) return null;

  const doubleColonParts = addr.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (segStr: string): number[] | null => {
    if (!segStr) return [];
    const tokens = segStr.split(':');
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (tok.includes('.')) {
        // Embedded IPv4 may only appear as the final token
        if (i !== tokens.length - 1) return null;
        const v4Parts = tok.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
        if (
          v4Parts.length !== 4 ||
          v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
        ) {
          return null;
        }
        out.push((v4Parts[0] << 8) | v4Parts[1], (v4Parts[2] << 8) | v4Parts[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(Number.parseInt(tok, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(addr);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegmentList(doubleColonParts[0]);
  const right = parseSegmentList(doubleColonParts[1]);
  if (!left || !right) return null;
  const zeroFill = 8 - (left.length + right.length);
  if (zeroFill < 1) return null;
  return [...left, ...new Array<number>(zeroFill).fill(0), ...right];
}

function hextetsPairToIpv4(hi: number, lo: number): [number, number, number, number] {
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

/**
 * Returns true if the input string is syntactically an IPv4 or IPv6 literal
 * rather than a DNS domain name.
 */
export function isIpLiteralAddress(hostRaw: string): boolean {
  if (typeof hostRaw !== 'string') return false;
  const trimmed = hostRaw.trim().replace(/^\[|\]$/g, '').split('%')[0];
  if (!trimmed) return false;
  if (trimmed.includes(':')) {
    return parseIpv6ToHextets(trimmed) !== null;
  }
  const parts = trimmed.split('.');
  return parts.length === 4 && parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

/**
 * Returns true for any private, loopback, link-local, metadata, ULA, multicast,
 * IPv4-mapped/compatible private IPv6, NAT64, 6to4-private, or malformed IP string.
 */
export function isPrivateOrReservedIp(ipRaw: string): boolean {
  if (typeof ipRaw !== 'string') return true;
  const ip = ipRaw.trim().replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (!ip) return true;

  if (!ip.includes(':')) {
    const parts = ip.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
    if (parts.length !== 4) return true;
    return isPrivateIPv4Parts(parts[0], parts[1], parts[2], parts[3]);
  }

  const g = parseIpv6ToHextets(ip);
  if (!g) return true; // Fail closed on malformed IPv6

  // Unspecified (::) and Loopback (::1)
  const prefixAllZero = g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0;
  if (prefixAllZero && g[5] === 0 && g[6] === 0 && (g[7] === 0 || g[7] === 1)) {
    return true;
  }

  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96)
  if (prefixAllZero && (g[5] === 0xffff || g[5] === 0)) {
    const [a, b, c, d] = hextetsPairToIpv4(g[6], g[7]);
    return isPrivateIPv4Parts(a, b, c, d);
  }

  // IPv4-translated (::ffff:0:0:0/96)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
    const [a, b, c, d] = hextetsPairToIpv4(g[6], g[7]);
    return isPrivateIPv4Parts(a, b, c, d);
  }

  // NAT64 well-known (64:ff9b::/96) & local-use (64:ff9b:1::/48)
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    if (g[2] === 0x0001) return true;
    if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
      const [a, b, c, d] = hextetsPairToIpv4(g[6], g[7]);
      return isPrivateIPv4Parts(a, b, c, d);
    }
  }

  // ULA fc00::/7
  if ((g[0] & 0xfe00) === 0xfc00) return true;
  // Link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfe80) return true;
  // Deprecated site-local fec0::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((g[0] & 0xff00) === 0xff00) return true;
  // Discard prefix 100::/64
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
  // Documentation 2001:db8::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
  // Teredo 2001::/32
  if (g[0] === 0x2001 && g[1] === 0x0000) return true;
  // 6to4 2002::/16 (check embedded IPv4 in groups 1 & 2)
  if (g[0] === 0x2002) {
    const [a, b, c, d] = hextetsPairToIpv4(g[1], g[2]);
    return isPrivateIPv4Parts(a, b, c, d);
  }

  return false;
}

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.arpa',
  '.localdomain',
  '.home.arpa',
];

/**
 * Validates URL syntax before DNS lookup so only public HTTPS URLs on port 443
 * (with no credentials, internal TLDs, single-label hosts, or literal private IPs) proceed.
 */
export function validatePublicHttpsUrlSyntax(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credentials in URL are not allowed.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Only standard HTTPS port 443 is permitted.');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) {
    throw new Error('Blocked empty host.');
  }
  if (
    host === 'localhost' ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw new Error('Blocked private or internal host.');
  }

  // IPv6 bracketed literal
  if (host.startsWith('[') || host.includes(':')) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Blocked private or loopback IPv6 host.');
    }
    return parsed;
  }

  // Reject single-label hostnames (e.g. Docker/K8s service names like "redis" or integer IPs)
  if (!host.includes('.')) {
    throw new Error('Blocked single-label internal host.');
  }

  // IPv4 literal check (also covers normalized hex/octal/integer inputs handled by WHATWG URL)
  if (/^[\d.]+$/.test(host) || /^(0x[0-9a-f]+|0[0-7]+)(\.|$)/i.test(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Blocked private or loopback host.');
    }
  }

  return parsed;
}

/**
 * Validates a browser WebSocket Upgrade Origin strictly against the server's trusted Host header.
 * Rejects malformed, 'null', or non-HTTP(S)/Tauri origins.
 */
export function isSafeWebSocketOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined
): boolean {
  if (!originHeader) return true; // Non-browser native / CLI clients do not send Origin
  const trimmedOrigin = originHeader.trim();
  if (!trimmedOrigin || trimmedOrigin.toLowerCase() === 'null') return false;

  try {
    const parsedOrigin = new URL(trimmedOrigin);
    if (
      parsedOrigin.protocol !== 'https:' &&
      parsedOrigin.protocol !== 'http:' &&
      parsedOrigin.protocol !== 'tauri:'
    ) {
      return false;
    }
    const originHost = parsedOrigin.host.toLowerCase();
    const expectedHost = (hostHeader || '').split(',')[0].trim().toLowerCase();
    if (!expectedHost) return false;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

/**
 * Normalizes upstream MIME headers by keeping only the base `type/subtype` and stripping
 * parameters/control characters to prevent header injection or active MIME sniffing.
 */
export function sanitizeMimeHeader(raw: string | null | undefined, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const base = raw.split(';')[0].replace(/[\r\n\u0000-\u001f\u007f]/g, '').trim().toLowerCase();
  return /^[a-z0-9!#$&^_+\-]+\/[a-z0-9!#$&^_+\-.]+$/.test(base) ? base : fallback;
}

/**
 * Bounded in-memory sliding-window rate limiter keyed by client IP / bucket.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxKeys: number;

  constructor(options: { windowMs: number; maxRequests: number; maxKeys?: number }) {
    this.windowMs = Math.max(1000, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.maxKeys = Math.max(64, options.maxKeys ?? 5000);
  }

  consume(key: string, nowMs = Date.now()): RateLimitResult {
    const normalizedKey = key.trim().slice(0, 160) || 'unknown';
    const cutoff = nowMs - this.windowMs;
    const prev = this.buckets.get(normalizedKey) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= this.maxRequests) {
      const oldestActive = active[0] ?? nowMs;
      const retryAfterSec = Math.max(1, Math.ceil((oldestActive + this.windowMs - nowMs) / 1000));
      // Refresh recency and persist pruned list
      this.buckets.delete(normalizedKey);
      this.buckets.set(normalizedKey, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec,
      };
    }

    active.push(nowMs);
    if (!this.buckets.has(normalizedKey) && this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) this.buckets.delete(oldestKey);
    } else {
      this.buckets.delete(normalizedKey);
    }
    this.buckets.set(normalizedKey, active);

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSec: 0,
    };
  }
}
