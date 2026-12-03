import { describe, expect, it } from 'vitest';
import {
  checkPunycodeIdnTlds,
  getTldRegistryStats,
  InputError,
  lookupTldRdap,
  searchTldsByPattern,
  validateTld,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import type { FetchText } from '../src/types.js';

const SAMPLE_LIST = [
  '# Version 2026120300, Last Updated Thu Dec  3 07:07:01 2026 UTC',
  'AI',
  'APP',
  'CLOUD',
  'COM',
  'DEV',
  'IO',
  'ORG',
  'XN--FIQS8S',
  'XN--P1AI',
].join('\n');

const SAMPLE_RDAP_COM = {
  rdapConformance: ['rdap_level_0'],
  objectClassName: 'domain',
  ldhName: 'com',
  status: ['active'],
  nameservers: [
    { ldhName: 'a.gtld-servers.net', ipAddresses: { v4: ['192.5.6.30'], v6: ['2001:503:a83e::2:30'] } },
    { ldhName: 'b.gtld-servers.net', ipAddresses: { v4: ['192.33.14.30'], v6: [] } },
  ],
  events: [
    { eventAction: 'registration', eventDate: '1985-01-01T00:00:00Z' },
    { eventAction: 'last changed', eventDate: '2026-06-01T00:00:00Z' },
  ],
  entities: [
    {
      roles: ['sponsor'],
      vcardArray: ['vcard', [['version', {}, 'text', '4.0'], ['fn', {}, 'text', 'VeriSign Global Registry Services']]],
    },
  ],
};

const mockFetch: FetchText = async (url) => {
  if (url === 'https://data.iana.org/TLD/tlds-alpha-by-domain.txt') return SAMPLE_LIST;
  if (url === 'https://rdap.iana.org/domain/com') return JSON.stringify(SAMPLE_RDAP_COM);
  throw new Error(`HTTP 404 for ${url}`);
};

describe('iana-tld-root-registry-mcp', () => {
  it('validateTld recognizes delegated gTLD from hostname', async () => {
    const res = await validateTld(mockFetch, { tld: 'api.example.com' });
    expect(res.isDelegated).toBe(true);
    expect(res.normalizedTld).toBe('com');
    expect(res.category).toBe('gTLD');
  });

  it('validateTld classifies 2-letter TLD as ccTLD', async () => {
    const res = await validateTld(mockFetch, { tld: '.ai' });
    expect(res.isDelegated).toBe(true);
    expect(res.category).toBe('ccTLD');
  });

  it('validateTld returns isDelegated=false for nonexistent TLD', async () => {
    const res = await validateTld(mockFetch, { tld: 'notarealtld' });
    expect(res.isDelegated).toBe(false);
  });

  it('validateTld rejects invalid characters', async () => {
    await expect(validateTld(mockFetch, { tld: 'bad$tld' })).rejects.toThrow(InputError);
  });

  it('lookupTldRdap parses nameservers, operator, and registration date', async () => {
    const res = await lookupTldRdap(mockFetch, { tld: 'com' });
    expect(res.nameserverCount).toBe(2);
    expect((res.entities as any[])[0].name).toBe('VeriSign Global Registry Services');
    expect(res.summary).toContain('1985-01-01');
  });

  it('searchTldsByPattern supports prefix matching', async () => {
    const res = await searchTldsByPattern(mockFetch, { query: 'co', match_mode: 'prefix' });
    expect(res.totalMatched).toBe(1);
    expect((res.tlds as any[])[0].tld).toBe('com');
  });

  it('searchTldsByPattern supports category filtering', async () => {
    const res = await searchTldsByPattern(mockFetch, { query: 'i', category: 'cctld' });
    expect(res.totalMatched).toBe(2);
  });

  it('getTldRegistryStats computes counts across gTLD, ccTLD, and IDN', async () => {
    const res = await getTldRegistryStats(mockFetch);
    expect(res.ianaVersion).toBe('2026120300');
    expect(res.totalTlds).toBe(9);
    expect(res.gTldCount).toBe(5);
    expect(res.ccTldCount).toBe(2);
    expect(res.idnCount).toBe(2);
  });

  it('checkPunycodeIdnTlds lists all IDN TLDs', async () => {
    const res = await checkPunycodeIdnTlds(mockFetch, {});
    expect(res.totalIdnTlds).toBe(2);
  });

  it('checkPunycodeIdnTlds filters by Punycode substring', async () => {
    const res = await checkPunycodeIdnTlds(mockFetch, { query: 'p1ai' });
    expect(res.totalIdnTlds).toBe(1);
    expect((res.idnTlds as any[])[0].tld).toBe('xn--p1ai');
  });

  it('normalizeProtocolVersion clamps future 2026-07-28 header down to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
