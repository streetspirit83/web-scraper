# CLAUDE.md — web-scraper

## What this repo is

A **Claude skill** for intelligent web scraping and TypeScript-first Apify Actor development. It is a documentation + example-code repository — not a runnable Node.js package. Its value is the guidance it provides to Claude when the `/web-scraper` skill is invoked.

Trigger phrases: "Scrape [site]", "Extract data from [URL]", "Getting blocked / 403 errors", "Make this an Apify Actor", "Productionize this scraper".

## Directory map

| Path | Role |
|------|------|
| `SKILL.md` | **Main entry point** — activation triggers, input parsing, full phase workflow |
| `workflows/reconnaissance.md` | Phase 0–3 detailed steps (673 lines, read this first for recon logic) |
| `workflows/implementation.md` | Phase 4 iterative implementation patterns |
| `workflows/productionization.md` | Phase 5 Apify Actor creation |
| `strategies/` | 12 deep-dive tactical guides (traffic-interception, sitemaps, API discovery, DOM scraping, anti-blocking, sessions, proxies, etc.) |
| `strategies/README.md` | Strategy selection flowchart — start here to pick an approach |
| `reference/proxy-tool-reference.md` | 80+ Proxy-MCP tool reference |
| `reference/report-schema.md` | Intelligence report format (7 sections) |
| `reference/anti-patterns.md` | Common mistakes to avoid |
| `apify/` | Apify platform module: 9 guides, 3 example actors, 1 TypeScript template |
| `apify/templates/typescript-actor/` | Canonical TypeScript Actor boilerplate |
| `apify/cli-workflow.md` | **Always use `apify create` CLI** — critical workflow doc |
| `examples/` | 5 runnable JavaScript reference files |

## Core workflow (6-phase quality-gated)

```
Phase 0: QUICK ASSESSMENT — curl only, no browser
  → raw HTML + headers, framework detection, sitemap check
  GATE A: all data in raw HTML + no protection? → skip to Phase 3

Phase 1: BROWSER RECON — proxy + stealth Chrome + DevTools
  → capture all traffic, rendered DOM, discovered APIs
  GATE B: all data covered? → skip to Phase 3

Phase 2: DEEP SCAN — interactive elements, pagination, API sniffing
  (only for data not yet covered)

Phase 3: VALIDATE FINDINGS — test every selector/path/API
  (mandatory — nothing ships unvalidated)

Phase 4: PROTECTION TESTING — conditional, only if signals detected
  → fingerprinting, proxies, session rotation

Phase 5: INTELLIGENCE REPORT + ITERATIVE IMPLEMENTATION
  → self-critiquing report, start simple, scale once validated
```

## Strategy selection hierarchy (fastest → slowest)

1. Traffic Interception + API discovery
2. Sitemap + API (10–100x faster than HTML scraping)
3. Sitemap + Cheerio (5x faster than browser)
4. DOM scraping with Playwright (stealth)
5. Anti-blocking escalation (proxies, fingerprinting, sessions)

Always prefer discovering hidden APIs over parsing HTML.

## Key files to read for context

- `SKILL.md` — overall workflow and quality gates
- `workflows/reconnaissance.md` — phase-by-phase recon detail
- `strategies/traffic-interception.md` — MITM proxy pattern (PRIMARY)
- `strategies/api-discovery.md` — finding hidden APIs
- `strategies/anti-blocking.md` — multi-layer anti-detection
- `reference/proxy-tool-reference.md` — Proxy-MCP tool list

## Development conventions

- **No project-level `package.json`** — this is not a Node.js package
- **No tests, no CI** — validation is manual/documentation-based
- **Apify templates** live in `apify/templates/typescript-actor/`; new actors use `apify create` CLI
- **TypeScript-first** for all Apify Actors (strict mode, ES2022, NodeNext modules)
- **Progressive disclosure**: SKILL.md loads first (~356 lines); subdirectories load on-demand to save tokens
- When adding new strategies or guides, follow the existing markdown structure and cross-reference from `strategies/README.md`
