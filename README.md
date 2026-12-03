# iana-tld-root-registry-mcp

Live IANA Root Zone top-level domain (TLD) validation, RDAP registry lookups, pattern search, Punycode IDN filtering, and root statistics over Model Context Protocol (MCP). DNS engineers, email validation pipelines, and threat intelligence teams can query authoritative IANA data with zero API keys and zero sign-up. It connects right away.

## Hosted endpoint

Point any Streamable HTTP MCP client at the free hosted Cloudflare Worker endpoint.

```text
https://iana-tld-root-registry-mcp.lipmichal.workers.dev/mcp
```

## Available tools

| Tool | Purpose |
| --- | --- |
| `validate_tld` | Check whether a TLD or domain suffix is delegated in the official IANA Root Zone list |
| `lookup_tld_rdap` | Query `rdap.iana.org` for authoritative nameservers, registry operator, and registration dates |
| `search_tlds_by_pattern` | Search official IANA TLDs by substring, prefix, or suffix with category filters |
| `get_tld_registry_stats` | Return live IANA root list version, total TLD counts, and gTLD/ccTLD/IDN breakdown |
| `check_punycode_idn_tlds` | List or search Internationalized Domain Name (IDN) Punycode (`xn--`) TLDs in the root |

## Client configuration

Add the remote URL to Claude Desktop, Cursor, or VS Code MCP settings.

```json
{
  "mcpServers": {
    "iana-tld-root-registry": {
      "url": "https://iana-tld-root-registry-mcp.lipmichal.workers.dev/mcp"
    }
  }
}
```

## Run locally over stdio

You can also run the server locally on Node 20 or newer over stdio.

```bash
npm install
npm run build
npm start
```

## Compliance and reliability

Every upstream request queries `data.iana.org/TLD/tlds-alpha-by-domain.txt` and `rdap.iana.org` with a polite `User-Agent` header (`mcpstamp-iana-tld/1.0 (hello@mcpstamp.com)`) and automatic retry on transient network or 5xx errors. Cloudflare edge caching applies only to HTTP 2xx responses, so upstream faults don't linger in cache. All five tools declare read-only, non-destructive, idempotent, open-world annotations, and the Worker negotiates protocol version `2026-07-28` down to the SDK version cleanly.

## More MCP Servers and Readiness Check

This server belongs to the public MCP directory maintained by MCPStamp and Zovo.

- [Free live-data MCP directory](https://www.mcpstamp.com/free-servers/) with hosted keyless endpoints and client setup guides.
- [Free MCP readiness checker](https://www.mcpstamp.com/check/) to score any MCP server for Claude, ChatGPT, and registry submission.
- [MCP Readiness Audit ($490)](https://www.mcpstamp.com/services/#audit) for teams shipping a production server who want a hands-on security, schema, and store review.
- [Zovo Pro MCP Bundle ($39 one-time)](https://mcp.zovo.one/buy/bundle?src=gh.iana-tld-root-registry-mcp) with hosted commercial servers and priority endpoints.
