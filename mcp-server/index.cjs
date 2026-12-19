#!/usr/bin/env node
// Aomi Wrapped MCP server (stdio JSON-RPC, no dependencies).
// Tools: wallet_wrapped, wallet_personality. Read-only Ethereum analysis via Blockscout.
const readline = require("readline");
const API = "https://eth.blockscout.com/api/v2";
const WRAP_YEAR = 2026;
const TX_CAP = 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(path, tries = 8) {
  let lastErr = new Error("Request failed");
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(20000) });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data === "object") return data;
        lastErr = new Error("Indexer returned an empty response");
      } else if (res.status === 404) {
        throw new Error("Wallet not found on Ethereum mainnet.");
      } else lastErr = new Error(`Indexer error (${res.status})`);
    } catch (e) {
      if (String(e.message).startsWith("Wallet not found")) throw e;
      lastErr = e;
    }
    await sleep(Math.min(1500 * (i + 1), 8000));
  }
  throw lastErr;
}
const weiToEth = (wei) => { try { return Number(BigInt(wei || "0")) / 1e18; } catch { return 0; } };
const shortAddr = (a) => (a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

async function fetchTxs(address) {
  const txs = [];
  const started = Date.now();
  let params = null;
  while (txs.length < TX_CAP) {
    const qs = params ? "?" + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&") : "";
    let data;
    try { data = await getJson(`/addresses/${address}/transactions${qs}`); }
    catch (e) { if (txs.length) break; throw e; }
    const items = Array.isArray(data.items) ? data.items : [];
    txs.push(...items);
    params = data.next_page_params ?? null;
    if (!params || !items.length) break;
    if (Date.now() - started > 40000 && txs.length >= 100) break; // time budget
    const oldest = items[items.length - 1]?.timestamp;
    if (oldest && new Date(oldest).getUTCFullYear() < WRAP_YEAR &&
        txs.some((t) => new Date(t.timestamp).getUTCFullYear() === WRAP_YEAR)) break;
  }
  return txs.slice(0, TX_CAP);
}

function personalityFor(r, nightShare, uniqueCounterparties) {
  if (r.tx_count === 0) return { name: "Ghost Wallet", emoji: "👻", flavor: "Silent all year. Cold storage or forgotten — respect." };
  if (r.fees_eth >= 0.5) return { name: "Gas Guzzler", emoji: "⛽", flavor: `Paid ${r.fees_eth.toFixed(3)} ETH in fees. Validators send their regards.` };
  if (nightShare >= 0.45 && r.tx_count >= 10) return { name: "Night Owl", emoji: "🦉", flavor: "Most moves happened while the world slept." };
  if (uniqueCounterparties >= 40) return { name: "Social Butterfly", emoji: "🦋", flavor: `Touched ${uniqueCounterparties} different addresses.` };
  if (r.tx_count >= 150) return { name: "Degen Explorer", emoji: "🧭", flavor: `${r.tx_count} transactions in scope. Early to everything.` };
  if (r.longest_streak_days >= 7) return { name: "Streak Machine", emoji: "🔥", flavor: `${r.longest_streak_days} days in a row on-chain.` };
  if (r.sent > 0 && r.received >= r.sent * 3) return { name: "Magnet Wallet", emoji: "🧲", flavor: "Funds flow in far more than out." };
  if (r.tx_count <= 5) return { name: "Diamond Hands", emoji: "💎", flavor: "Barely touched the wallet. HODL as personality." };
  return { name: "Steady Builder", emoji: "🛠️", flavor: "Regular, measured activity. Just showing up and building." };
}

async function walletWrapped({ address }) {
  const addr = String(address || "").trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) throw new Error("address must be 0x + 40 hex characters");
  const me = addr.toLowerCase();
  // Sequential on purpose: the public indexer rate-limits parallel bursts.
  const allTxs = await fetchTxs(addr);
  const counters = await getJson(`/addresses/${addr}/counters`, 3).catch(() => ({}));
  const info = await getJson(`/addresses/${addr}`, 3).catch(() => ({}));
  const balances = await getJson(`/addresses/${addr}/token-balances`, 3).catch(() => []);
  const inYear = allTxs.filter((t) => new Date(t.timestamp).getUTCFullYear() === WRAP_YEAR);
  const useYear = inYear.length >= 3;
  const txs = useYear ? inYear : allTxs;

  let sent = 0, received = 0, feesEth = 0, night = 0, biggest = null, ethPrice = null;
  const counterparty = new Map(), days = new Set(), monthCounts = new Array(12).fill(0);
  for (const tx of txs) {
    const isSent = (tx.from?.hash || "").toLowerCase() === me;
    const other = isSent ? tx.to : tx.from;
    const otherHash = (other?.hash || "").toLowerCase();
    if (isSent) { sent++; feesEth += weiToEth(tx.fee?.value); } else received++;
    if (otherHash && otherHash !== me) {
      const cur = counterparty.get(otherHash) || { count: 0, name: other?.ens_domain_name || other?.name || null };
      cur.count++; counterparty.set(otherHash, cur);
    }
    const d = new Date(tx.timestamp);
    if (!isNaN(d)) {
      days.add(d.toISOString().slice(0, 10));
      monthCounts[d.getUTCMonth()]++;
      const h = d.getUTCHours(); if (h >= 22 || h < 5) night++;
    }
    const rate = tx.exchange_rate ? Number(tx.exchange_rate) : NaN;
    if (!ethPrice && rate > 0) ethPrice = rate;
    const eth = weiToEth(tx.value);
    if (eth > 0 && (!biggest || eth > biggest.eth)) {
      biggest = { eth, usd: rate > 0 ? eth * rate : null, direction: isSent ? "sent" : "received",
        counterparty: other?.ens_domain_name || other?.name || (otherHash ? shortAddr(otherHash) : "contract creation"),
        date: (tx.timestamp || "").slice(0, 10), hash: tx.hash };
    }
  }
  const sortedDays = [...days].sort();
  let streak = sortedDays.length ? 1 : 0, run = streak;
  for (let i = 1; i < sortedDays.length; i++) {
    run = (Date.parse(sortedDays[i]) - Date.parse(sortedDays[i - 1])) / 86400000 === 1 ? run + 1 : 1;
    streak = Math.max(streak, run);
  }
  const bestie = [...counterparty.entries()].sort((a, b) => b[1].count - a[1].count)[0];

  let topAssets = [], dustCount = 0, dustUsd = 0;
  if (Array.isArray(balances)) {
    const parsed = balances
      .filter((b) => b?.token?.type === "ERC-20" || !b?.token?.type)
      .map((b) => {
        const decimals = Number(b.token?.decimals ?? 18);
        const amount = Number(b.value ?? 0) / 10 ** (isNaN(decimals) ? 18 : decimals);
        const rate = b.token?.exchange_rate ? Number(b.token.exchange_rate) : NaN;
        return { symbol: b.token?.symbol || "?", name: b.token?.name || "Unknown token",
          amount, value_usd: rate > 0 ? amount * rate : null, source: "balance" };
      }).filter((a) => a.amount > 0);
    for (const a of parsed) if (a.value_usd > 0 && a.value_usd < 5) { dustCount++; dustUsd += a.value_usd; }
    topAssets = parsed.sort((a, b) => (b.value_usd ?? -1) - (a.value_usd ?? -1)).slice(0, 5);
  }

  const report = {
    address: addr, ens_name: info?.ens_domain_name || info?.name || null, year: WRAP_YEAR,
    scope: useYear ? `${WRAP_YEAR} activity` : `most recent ${txs.length} transactions (little ${WRAP_YEAR} activity)`,
    sampled_txs: allTxs.length,
    total_txs_all_time: counters?.transactions_count ? Number(counters.transactions_count) : null,
    tx_count: txs.length, sent, received,
    active_days: days.size, active_months: monthCounts.filter((c) => c > 0).length,
    month_counts: monthCounts, longest_streak_days: streak,
    fees_eth: feesEth, fees_usd: ethPrice ? feesEth * ethPrice : null,
    biggest_move: biggest,
    bestie: bestie ? { address: bestie[0], name: bestie[1].name, interactions: bestie[1].count } : null,
    top_assets: topAssets, dust_count: dustCount, dust_value_usd: dustUsd,
  };
  report.personality = personalityFor(report, txs.length ? night / txs.length : 0, counterparty.size);
  return report;
}

async function walletPersonality({ address }) {
  const r = await walletWrapped({ address });
  return { address: r.address, ens_name: r.ens_name, scope: r.scope,
    personality: r.personality, tx_count: r.tx_count, fees_eth: r.fees_eth,
    bestie: r.bestie, top_asset: r.top_assets[0]?.symbol ?? null };
}

const TOOLS = [
  { name: "wallet_wrapped",
    description: "Full on-chain year-in-review for an Ethereum wallet: activity, top assets, biggest move, on-chain bestie, fees, personality. Read-only.",
    inputSchema: { type: "object", properties: { address: { type: "string" } }, required: ["address"] } },
  { name: "wallet_personality",
    description: "Just the on-chain personality type and headline stats for an Ethereum wallet. Read-only.",
    inputSchema: { type: "object", properties: { address: { type: "string" } }, required: ["address"] } },
];

const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  try {
    if (method === "initialize") {
      send({ jsonrpc: "2.0", id, result: { protocolVersion: params?.protocolVersion || "2024-11-05",
        capabilities: { tools: {} }, serverInfo: { name: "aomi-wrapped", version: "1.0.0" } } });
    } else if (method === "tools/list") {
      send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      const { name, arguments: args } = params;
      const result = name === "wallet_wrapped" ? await walletWrapped(args || {})
        : name === "wallet_personality" ? await walletPersonality(args || {})
        : (() => { throw new Error(`Unknown tool: ${name}`); })();
      send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
    } else if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
    } else if (id !== undefined) {
      send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `Error: ${err.message}` }], isError: true } });
  }
});
