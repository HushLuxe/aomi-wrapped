// Aomi Wrapped — Ethereum wallet year-in-review analysis.
// Data: Routescan public API (no key), Blockscout fallback. Read-only; nothing is signed or sent.
const ROUTESCAN = 'https://api.routescan.io/v2/network/mainnet/evm/1'
const BLOCKSCOUT = 'https://eth.blockscout.com/api/v2'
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
  feeWei: string
  rate: number | null
  fromHash: string
  fromName: string | null
  toHash: string
  toName: string | null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJsonUrl(url: string, tries = 3): Promise<any> {
  let lastErr: Error = new Error('Request failed')
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
      if (res.ok) {
        const data = await res.json()
        if (data && typeof data === 'object') return data
        lastErr = new Error('Indexer returned an empty response')
      } else {
        lastErr = new Error(`Indexer error (${res.status}). Try again in a moment.`)
      }
    } catch (e) {
      lastErr = e instanceof Error ? e : new Error('Network error')
    }
    if (i < tries - 1) await sleep(800 * (i + 1))
  }
  throw lastErr
}

async function ethPriceUsd(): Promise<number | null> {
  try {
    const d = await getJsonUrl('https://coins.llama.fi/prices/current/coingecko:ethereum', 2)
    const price = Number(d?.coins?.['coingecko:ethereum']?.price)
    return price > 0 ? price : null
  } catch { return null }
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

function normRoutescan(t: any): Tx {
  const fee = t.burnedFees ?? (t.gasUsed && t.gasPrice ? String(BigInt(t.gasUsed) * BigInt(t.gasPrice)) : '0')
  return { hash: t.id || '', value: t.value || '0', timestamp: t.timestamp || '', feeWei: fee,
    rate: null, fromHash: (t.from || '').toLowerCase(), fromName: null,
    toHash: (t.to || '').toLowerCase(), toName: null }
}
function normBlockscout(t: any): Tx {
  const rate = t.exchange_rate ? Number(t.exchange_rate) : NaN
  return { hash: t.hash || '', value: t.value || '0', timestamp: t.timestamp || '',
    feeWei: t.fee?.value || '0', rate: rate > 0 ? rate : null,
    fromHash: (t.from?.hash || '').toLowerCase(), fromName: t.from?.ens_domain_name || t.from?.name || null,
    toHash: (t.to?.hash || '').toLowerCase(), toName: t.to?.ens_domain_name || t.to?.name || null }
}
const beforeWrapYearWithData = (items: Tx[], all: Tx[]) => {
  const oldest = items[items.length - 1]?.timestamp
  return !!oldest && new Date(oldest).getUTCFullYear() < WRAP_YEAR &&
    all.some((t) => new Date(t.timestamp).getUTCFullYear() === WRAP_YEAR)
}

async function fetchTxsRoutescan(address: string, onProgress?: (n: number) => void): Promise<Tx[]> {
  const txs: Tx[] = []
  let url: string | null = `${ROUTESCAN}/address/${address}/transactions?limit=100`
  while (url && txs.length < TX_CAP) {
    let data: any
    try { data = await getJsonUrl(url) } catch (e) { if (txs.length) break; throw e }
    const items: Tx[] = (Array.isArray(data.items) ? data.items : []).map(normRoutescan)
    txs.push(...items)
    onProgress?.(txs.length)
    if (!items.length || beforeWrapYearWithData(items, txs)) break
    const next = data.link?.next
    url = next ? (next.startsWith('http') ? next : `https://api.routescan.io${next}`) : null
  }
  return txs.slice(0, TX_CAP)
}

async function fetchTxsBlockscout(address: string, onProgress?: (n: number) => void): Promise<Tx[]> {
  const txs: Tx[] = []
  let params: Record<string, unknown> | null = null
  while (txs.length < TX_CAP) {
    const qs = params ? '?' + Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&') : ''
    let data: any
    try { data = await getJsonUrl(`${BLOCKSCOUT}/addresses/${address}/transactions${qs}`, 2) }
    catch (e) { if (txs.length) break; throw e }
    const items: Tx[] = (Array.isArray(data.items) ? data.items : []).map(normBlockscout)
    txs.push(...items)
    onProgress?.(txs.length)
    params = data.next_page_params ?? null
    if (!params || !items.length || beforeWrapYearWithData(items, txs)) break
  }
  return txs.slice(0, TX_CAP)
}

async function fetchTxs(address: string, onProgress?: (n: number) => void): Promise<Tx[]> {
  try {
    return await fetchTxsRoutescan(address, onProgress)
  } catch {
    return fetchTxsBlockscout(address, onProgress)
  }
}

async function fetchTopAssets(address: string): Promise<{ topAssets: TopAsset[]; dustCount: number; dustValueUsd: number }> {
  // Routescan ERC-20 holdings: amounts only, no USD prices — rank by amount, label honestly.
  try {
    const data = await getJsonUrl(`${ROUTESCAN}/address/${address}/erc20-holdings`, 2)
    const parsed: TopAsset[] = (data.items ?? [])
      .map((b: any) => {
        const decimals = Number(b.tokenDecimals ?? 18)
        const amount = Number(b.tokenQuantity ?? 0) / 10 ** (isNaN(decimals) ? 18 : decimals)
        return { symbol: b.tokenSymbol || '?', name: b.tokenName || b.tokenSymbol || 'Unknown token',
          amount, valueUsd: null, source: 'balance' as const }
      })
      .filter((a: TopAsset) => a.amount > 0)
      .sort((a: TopAsset, b: TopAsset) => b.amount - a.amount)
    if (parsed.length) return { topAssets: parsed.slice(0, 5), dustCount: 0, dustValueUsd: 0 }
  } catch { /* fall through to Blockscout */ }
  try {
    const balances = await getJsonUrl(`${BLOCKSCOUT}/addresses/${address}/token-balances`, 2)
    if (Array.isArray(balances)) {
      const parsed: TopAsset[] = balances
        .filter((b: any) => b?.token?.type === 'ERC-20' || !b?.token?.type)
        .map((b: any) => {
          const decimals = Number(b.token?.decimals ?? 18)
          const amount = Number(b.value ?? 0) / 10 ** (isNaN(decimals) ? 18 : decimals)
          const rate = b.token?.exchange_rate ? Number(b.token.exchange_rate) : NaN
          return { symbol: b.token?.symbol || '?', name: b.token?.name || b.token?.symbol || 'Unknown token',
            amount, valueUsd: rate > 0 ? amount * rate : null, source: 'balance' as const }
        })
        .filter((a: TopAsset) => a.amount > 0)
      let dustCount = 0, dustValueUsd = 0
      for (const a of parsed) if (a.valueUsd !== null && a.valueUsd > 0 && a.valueUsd < 5) { dustCount++; dustValueUsd += a.valueUsd }
      const topAssets = parsed.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || b.amount - a.amount).slice(0, 5)
      return { topAssets, dustCount, dustValueUsd }
    }
  } catch { /* no assets */ }
  return { topAssets: [], dustCount: 0, dustValueUsd: 0 }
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

  onStage?.('Aomi is scanning transactions…')
  const allTxs = await fetchTxs(address, (n) => onStage?.(`Aomi is scanning transactions… (${n} found)`))
  const price = await ethPriceUsd()

  onStage?.('Aomi is identifying top assets…')
  const { topAssets, dustCount, dustValueUsd } = await fetchTopAssets(address)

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
  let ethPrice: number | null = price

  for (const tx of txs) {
    const isSent = tx.fromHash === me
    const otherHash = isSent ? tx.toHash : tx.fromHash
    const otherName = isSent ? tx.toName : tx.fromName
    if (isSent) { sent++; feesEth += weiToEth(tx.feeWei) } else received++
    if (otherHash && otherHash !== me) {
      const cur = counterparty.get(otherHash) || { count: 0, name: otherName }
      cur.count++
      if (!cur.name) cur.name = otherName
      counterparty.set(otherHash, cur)
    }
    const d = new Date(tx.timestamp)
    if (!isNaN(d.getTime())) {
      days.add(d.toISOString().slice(0, 10))
      if (useYear) monthCounts[d.getUTCMonth()]++
      const h = d.getUTCHours()
      if (h >= 22 || h < 5) night++
    }
    const rate = tx.rate ?? ethPrice ?? NaN
    if (!ethPrice && tx.rate) ethPrice = tx.rate
    const eth = weiToEth(tx.value)
    if (eth > 0 && (!biggest || eth > biggest.eth)) {
      biggest = {
        eth,
        usd: rate > 0 ? eth * rate : null,
        direction: isSent ? 'sent' : 'received',
        counterparty: otherName || (otherHash ? shortAddr(otherHash) : 'contract creation'),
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

  onStage?.('Aomi is revealing your on-chain personality…')
  const base: Omit<WrappedReport, 'personality'> = {
    address,
    ensName: null,
    year: WRAP_YEAR,
    scopeLabel,
    sampledTxs: allTxs.length,
    totalTxsAllTime: null, // Routescan has no lifetime counter endpoint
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
