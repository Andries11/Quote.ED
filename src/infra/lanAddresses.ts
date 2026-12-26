import type { NetworkInterfaceInfo } from 'node:os';

/** One of this PC's connections to a local network, with the address that reaches every PC on it. */
export interface LanInterface { address: string; netmask: string; broadcast: string }

/**
 * @param a an IPv4 address as text
 * @returns it as an unsigned 32-bit number, or null when it is not one
 */
export function ipv4(a: string): number | null {
  const m = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/.exec(a);   // no leading zeros: "010" may be read as octal
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.some(x => x > 255) ? null : (((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0);
}

/**
 * @param n an unsigned 32-bit number
 * @returns it as an IPv4 address
 */
const dotted = (n: number): string => [24, 16, 8, 0].map(s => (n >>> s) & 255).join('.');

/**
 * @param address an address as a socket reports it, possibly "::ffff:192.168.1.5"
 * @returns the plain IPv4 text
 */
export function plainIpv4(address: string): string { return address.startsWith('::ffff:') ? address.slice(7) : address; }

/**
 * Whether an address can only exist on a local network: 10.x, 172.16-31.x, 192.168.x (RFC 1918) and 169.254.x (link-local).
 * @param a an IPv4 address
 * @returns true for those ranges
 */
export function isPrivateIpv4(a: string): boolean {
  const n = ipv4(a);
  if (n === null) return false;
  const within = (base: string, bits: number) => ((n ^ (ipv4(base) as number)) >>> (32 - bits)) === 0;
  return within('10.0.0.0', 8) || within('172.16.0.0', 12) || within('192.168.0.0', 16) || within('169.254.0.0', 16);
}

/**
 * This PC's local networks: IPv4 interfaces with a private address (never loopback, never a public address, never a single-address VPN link).
 * @param all what os.networkInterfaces() returns
 * @returns each local network with its broadcast address
 */
export function lanInterfaces(all: NodeJS.Dict<NetworkInterfaceInfo[]>): LanInterface[] {
  const out: LanInterface[] = [];
  for (const list of Object.values(all)) for (const i of list ?? []) {
    if ((i.family !== 'IPv4' && (i.family as unknown) !== 4) || i.internal || !isPrivateIpv4(i.address)) continue;
    const a = ipv4(i.address) as number, m = ipv4(i.netmask);
    if (m === null || m === 0xFFFFFFFF) continue;
    out.push({ address: i.address, netmask: i.netmask, broadcast: dotted(((a & m) | ~m) >>> 0) });
  }
  return out;
}

/**
 * Whether another PC's address is on the same local network as this PC (the owner's rule: sync never talks to the internet). This PC
 * itself (127.x) counts as local.
 * @param address the other PC's address
 * @param lans this PC's local networks
 * @returns true when sync may talk to that address
 */
export function isLanPeer(address: string, lans: LanInterface[]): boolean {
  const a = plainIpv4(address), n = ipv4(a);
  if (n === null) return false;
  if (n >>> 24 === 127) return true;
  return isPrivateIpv4(a) && lans.some(l => { const m = ipv4(l.netmask) as number; return ((n & m) >>> 0) === (((ipv4(l.address) as number) & m) >>> 0); });
}
