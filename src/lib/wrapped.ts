// Aomi Wrapped — Ethereum wallet year-in-review analysis.
// Data: Blockscout public API (no key). Read-only; nothing is signed or sent.
const API = 'https://eth.blockscout.com/api/v2'
export const SAMPLE_WALLET = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
export const WRAP_YEAR = 2026
const TX_CAP = 500

export interface TopAsset {
  symbol: string
  name: string
  amount: number
  valueUsd: number | null
  source: 'balance' | 'activity'
  transfers?: number
}
export interface Personality {
  name: string
  emoji: string
  color: string
  flavor: string
}
export interface WrappedReport {
  address: string
  ensName: string | null
  year: number
  scopeLabel: string
  sampledTxs: number
  totalTxsAllTime: number | null
  txCount: number
  sentCount: number
  receivedCount: number
  activeDays: number
  activeMonths: number
  monthCounts: number[] // 12, Jan..Dec of scope year (or recent window months)
  longestStreakDays: number
  busiestMonth: string | null
  feesEth: number
  feesUsd: number | null
  ethPriceUsd: number | null
  biggestMove: { eth: number; usd: number | null; direction: 'sent' | 'received'; counterparty: string; date: string; hash: string } | null
  bestie: { address: string; name: string | null; interactions: number } | null
  topAssets: TopAsset[]
  dustCount: number
  dustValueUsd: number
  personality: Personality
  firstTxDate: string | null
  lastTxDate: string | null
}

interface Tx {
  hash: string
  value: string
  timestamp: string
  fee?: { value?: string } | null
  exchange_rate?: string | null
  from?: { hash?: string; name?: string | null; ens_domain_name?: string | null } | null
  to?: { hash?: string; name?: string | null; ens_domain_name?: string | null } | null
  status?: string
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJson(path: string, tries = 8): Promise<any> {
  let lastErr: Error = new Error('Request failed')
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${API}${path}`, { signal: AbortSignal.timeout(20000) })
      if (res.ok) {
        const data = await res.json()
        if (data && typeof data === 'object') return data
        lastErr = new Error('Indexer returned an empty response')
      } else if (res.status === 404) {
        throw new Error('Wallet not found on Ethereum mainnet. Check the address and try again.')
      } else {
        lastErr = new Error(`Indexer error (${res.status}). Try again in a moment.`)
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Wallet not found')) throw e
      lastErr = e instanceof Error ? e : new Error('Network error')
    }
    await sleep(Math.min(1500 * (i + 1), 8000))
  }
  throw lastErr
}

export function isValidAddress(a: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(a.trim())
}
export function shortAddr(a: string): string {
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a
}
const weiToEth = (wei: string | undefined | null): number => {
  if (!wei) return 0
  try { return Number(BigInt(wei)) / 1e18 } catch { return Number(wei) / 1e18 || 0 }
}

async function fetchTxs(address: string, onProgress?: (n: number) => void): Promise<Tx[]> {
  const txs: Tx[] = []
  const started = Date.now()
  let params: Record<string, unknown> | null = null
  while (txs.length < TX_CAP) {
    const qs = params
      ? '?' + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
      : ''
    let data: any
    try {
      data = await getJson(`/addresses/${address}/transactions${qs}`)
    } catch (e) {
      if (txs.length) break // keep what we have; indexer is flaky mid-pagination
      throw e
    }
    const items: Tx[] = Array.isArray(data.items) ? data.items : []
    txs.push(...items)
    onProgress?.(txs.length)
    params = data.next_page_params ?? null
    if (!params || items.length === 0) break
    // Time budget: a story in ~40s beats a perfect sample in 4 minutes.
    if (Date.now() - started > 40000 && txs.length >= 100) break
    // Stop paging once we are clearly before the wrap year and already have data.
    const oldest = items[items.length - 1]?.timestamp
    if (oldest && new Date(oldest).getUTCFullYear() < WRAP_YEAR && txs.some((t) => new Date(t.timestamp).getUTCFullYear() === WRAP_YEAR)) break
  }
  return txs.slice(0, TX_CAP)
}

function personalityFor(r: Omit<WrappedReport, 'personality'>, nightShare: number, uniqueCounterparties: number): Personality {
  if (r.txCount === 0) return { name: 'Ghost Wallet', emoji: '👻', color: '#94a3b8', flavor: 'Silent all year. Either diamond-cold storage or you forgot this wallet exists. Respect.' }
  if (r.feesEth >= 0.5) return { name: 'Gas Guzzler', emoji: '⛽', color: '#f97316', flavor: `You paid ${r.feesEth.toFixed(3)} ETH in fees. The validators send their regards — and a Christmas card.` }
  if (nightShare >= 0.45 && r.txCount >= 10) return { name: 'Night Owl', emoji: '🦉', color: '#818cf8', flavor: 'Most of your moves happened while the world slept. Charts by moonlight, decisions by instinct.' }
  if (uniqueCounterparties >= 40) return { name: 'Social Butterfly', emoji: '🦋', color: '#e879f9', flavor: `You touched ${uniqueCounterparties} different addresses. Every protocol knows your name.` }
  if (r.txCount >= 150) return { name: 'Degen Explorer', emoji: '🧭', color: '#facc15', flavor: `${r.txCount} transactions in scope. If it launched, you probably aped it — early, too.` }
  if (r.longestStreakDays >= 7) return { name: 'Streak Machine', emoji: '🔥', color: '#fb7185', flavor: `${r.longestStreakDays} days in a row on-chain. Consistency is your alpha.` }
  if (r.sentCount > 0 && r.receivedCount >= r.sentCount * 3) return { name: 'Magnet Wallet', emoji: '🧲', color: '#34d399', flavor: 'Funds flow towards you far more than away. Whatever you are doing, keep doing it.' }
  if (r.txCount <= 5) return { name: 'Diamond Hands', emoji: '💎', color: '#38bdf8', flavor: 'Barely touched the wallet all year. HODL is not a strategy, it is a personality — yours.' }
  return { name: 'Steady Builder', emoji: '🛠️', color: '#a3e635', flavor: 'Regular, measured on-chain activity. No panic, no FOMO — just showing up and building.' }
}

export async function analyseWallet(
  rawAddress: string,
  onStage?: (stage: string) => void,
): Promise<WrappedReport> {
  const address = rawAddress.trim()
  if (!isValidAddress(address)) throw new Error('That is not a valid Ethereum address. Paste a 0x address with 40 hex characters.')
  const me = address.toLowerCase()

  // Sequential on purpose: the public indexer rate-limits parallel bursts.
  onStage?.('Aomi is scanning transactions…')
  const allTxs = await fetchTxs(address, (n) => onStage?.(`Aomi is scanning transactions… (${n} found)`))
  const counters = await getJson(`/addresses/${address}/counters`, 3).catch(() => ({}))
  const info = await getJson(`/addresses/${address}`, 3).catch(() => ({}))

  onStage?.('Aomi is identifying top assets…')
  const balances = await getJson(`/addresses/${address}/token-balances`, 3).catch(() => [])

  // Scope: wrap year if enough activity, else most recent activity, labelled honestly.
  const inYear = allTxs.filter((t) => new Date(t.timestamp).getUTCFullYear() === WRAP_YEAR)
  const useYear = inYear.length >= 3
  const txs = useYear ? inYear : allTxs
  const scopeLabel = useYear
    ? `Your ${WRAP_YEAR} on Ethereum`
    : allTxs.length
      ? `Not much ${WRAP_YEAR} activity — showing your most recent ${txs.length} transactions instead`
      : `No transactions found for this wallet`

  onStage?.('Aomi is finding your on-chain bestie…')
  let sent = 0, received = 0, feesEth = 0, night = 0
  let biggest: WrappedReport['biggestMove'] = null
  const counterparty = new Map<string, { count: number; name: string | null }>()
  const days = new Set<string>()
  const monthCounts = new Array(12).fill(0)
  let ethPrice: number | null = null

  for (const tx of txs) {
    const from = (tx.from?.hash || '').toLowerCase()
    const isSent = from === me
    const other = isSent ? tx.to : tx.from
    const otherHash = (other?.hash || '').toLowerCase()
    if (isSent) { sent++; feesEth += weiToEth(tx.fee?.value) } else received++
    if (otherHash && otherHash !== me) {
      const cur = counterparty.get(otherHash) || { count: 0, name: other?.ens_domain_name || other?.name || null }
      cur.count++
      if (!cur.name) cur.name = other?.ens_domain_name || other?.name || null
      counterparty.set(otherHash, cur)
    }
    const d = new Date(tx.timestamp)
    if (!isNaN(d.getTime())) {
      days.add(d.toISOString().slice(0, 10))
      if (useYear) monthCounts[d.getUTCMonth()]++
      const h = d.getUTCHours()
      if (h >= 22 || h < 5) night++
    }
    const rate = tx.exchange_rate ? Number(tx.exchange_rate) : NaN
    if (!ethPrice && rate > 0) ethPrice = rate
    const eth = weiToEth(tx.value)
    if (eth > 0 && (!biggest || eth > biggest.eth)) {
      biggest = {
        eth,
        usd: rate > 0 ? eth * rate : null,
        direction: isSent ? 'sent' : 'received',
        counterparty: other?.ens_domain_name || other?.name || (otherHash ? shortAddr(otherHash) : 'contract creation'),
        date: tx.timestamp?.slice(0, 10) || '',
        hash: tx.hash,
      }
    }
  }
  if (!useYear) {
    // Recent-window months: count by calendar month of each tx.
    for (const tx of txs) { const d = new Date(tx.timestamp); if (!isNaN(d.getTime())) monthCounts[d.getUTCMonth()]++ }
  }

  // Longest daily streak
  const sortedDays = [...days].sort()
  let streak = sortedDays.length ? 1 : 0, run = streak
  for (let i = 1; i < sortedDays.length; i++) {
    const diff = (Date.parse(sortedDays[i]) - Date.parse(sortedDays[i - 1])) / 86400000
    run = diff === 1 ? run + 1 : 1
    streak = Math.max(streak, run)
  }
  const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December']
  const maxMonth = Math.max(...monthCounts)
  const busiestMonth = maxMonth > 0 ? monthNames[monthCounts.indexOf(maxMonth)] : null

  const bestieEntry = [...counterparty.entries()].sort((a, b) => b[1].count - a[1].count)[0]

  // Top assets from balances; fall back to token-transfer frequency.
  let topAssets: TopAsset[] = []
  let dustCount = 0, dustValueUsd = 0
  if (Array.isArray(balances)) {
    const parsed = balances
      .filter((b: any) => b?.token?.type === 'ERC-20' || !b?.token?.type)
      .map((b: any) => {
        const decimals = Number(b.token?.decimals ?? 18)
        const amount = Number(b.value ?? 0) / 10 ** (isNaN(decimals) ? 18 : decimals)
        const rate = b.token?.exchange_rate ? Number(b.token.exchange_rate) : NaN
        return {
          symbol: b.token?.symbol || '?', name: b.token?.name || b.token?.symbol || 'Unknown token',
          amount, valueUsd: rate > 0 ? amount * rate : null, source: 'balance' as const,
        }
      })
      .filter((a: TopAsset) => a.amount > 0)
    for (const a of parsed) {
      if (a.valueUsd !== null && a.valueUsd > 0 && a.valueUsd < 5) { dustCount++; dustValueUsd += a.valueUsd }
    }
    topAssets = parsed
      .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || b.amount - a.amount)
      .slice(0, 5)
  }
  if (!topAssets.length) {
    onStage?.('Aomi is checking token activity…')
    const transfers = await getJson(`/addresses/${address}/token-transfers`, 3).catch(() => ({}))
    const freq = new Map<string, TopAsset>()
    for (const t of (transfers.items ?? [])) {
      const sym = t.token?.symbol || '?'
      const cur = freq.get(sym) || { symbol: sym, name: t.token?.name || sym, amount: 0, valueUsd: null, source: 'activity' as const, transfers: 0 }
      cur.transfers = (cur.transfers || 0) + 1
      freq.set(sym, cur)
    }
    topAssets = [...freq.values()].sort((a, b) => (b.transfers || 0) - (a.transfers || 0)).slice(0, 5)
  }

  onStage?.('Aomi is revealing your on-chain personality…')
  const base: Omit<WrappedReport, 'personality'> = {
    address,
    ensName: info?.ens_domain_name || info?.name || null,
    year: WRAP_YEAR,
    scopeLabel,
    sampledTxs: allTxs.length,
    totalTxsAllTime: counters?.transactions_count ? Number(counters.transactions_count) : null,
    txCount: txs.length,
    sentCount: sent,
    receivedCount: received,
    activeDays: days.size,
    activeMonths: monthCounts.filter((c) => c > 0).length,
    monthCounts,
    longestStreakDays: streak,
    busiestMonth,
    feesEth,
    feesUsd: ethPrice ? feesEth * ethPrice : null,
    ethPriceUsd: ethPrice,
    biggestMove: biggest,
    bestie: bestieEntry ? { address: bestieEntry[0], name: bestieEntry[1].name, interactions: bestieEntry[1].count } : null,
    topAssets,
    dustCount,
    dustValueUsd,
    firstTxDate: txs.length ? txs[txs.length - 1].timestamp?.slice(0, 10) : null,
    lastTxDate: txs.length ? txs[0].timestamp?.slice(0, 10) : null,
  }
  return { ...base, personality: personalityFor(base, txs.length ? night / txs.length : 0, counterparty.size) }
}

export function shareText(r: WrappedReport): string {
  const lines = [
    `🎁 My Aomi Wrapped ${r.year} — ${r.personality.emoji} ${r.personality.name}`,
    `${r.txCount} transactions · ${r.activeDays} active days · ${r.feesEth.toFixed(4)} ETH in fees`,
  ]
  if (r.biggestMove) lines.push(`Biggest move: ${r.biggestMove.eth.toFixed(4)} ETH ${r.biggestMove.direction}`)
  if (r.bestie) lines.push(`On-chain bestie: ${r.bestie.name || shortAddr(r.bestie.address)} (${r.bestie.interactions} interactions)`)
  if (r.topAssets.length) lines.push(`Top asset: ${r.topAssets[0].symbol}`)
  lines.push('Powered by Aomi 🎄')
  return lines.join('\n')
}
