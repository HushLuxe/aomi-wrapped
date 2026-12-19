# Aomi Wrapped — Agent Guide

## What this is

An on-chain year-in-review agent. Given an Ethereum wallet address, it
tells the story of that wallet's 2026: activity, top assets, biggest move,
on-chain bestie (most-interacted address), fees paid, and a personality
type — then optionally suggests simulation-only next actions.

## Tools

| Tool | Surface | Purpose |
| --- | --- | --- |
| `wallet_wrapped` | Aomi package (Rust, SDK 8) + MCP server | Full story report for an address |
| `wallet_personality` | Aomi package + MCP server | Personality + headline stats |

Both are read-only. Data source: Routescan public API for Ethereum
mainnet (no key), Blockscout fallback; ETH/USD via DefiLlama. Transactions paginated to a 500 cap, scoped to 2026
with an honestly-labelled recent-activity fallback.

## Surfaces

- **Web frontend** (Vite + React + TypeScript): paste address or try the
  sample wallet; story cards; share summary + downloadable card image;
  dust-cleanup simulation; yield-idea prompt.
- **Aomi package** (`packages/aomi-wrapped`): publish with
  `aomi build publish --promote` (workflow ready; builder key pending).
- **MCP server** (`mcp-server/index.cjs`): stdio JSON-RPC, no dependencies.

## Safety rules

- Non-custodial: never ask for keys, seed phrases, or signatures for analysis.
- Follow-up actions are simulations first; the user's wallet signs anything real.
- Honest scope: state the 500-transaction sample cap for very active
  wallets and the recent-activity fallback when 2026 activity is thin.
- Not financial advice. Personality labels are entertainment.
