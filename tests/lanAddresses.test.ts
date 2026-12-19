// CLAUDE.md network rule (owner-approved, #388): sync talks only to other Quote.ED PCs on the same local network, never the internet.
// Ticket #383. Addresses are worked out by hand below.
//   A1  private addresses are 10.x, 172.16.x-172.31.x, 192.168.x and 169.254.x; public ones and 172.32.x are not
//   A2  local networks: private IPv4 interfaces only (no loopback, no public address, no single-address VPN link), with their broadcast address
//   A3  another PC is local only when it is on the same network as one of this PC's local interfaces (or is this PC itself, 127.x)
import { describe, expect, it } from 'vitest';
import type { NetworkInterfaceInfo } from 'node:os';
import { isLanPeer, isPrivateIpv4, lanInterfaces } from '../src/infra/lanAddresses';

const nic = (address: string, netmask: string, internal = false, family: 'IPv4' | 'IPv6' = 'IPv4') => ({ address, netmask, internal, family, mac: '', cidr: null }) as unknown as NetworkInterfaceInfo;

describe('local network addresses (#383, CLAUDE.md network rule)', () => {
  it('A1 private ranges only', () => {
    for (const a of ['10.0.0.1', '172.16.0.1', '172.31.255.254', '192.168.1.5', '169.254.10.20']) expect(isPrivateIpv4(a), a).toBe(true);
    for (const a of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '100.64.0.1', '127.0.0.1', 'not-an-ip', '999.1.1.1']) expect(isPrivateIpv4(a), a).toBe(false);
  });
  it('A2 keeps private interfaces with their broadcast address', () => {
    const lans = lanInterfaces({
      wifi: [nic('192.168.1.23', '255.255.255.0'), nic('fe80::1', 'ffff:ffff:ffff:ffff::', false, 'IPv6')],
      office: [nic('10.0.5.7', '255.255.0.0')],
      lo: [nic('127.0.0.1', '255.0.0.0', true)],
      wan: [nic('41.13.2.9', '255.255.255.0')],
      vpn: [nic('10.8.0.2', '255.255.255.255')],
    });
    expect(lans).toEqual([
      { address: '192.168.1.23', netmask: '255.255.255.0', broadcast: '192.168.1.255' },
      { address: '10.0.5.7', netmask: '255.255.0.0', broadcast: '10.0.255.255' },
    ]);
  });
  it('A3 another PC counts as local only on the same network', () => {
    const lans = [{ address: '192.168.1.23', netmask: '255.255.255.0', broadcast: '192.168.1.255' }];
    expect(isLanPeer('192.168.1.40', lans)).toBe(true);
    expect(isLanPeer('::ffff:192.168.1.40', lans)).toBe(true);
    expect(isLanPeer('192.168.2.40', lans), 'another private network').toBe(false);
    expect(isLanPeer('8.8.8.8', lans), 'the internet').toBe(false);
    expect(isLanPeer('127.0.0.1', lans), 'this PC itself').toBe(true);
    expect(isLanPeer('192.168.1.40', []), 'no local network at all').toBe(false);
  });
});
