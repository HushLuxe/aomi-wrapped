import { useRef, useState } from 'react'
import StoryCard from './components/StoryCard'
import {
  analyseWallet, isValidAddress, SAMPLE_WALLET, shareText, shortAddr,
  type WrappedReport,
} from './lib/wrapped'

const fmt = (n: number, d = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const fmtInt = (n: number) => n.toLocaleString('en-US')

export default function App() {
  const [address, setAddress] = useState('')
  const [stage, setStage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [report, setReport] = useState<WrappedReport | null>(null)
  const [copied, setCopied] = useState(false)
  const [dustSim, setDustSim] = useState<string | null>(null)
  const shareRef = useRef<HTMLDivElement>(null)

  async function run(addr: string) {
    setError(null); setReport(null); setCopied(false); setDustSim(null)
    if (!isValidAddress(addr)) {
      setError('Paste a valid Ethereum address: 0x followed by 40 hex characters. No wallet connect, nothing to sign.')
      return
    }
    setStage('Aomi is scanning transactions…')
    try {
      const r = await analyseWallet(addr, setStage)
      setReport(r)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong reading that wallet. Try again.')
    } finally {
      setStage(null)
    }
  }

  async function copySummary() {
    if (!report) return
    try {
      await navigator.clipboard.writeText(shareText(report))
      setCopied(true)
    } catch {
      setError('Copy was blocked by the browser — select the summary text manually.')
    }
  }

  function downloadCard() {
    if (!report) return
    const r = report
    const c = document.createElement('canvas')
    c.width = 1080; c.height = 1350
    const x = c.getContext('2d')!
    const g = x.createLinearGradient(0, 0, 1080, 1350)
    g.addColorStop(0, '#0b1026'); g.addColorStop(1, '#1d1145')
    x.fillStyle = g; x.fillRect(0, 0, 1080, 1350)
    x.fillStyle = r.personality.color; x.fillRect(0, 0, 1080, 18)
    x.textAlign = 'center'; x.fillStyle = '#f8fafc'
    x.font = '600 44px system-ui, sans-serif'
    x.fillText(`🎁 AOMI WRAPPED ${r.year}`, 540, 150)
    x.font = '200px system-ui, sans-serif'
    x.fillText(r.personality.emoji, 540, 430)
    x.font = '800 92px system-ui, sans-serif'; x.fillStyle = r.personality.color
    x.fillText(r.personality.name, 540, 580)
    x.fillStyle = '#e2e8f0'; x.font = '46px system-ui, sans-serif'
    const lines = [
      `${fmtInt(r.txCount)} transactions · ${r.activeDays} active days`,
      `${r.feesEth.toFixed(4)} ETH paid in fees`,
      r.biggestMove ? `Biggest move: ${r.biggestMove.eth.toFixed(4)} ETH ${r.biggestMove.direction}` : '',
      r.bestie ? `On-chain bestie: ${r.bestie.name || shortAddr(r.bestie.address)}` : '',
      r.topAssets.length ? `Top asset: ${r.topAssets[0].symbol}` : '',
    ].filter(Boolean)
    lines.forEach((l, i) => x.fillText(l, 540, 720 + i * 86))
    x.fillStyle = '#94a3b8'; x.font = '40px system-ui, sans-serif'
    x.fillText(shortAddr(r.address), 540, 1210)
    x.fillText('Powered by Aomi 🎄', 540, 1280)
    const a = document.createElement('a')
    a.download = 'aomi-wrapped.png'
    a.href = c.toDataURL('image/png')
    a.click()
  }

  function simulateDust() {
    if (!report) return
    const gasPerSwap = 0.0006 // rough ETH estimate, labelled as simulation
    if (report.dustCount === 0) {
      setDustSim('Aomi simulated a dust cleanup: no sub-$5 token balances found, so there is nothing worth sweeping. Clean wallet. ✨')
      return
    }
    const costEth = gasPerSwap * report.dustCount
    const costUsd = report.ethPriceUsd ? costEth * report.ethPriceUsd : null
    setDustSim(
      `Aomi simulated sweeping ${report.dustCount} dust token${report.dustCount > 1 ? 's' : ''} worth about $${fmt(report.dustValueUsd)}. ` +
      `Estimated gas ≈ ${costEth.toFixed(4)} ETH${costUsd ? ` (~$${fmt(costUsd)})` : ''}. ` +
      (costUsd && costUsd > report.dustValueUsd
        ? 'Verdict: gas would cost more than the dust is worth — leave it.'
        : 'Verdict: potentially worth it when gas is cheap.') +
      ' Simulation only — nothing was signed or sent.',
    )
  }

  const maxMonth = report ? Math.max(1, ...report.monthCounts) : 1
  const monthLetters = ['J','F','M','A','M','J','J','A','S','O','N','D']

  return (
    <main className="page">
      <header className="hero">
        <p className="badge">🎄 Powered by Aomi</p>
        <h1>Your {new Date().getFullYear() === 2026 ? 2026 : 2026} on-chain,<br />wrapped. 🎁</h1>
        <p className="sub">
          Paste any Ethereum wallet address and Aomi tells the story of its year —
          top assets, biggest move, on-chain bestie, fees, and the personality behind it all.
          No connect. Nothing to sign. Read-only.
        </p>
        <form
          className="input-row"
          onSubmit={(e) => { e.preventDefault(); run(address) }}
        >
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="0x… paste a wallet address"
            aria-label="Ethereum wallet address"
            autoCapitalize="off" autoCorrect="off" spellCheck={false}
          />
          <button type="submit" disabled={!!stage}>{stage ? 'Wrapping…' : 'Wrap my year'}</button>
        </form>
        <button className="ghost" disabled={!!stage} onClick={() => { setAddress(SAMPLE_WALLET); run(SAMPLE_WALLET) }}>
          Try sample wallet (vitalik.eth)
        </button>
        {stage && <p className="stage" role="status">✨ {stage}</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </header>

      {report && (
        <div className="story">
          <p className="scope">
            {report.scopeLabel} · {report.ensName || shortAddr(report.address)}
            {report.totalTxsAllTime !== null && <> · {fmtInt(report.totalTxsAllTime)} lifetime transactions</>}
            {report.sampledTxs >= 500 && <> · analysed latest 500</>}
          </p>

          <StoryCard eyebrow="The year in numbers" title={`${fmtInt(report.txCount)} transactions`} accent="#facc15">
            <div className="stat-grid">
              <div><strong>{report.activeDays}</strong><span>active days</span></div>
              <div><strong>{report.activeMonths}</strong><span>active months</span></div>
              <div><strong>{report.longestStreakDays}</strong><span>day streak 🔥</span></div>
              <div><strong>{report.sentCount} / {report.receivedCount}</strong><span>sent / received</span></div>
            </div>
            {report.busiestMonth && <p className="note">Busiest month: <b>{report.busiestMonth}</b>{report.firstTxDate && <> · {report.firstTxDate} → {report.lastTxDate}</>}</p>}
            <div className="months" aria-label="Transactions by month">
              {report.monthCounts.map((c, i) => (
                <div key={i} className="month">
                  <div className="bar" style={{ height: `${Math.max(4, (c / maxMonth) * 72)}px` }} title={`${c}`} />
                  <span>{monthLetters[i]}</span>
                </div>
              ))}
            </div>
          </StoryCard>

          <StoryCard eyebrow="Top assets" title={report.topAssets.length ? `You held ${report.topAssets[0].symbol}` : 'No token balances found'} accent="#34d399">
            {report.topAssets.length ? (
              <ul className="assets">
                {report.topAssets.map((a) => (
                  <li key={a.symbol + a.name}>
                    <span className="sym">{a.symbol}</span>
                    <span className="asset-name">{a.name}</span>
                    <span className="asset-val">
                      {a.source === 'balance'
                        ? a.valueUsd !== null ? `$${fmt(a.valueUsd)}` : `${fmt(a.amount, a.amount < 1 ? 4 : 2)}`
                        : `${a.transfers} transfers`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="note">This wallet holds no ERC-20 balances we could read — a true ETH-only minimalist.</p>}
          </StoryCard>

          <StoryCard eyebrow="Biggest move" title={report.biggestMove ? `${report.biggestMove.eth.toFixed(4)} ETH` : 'No ETH moved'} accent="#fb7185">
            {report.biggestMove ? (
              <p className="note big">
                {report.biggestMove.direction === 'sent' ? 'Sent to' : 'Received from'}{' '}
                <b>{report.biggestMove.counterparty}</b> on {report.biggestMove.date}
                {report.biggestMove.usd ? <> — about <b>${fmt(report.biggestMove.usd)}</b> at the time</> : null}.
              </p>
            ) : <p className="note">No native ETH transfers in scope. Token-only energy.</p>}
          </StoryCard>

          <StoryCard eyebrow="On-chain bestie" title={report.bestie ? (report.bestie.name || shortAddr(report.bestie.address)) : 'A lone wolf'} accent="#e879f9">
            {report.bestie
              ? <p className="note big"><b>{report.bestie.interactions}</b> interactions with this address — your most frequent counterparty. Some bonds are forged on-chain. 💜</p>
              : <p className="note">No repeated counterparty found. You keep your circle small.</p>}
          </StoryCard>

          <StoryCard eyebrow="Fees paid" title={`${report.feesEth.toFixed(4)} ETH`} accent="#f97316">
            <p className="note big">
              {report.feesUsd ? <>Roughly <b>${fmt(report.feesUsd)}</b> handed to validators. </> : null}
              {report.feesEth >= 0.5 ? 'That is serious gas. The network thanks you.' : report.feesEth > 0 ? 'Modest, efficient, well-timed.' : 'Zero fees — you only received. Teach us your ways.'}
            </p>
          </StoryCard>

          <section className="story-card personality" style={{ ['--accent' as string]: report.personality.color }}>
            <p className="eyebrow">Your on-chain personality is…</p>
            <div className="pers-emoji">{report.personality.emoji}</div>
            <h2 style={{ color: report.personality.color }}>{report.personality.name}</h2>
            <p className="note big">{report.personality.flavor}</p>
          </section>

          <section className="story-card share" ref={shareRef}>
            <p className="eyebrow">Share your Wrapped</p>
            <pre>{shareText(report)}</pre>
            <div className="btn-row">
              <button onClick={copySummary}>{copied ? 'Copied ✓' : 'Copy summary'}</button>
              <button className="secondary" onClick={downloadCard}>Download card image</button>
            </div>
          </section>

          <StoryCard eyebrow="What next? Aomi suggests" title="Act on your story" accent="#38bdf8">
            <div className="btn-row">
              <button className="secondary" onClick={simulateDust}>🧹 Simulate dust cleanup</button>
            </div>
            {dustSim && <p className="note">{dustSim}</p>}
            <p className="note">
              💡 Yield idea: {report.topAssets.length
                ? `your top holding is ${report.topAssets[0].symbol}. Ask Aomi to compare lending yields for it before moving anything.`
                : 'ask Aomi to compare stablecoin lending yields for idle ETH.'}
            </p>
            <p className="note dim">All follow-ups are simulations first. Aomi never signs or sends — your wallet, your signature, always.</p>
          </StoryCard>
        </div>
      )}

      <footer>
        <p>Aomi Wrapped · Ethereum mainnet data via Blockscout · read-only &amp; non-custodial</p>
        <p className="dim">Built for the Aomi Build Christmas Challenge 🎄</p>
      </footer>
    </main>
  )
}
