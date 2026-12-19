# Aomi Wrapped

Use this package when the user gives an Ethereum wallet address and wants a
Wrapped-style year in review, an activity summary, or an on-chain personality.

## Steps

1. Call `wallet_wrapped` with the address. Present the story in order:
   year in numbers, top assets, biggest move, on-chain bestie, fees paid,
   then reveal the personality last.
2. For a quick answer, call `wallet_personality` instead.
3. Offer follow-ups as simulations only (dust cleanup, yield comparison).
   Any real action is signed by the user's own wallet. Never ask for keys.

## Rules

- Analysis is read-only and non-custodial. No connect or signature is needed.
- Be honest about scope: if the wallet had little activity in the wrap year,
  the tool falls back to recent transactions and says so in `scope`.
- Stats cover the latest 500 transactions sampled from the indexer; say so
  for very active wallets.
- Not financial advice.
