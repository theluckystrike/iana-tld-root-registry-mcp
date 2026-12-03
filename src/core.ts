// Core business logic for IANA Root Zone TLD validation and RDAP registry lookups.
import type { FetchText } from './types.js';

export const REPO = 'iana-tld-root-registry-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

const IANA_TLD_LIST_URL = 'https://data.iana.org/TLD/tlds-alpha-by-domain.txt';
const IANA_RDAP_BASE = 'https://rdap.iana.org';

export class InputError extends Error {}

export type TldCategory = 'ccTLD' | 'IDN' | 'gTLD';

function classifyTld(tldUpper: string): TldCategory {
  if (tldUpper.startsWith('XN--')) return 'IDN';
  if (tldUpper.length === 2 && /^[A-Z]{2}$/.test(tldUpper)) return 'ccTLD';
  return 'gTLD';
}

function extractTld(raw: string): string {
  const trimmed = raw.trim().replace(/^\.+|\.+$/g, '');
  if (!trimmed) throw new InputError('tld or domain is required (e.g. "com", "io", "example.ai").');
  const label = trimmed.includes('.') ? trimmed.split('.').pop() ?? '' : trimmed;
  const clean = label.toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(clean)) {
    throw new InputError(`TLD "${raw}" contains unsupported characters. Use ASCII or Punycode (XN--...) labels.`);
  }
  return clean;
}

interface ParsedTldList {
  version: string | null;
  lastUpdated: string | null;
  tlds: string[];
  set: Set<string>;
}

async function fetchTldList(fetchText: FetchText): Promise<ParsedTldList> {
  const raw = await fetchText(IANA_TLD_LIST_URL, { cacheTtl: 3600, accept: 'text/plain,*/*' });
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let version: string | null = null;
  let lastUpdated: string | null = null;
  const tlds: string[] = [];

  for (const line of lines) {
    if (line.startsWith('#')) {
      const m = line.match(/Version\s+(\d+),\s*Last Updated\s+(.+)$/i);
      if (m) {
        version = m[1];
        lastUpdated = m[2].trim();
      }
      continue;
    }
    tlds.push(line.toUpperCase());
  }

  return { version, lastUpdated, tlds, set: new Set(tlds) };
}

function parseJson<T>(raw: string, ctx: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error(`Invalid JSON from IANA RDAP (${ctx}).`);
  }
}

function extractVcardField(vcardArray: unknown, field: string): string | null {
  if (!Array.isArray(vcardArray) || !Array.isArray(vcardArray[1])) return null;
  for (const entry of vcardArray[1]) {
    if (Array.isArray(entry) && entry[0] === field && typeof entry[3] === 'string') {
      return entry[3];
    }
  }
  return null;
}

export async function validateTld(
  fetchText: FetchText,
  args: { tld: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const tldUpper = extractTld(args.tld);
  const list = await fetchTldList(fetchText);
  const isDelegated = list.set.has(tldUpper);
  const category = classifyTld(tldUpper);

  const summary = isDelegated
    ? `.${tldUpper.toLowerCase()} is a valid delegated IANA ${category} (root list version ${list.version ?? 'unknown'}).`
    : `.${tldUpper.toLowerCase()} is NOT present in the official IANA Root Zone TLD list (version ${list.version ?? 'unknown'}).`;

  return {
    summary,
    input: args.tld,
    normalizedTld: tldUpper.toLowerCase(),
    isDelegated,
    category,
    isPunycodeIdn: tldUpper.startsWith('XN--'),
    ianaVersion: list.version,
    ianaLastUpdated: list.lastUpdated,
  };
}

export async function lookupTldRdap(
  fetchText: FetchText,
  args: { tld: string }
): Promise<Record<string, unknown> & { summary: string }> {
  const tldUpper = extractTld(args.tld);
  const tldLower = tldUpper.toLowerCase();
  const raw = await fetchText(`${IANA_RDAP_BASE}/domain/${encodeURIComponent(tldLower)}`, { cacheTtl: 3600 });
  const d = parseJson<Record<string, any>>(raw, `rdap/domain/${tldLower}`);

  const nameservers = Array.isArray(d.nameservers)
    ? d.nameservers.map((ns: any) => ({
        ldhName: ns.ldhName ?? null,
        ipv4: Array.isArray(ns.ipAddresses?.v4) ? ns.ipAddresses.v4 : [],
        ipv6: Array.isArray(ns.ipAddresses?.v6) ? ns.ipAddresses.v6 : [],
      }))
    : [];

  const events = Array.isArray(d.events)
    ? d.events.map((ev: any) => ({ action: ev.eventAction ?? null, date: ev.eventDate ?? null }))
    : [];

  const entities = Array.isArray(d.entities)
    ? d.entities.map((ent: any) => ({
        roles: Array.isArray(ent.roles) ? ent.roles : [],
        name: extractVcardField(ent.vcardArray, 'fn'),
        org: extractVcardField(ent.vcardArray, 'org'),
      }))
    : [];

  const status = Array.isArray(d.status) ? d.status : [];
  const regEvent = events.find((e: any) => e.action === 'registration');
  const sponsor = entities.find((e: any) => e.roles.includes('sponsor') || e.roles.includes('registrant'));

  const summary = `IANA RDAP for .${tldLower} (${classifyTld(tldUpper)}): ${nameservers.length} nameservers${sponsor?.name ? `, operator "${sponsor.name}"` : ''}${regEvent?.date ? `, registered ${String(regEvent.date).slice(0, 10)}` : ''}.`;

  return {
    summary,
    tld: tldLower,
    category: classifyTld(tldUpper),
    ldhName: d.ldhName ?? tldLower,
    status,
    nameserverCount: nameservers.length,
    nameservers,
    events,
    entities,
    rdapUrl: `${IANA_RDAP_BASE}/domain/${tldLower}`,
  };
}

export async function searchTldsByPattern(
  fetchText: FetchText,
  args: { query: string; match_mode?: 'contains' | 'prefix' | 'suffix'; category?: 'all' | 'gtld' | 'cctld' | 'idn'; limit?: number }
): Promise<Record<string, unknown> & { summary: string }> {
  const q = args.query.trim().replace(/^\.+/, '').toUpperCase();
  if (!q) throw new InputError('query is required to search TLDs.');
  const mode = args.match_mode ?? 'contains';
  const cat = args.category ?? 'all';
  const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);

  const list = await fetchTldList(fetchText);
  let matches = list.tlds.filter((t) => {
    if (mode === 'prefix') return t.startsWith(q);
    if (mode === 'suffix') return t.endsWith(q);
    return t.includes(q);
  });

  if (cat !== 'all') {
    matches = matches.filter((t) => classifyTld(t).toLowerCase() === cat);
  }

  const sliced = matches.slice(0, limit).map((t) => ({
    tld: t.toLowerCase(),
    category: classifyTld(t),
  }));

  const summary = `Found ${matches.length} IANA TLDs (${mode} "${q.toLowerCase()}", category=${cat}), returning ${sliced.length}.`;

  return {
    summary,
    query: q.toLowerCase(),
    matchMode: mode,
    categoryFilter: cat,
    ianaVersion: list.version,
    totalMatched: matches.length,
    tlds: sliced,
  };
}

export async function getTldRegistryStats(
  fetchText: FetchText
): Promise<Record<string, unknown> & { summary: string }> {
  const list = await fetchTldList(fetchText);
  let ccTldCount = 0;
  let idnCount = 0;
  let gTldCount = 0;
  const lengthDistribution: Record<string, number> = {};

  for (const t of list.tlds) {
    const cat = classifyTld(t);
    if (cat === 'ccTLD') ccTldCount++;
    else if (cat === 'IDN') idnCount++;
    else gTldCount++;

    const bucket = t.length <= 2 ? '2' : t.length <= 4 ? '3-4' : t.length <= 8 ? '5-8' : '9+';
    lengthDistribution[bucket] = (lengthDistribution[bucket] ?? 0) + 1;
  }

  const summary = `IANA Root Zone (version ${list.version ?? 'unknown'}) lists ${list.tlds.length} delegated TLDs: ${gTldCount} gTLDs, ${ccTldCount} ccTLDs, and ${idnCount} Punycode IDN TLDs.`;

  return {
    summary,
    ianaVersion: list.version,
    ianaLastUpdated: list.lastUpdated,
    totalTlds: list.tlds.length,
    gTldCount,
    ccTldCount,
    idnCount,
    lengthDistribution,
  };
}

export async function checkPunycodeIdnTlds(
  fetchText: FetchText,
  args: { query?: string; limit?: number }
): Promise<Record<string, unknown> & { summary: string }> {
  const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
  const q = args.query?.trim().replace(/^\.+/, '').toUpperCase() || '';

  const list = await fetchTldList(fetchText);
  let idns = list.tlds.filter((t) => t.startsWith('XN--'));
  if (q) {
    idns = idns.filter((t) => t.includes(q));
  }

  const sliced = idns.slice(0, limit).map((t) => ({
    tld: t.toLowerCase(),
    aceSuffix: t.slice(4).toLowerCase(),
    length: t.length,
  }));

  const summary = `Found ${idns.length} Punycode IDN TLDs in the IANA root zone${q ? ` matching "${args.query}"` : ''}, returning ${sliced.length}.`;

  return {
    summary,
    ianaVersion: list.version,
    totalIdnTlds: idns.length,
    idnTlds: sliced,
  };
}
