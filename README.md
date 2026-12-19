# Aomi Wrapped 🎁

**Your 2026 on-chain year, wrapped.** Paste any Ethereum wallet address —
no connect, nothing to sign — and get a shareable story of its year:
top assets, biggest move, on-chain bestie, fees paid, activity pattern,
and an on-chain personality reveal.

Built for the **Aomi Build Christmas Challenge** (project two).

## How it works

- **Frontend** (Vite + React + TypeScript): landing with address input and
  "Try sample wallet", Aomi status narration while analysing
  ("Aomi is scanning transactions… finding your on-chain bestie…"),
  story cards, personality reveal, copyable summary + downloadable
  share-card image, and simulation-only follow-ups (dust cleanup maths,
  yield ideas).
- **Data**: Ethereum mainnet via the Routescan public API
  (`api.routescan.io`, no key), with Blockscout (`eth.blockscout.com/api/v2`)
  as fallback — Blockscout began returning HTTP 500 on all endpoints, so
  Routescan is primary. Transactions are paginated up to 500 and scoped to
  2026; wallets with little 2026 activity fall back to recent activity and
  are labelled honestly. Top assets come from Routescan ERC-20 holdings
  (amounts only, no USD prices — ranked by amount); ETH/USD comes from
  DefiLlama and degrades gracefully to no USD figures.
- **Aomi package** (`packages/aomi-wrapped`, Rust, SDK 8): tools
  `wallet_wrapped` and `wallet_personality` implementing the same analysis
  for the Aomi agent runtime. Publishing via `aomi build publish --promote`
  is wired in `.github/workflows/publish-aomi.yml` and is pending the
  builder key (`AOMI_BUILDER_KEY` repository secret).
- **MCP server** (`mcp-server/index.cjs`, no dependencies): same two tools
  over stdio JSON-RPC.

## Honest architecture note

The live frontend currently reads Routescan (Blockscout fallback) directly and does the analysis
in the browser; the Aomi package provides the same tools for the agent
runtime. Wiring the frontend to the published Aomi agent is the next step
once publishing is unblocked. Analysis is read-only and non-custodial
throughout: follow-up actions are simulations, and any real transaction
would be signed by the user's own wallet.

## Run locally

```bash
npm install
npm run dev     # develop
npm run build   # production build
node mcp-server/index.cjs   # MCP server on stdio
```

## Personality types

👻 Ghost Wallet · ⛽ Gas Guzzler · 🦉 Night Owl · 🦋 Social Butterfly ·
🧭 Degen Explorer · 🔥 Streak Machine · 🧲 Magnet Wallet ·
💎 Diamond Hands · 🛠️ Steady Builder
