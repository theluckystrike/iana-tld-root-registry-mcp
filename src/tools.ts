// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  checkPunycodeIdnTlds,
  getTldRegistryStats,
  InputError,
  lookupTldRdap,
  REPO,
  searchTldsByPattern,
  validateTld,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'iana-tld-root-registry',
  metaDescription:
    'Live IANA Root Zone TLD validation, RDAP registry lookups, pattern search, IDN Punycode checks, and stats over MCP.',
  intro:
    'Live IANA Root Zone TLD authority and RDAP metadata for domain validation, security filters, and DNS engineering.',
};

export const TOOL_INFO = [
  {
    name: 'validate_tld',
    blurb: 'Validate whether a TLD or domain suffix is delegated in the official IANA Root Zone list.',
  },
  {
    name: 'lookup_tld_rdap',
    blurb: 'Query rdap.iana.org for authoritative TLD nameservers, registry operator, and registration dates.',
  },
  {
    name: 'search_tlds_by_pattern',
    blurb: 'Search official IANA TLDs by substring, prefix, or suffix with optional category filtering.',
  },
  {
    name: 'get_tld_registry_stats',
    blurb: 'Return live IANA root list version, total delegated TLD counts, and gTLD/ccTLD/IDN breakdown.',
  },
  {
    name: 'check_punycode_idn_tlds',
    blurb: 'List or filter Internationalized Domain Name (IDN) Punycode (xn--) TLDs in the IANA root.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream IANA API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'validate_tld',
    {
      title: 'Validate TLD against IANA Root Zone',
      description: 'Check whether a top-level domain or hostname suffix is an officially delegated IANA TLD and classify it as gTLD, ccTLD, or IDN.',
      inputSchema: {
        tld: z.string().min(1).describe('TLD or full domain name (e.g. "com", ".ai", "example.co.uk", "xn--p1ai").'),
      },
      annotations: { title: 'Validate TLD against IANA Root Zone', ...RO },
    },
    wrap((a: any) => validateTld(fetchText, a))
  );

  server.registerTool(
    'lookup_tld_rdap',
    {
      title: 'Lookup TLD RDAP record at IANA',
      description: 'Query rdap.iana.org for a TLD to inspect authoritative nameservers, registry operator, registration date, and status.',
      inputSchema: {
        tld: z.string().min(1).describe('TLD label (e.g. "com", "org", "dev", "ai").'),
      },
      annotations: { title: 'Lookup TLD RDAP record at IANA', ...RO },
    },
    wrap((a: any) => lookupTldRdap(fetchText, a))
  );

  server.registerTool(
    'search_tlds_by_pattern',
    {
      title: 'Search IANA TLDs by pattern',
      description: 'Search the live IANA TLD list using substring, prefix, or suffix matching and optional category filtering.',
      inputSchema: {
        query: z.string().min(1).describe('Search string (e.g. "cloud", "app", "bank").'),
        match_mode: z.enum(['contains', 'prefix', 'suffix']).optional().describe('Match mode (default "contains").'),
        category: z.enum(['all', 'gtld', 'cctld', 'idn']).optional().describe('Optional TLD category filter (default "all").'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum matches to return (default 50).'),
      },
      annotations: { title: 'Search IANA TLDs by pattern', ...RO },
    },
    wrap((a: any) => searchTldsByPattern(fetchText, a))
  );

  server.registerTool(
    'get_tld_registry_stats',
    {
      title: 'Get IANA TLD root registry statistics',
      description: 'Retrieve live IANA root zone list version, last-updated timestamp, and counts of gTLDs, ccTLDs, and Punycode IDN TLDs.',
      inputSchema: {},
      annotations: { title: 'Get IANA TLD root registry statistics', ...RO },
    },
    wrap(() => getTldRegistryStats(fetchText))
  );

  server.registerTool(
    'check_punycode_idn_tlds',
    {
      title: 'List and search Punycode IDN TLDs',
      description: 'List or filter Internationalized Domain Name (IDN) Punycode TLDs (xn--*) delegated in the IANA root zone.',
      inputSchema: {
        query: z.string().optional().describe('Optional Punycode substring filter (e.g. "p1ai", "fiqs8s").'),
        limit: z.number().int().min(1).max(200).optional().describe('Maximum IDN TLDs to return (default 50).'),
      },
      annotations: { title: 'List and search Punycode IDN TLDs', ...RO },
    },
    wrap((a: any) => checkPunycodeIdnTlds(fetchText, a))
  );

  return server;
}
