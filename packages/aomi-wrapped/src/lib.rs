//! Aomi Wrapped — On-chain Year in Review Agent (SDK 8).
//!
//! Tools:
//! - `wallet_wrapped`: full story for an Ethereum wallet (activity, top
//!   assets, biggest move, on-chain bestie, fees, personality).
//! - `wallet_personality`: personality + headline stats only.
//!
//! Read-only: data comes from the Routescan public API (Blockscout fallback); nothing is signed.

use aomi_sdk::{http, Ctx, Outcome, Result, Tool};
use std::collections::{HashMap, HashSet};

const ROUTESCAN: &str = "https://api.routescan.io/v2/network/mainnet/evm/1";
const BLOCKSCOUT: &str = "https://eth.blockscout.com/api/v2";
const WRAP_YEAR: &str = "2026";
const TX_CAP: usize = 500;

#[derive(serde::Deserialize, schemars::JsonSchema)]
pub struct WrappedArgs {
    /// Ethereum wallet address, 0x + 40 hex characters.
    pub address: String,
}

pub struct WalletWrapped;

impl Tool for WalletWrapped {
    const NAME: &'static str = "wallet_wrapped";
    const DESCRIPTION: &'static str =
        "Full on-chain year-in-review for an Ethereum wallet: transaction activity, top assets, biggest move, most-interacted address (on-chain bestie), fees paid and personality type. Read-only, no signature needed.";

    type Args = WrappedArgs;

    async fn run(args: WrappedArgs, _ctx: &Ctx) -> Result<Outcome> {
        Ok(Outcome::data(analyse(&args.address).await?))
    }
}

pub struct WalletPersonality;

impl Tool for WalletPersonality {
    const NAME: &'static str = "wallet_personality";
    const DESCRIPTION: &'static str =
        "On-chain personality type and headline stats for an Ethereum wallet. Read-only.";

    type Args = WrappedArgs;

    async fn run(args: WrappedArgs, _ctx: &Ctx) -> Result<Outcome> {
        let report = analyse(&args.address).await?;
        Ok(Outcome::data(serde_json::json!({
            "address": report["address"],
            "ens_name": report["ens_name"],
            "scope": report["scope"],
            "personality": report["personality"],
            "tx_count": report["tx_count"],
            "fees_eth": report["fees_eth"],
            "bestie": report["bestie"],
            "top_asset": report["top_assets"][0]["symbol"],
        })))
    }
}

fn valid_address(a: &str) -> bool {
    a.len() == 42
        && a.starts_with("0x")
        && a[2..].chars().all(|c| c.is_ascii_hexdigit())
}

async fn get_json_url(url: &str) -> Result<serde_json::Value> {
    let mut last = aomi_sdk::err("indexer_error", "Indexer request failed.");
    for _ in 0..3 {
        match http::get(url.to_string()).send().await {
            Ok(resp) => match resp.json::<serde_json::Value>() {
                Ok(v) if v.is_object() || v.is_array() => return Ok(v),
                Ok(_) => last = aomi_sdk::err("indexer_error", "Indexer returned an empty response."),
                Err(e) => last = e,
            },
            Err(e) => last = e,
        }
    }
    Err(last)
}

async fn eth_price_usd() -> Option<f64> {
    let d = get_json_url("https://coins.llama.fi/prices/current/coingecko:ethereum").await.ok()?;
    d["coins"]["coingecko:ethereum"]["price"].as_f64().filter(|p| *p > 0.0)
}

/// Normalise a Routescan or Blockscout tx into one shape.
fn norm_tx(t: &serde_json::Value, routescan: bool) -> serde_json::Value {
    if routescan {
        let fee = t["burnedFees"].as_str().map(String::from).unwrap_or_else(|| {
            let g = t["gasUsed"].as_str().and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.0);
            let gp = t["gasPrice"].as_str().and_then(|x| x.parse::<f64>().ok()).unwrap_or(0.0);
            format!("{}", (g * gp) as u128)
        });
        serde_json::json!({
            "hash": t["id"], "value": t["value"], "timestamp": t["timestamp"],
            "fee_wei": fee, "rate": null,
            "from_hash": t["from"].as_str().unwrap_or("").to_lowercase(), "from_name": null,
            "to_hash": t["to"].as_str().unwrap_or("").to_lowercase(), "to_name": null,
        })
    } else {
        serde_json::json!({
            "hash": t["hash"], "value": t["value"], "timestamp": t["timestamp"],
            "fee_wei": t["fee"]["value"],
            "rate": t["exchange_rate"].as_str().and_then(|x| x.parse::<f64>().ok()),
            "from_hash": t["from"]["hash"].as_str().unwrap_or("").to_lowercase(),
            "from_name": t["from"]["ens_domain_name"].as_str().or_else(|| t["from"]["name"].as_str()),
            "to_hash": t["to"]["hash"].as_str().unwrap_or("").to_lowercase(),
            "to_name": t["to"]["ens_domain_name"].as_str().or_else(|| t["to"]["name"].as_str()),
        })
    }
}

fn before_wrap_year(items: &[serde_json::Value], all: &[serde_json::Value]) -> bool {
    let oldest_year = items.last().and_then(|t| t["timestamp"].as_str())
        .map(|x| x[..4.min(x.len())].to_string()).unwrap_or_default();
    oldest_year.as_str() < WRAP_YEAR
        && all.iter().any(|t| t["timestamp"].as_str().map(|x| x.starts_with(WRAP_YEAR)).unwrap_or(false))
}

async fn fetch_txs_routescan(addr: &str) -> Result<Vec<serde_json::Value>> {
    let mut all: Vec<serde_json::Value> = Vec::new();
    let mut url: Option<String> = Some(format!("{ROUTESCAN}/address/{addr}/transactions?limit=100"));
    while let Some(u) = url.take() {
        if all.len() >= TX_CAP { break; }
        let data = match get_json_url(&u).await {
            Ok(d) => d,
            Err(e) if !all.is_empty() => { let _ = e; break; }
            Err(e) => return Err(e),
        };
        let items: Vec<serde_json::Value> = data["items"].as_array()
            .map(|a| a.iter().map(|t| norm_tx(t, true)).collect()).unwrap_or_default();
        if items.is_empty() { break; }
        let stop = before_wrap_year(&items, &all);
        all.extend(items);
        if stop { break; }
        url = data["link"]["next"].as_str().map(|n| {
            if n.starts_with("http") { n.to_string() } else { format!("https://api.routescan.io{n}") }
        });
    }
    all.truncate(TX_CAP);
    Ok(all)
}

async fn fetch_txs_blockscout(addr: &str) -> Result<Vec<serde_json::Value>> {
    let mut all: Vec<serde_json::Value> = Vec::new();
    let mut params: Option<serde_json::Value> = None;
    while all.len() < TX_CAP {
        let qs = match &params {
            Some(p) => {
                let parts: Vec<String> = p.as_object().map(|o| o.iter().map(|(k, v)| {
                    let val = v.as_str().map(String::from).unwrap_or_else(|| v.to_string());
                    format!("{k}={val}")
                }).collect()).unwrap_or_default();
                format!("?{}", parts.join("&"))
            }
            None => String::new(),
        };
        let data = match get_json_url(&format!("{BLOCKSCOUT}/addresses/{addr}/transactions{qs}")).await {
            Ok(d) => d,
            Err(e) if !all.is_empty() => { let _ = e; break; }
            Err(e) => return Err(e),
        };
        let items: Vec<serde_json::Value> = data["items"].as_array()
            .map(|a| a.iter().map(|t| norm_tx(t, false)).collect()).unwrap_or_default();
        if items.is_empty() { break; }
        let stop = before_wrap_year(&items, &all);
        all.extend(items);
        params = if data["next_page_params"].is_null() { None } else { Some(data["next_page_params"].clone()) };
        if params.is_none() || stop { break; }
    }
    all.truncate(TX_CAP);
    Ok(all)
}

fn wei_to_eth(v: &serde_json::Value) -> f64 {
    v.as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .map(|n| n / 1e18)
        .unwrap_or(0.0)
}

fn short(a: &str) -> String {
    if a.len() > 14 { format!("{}…{}", &a[..6], &a[a.len() - 4..]) } else { a.to_string() }
}

async fn analyse(address: &str) -> Result<serde_json::Value> {
    let addr = address.trim();
    if !valid_address(addr) {
        return Err(aomi_sdk::err(
            "invalid_address",
            "Address must be 0x followed by 40 hex characters.",
        ));
    }
    let me = addr.to_lowercase();

    let all = match fetch_txs_routescan(addr).await {
        Ok(txs) => txs,
        Err(_) => fetch_txs_blockscout(addr).await?,
    };
    let price = eth_price_usd().await;

    let in_year: Vec<&serde_json::Value> = all
        .iter()
        .filter(|t| t["timestamp"].as_str().map(|s| s.starts_with(WRAP_YEAR)).unwrap_or(false))
        .collect();
    let use_year = in_year.len() >= 3;
    let txs: Vec<&serde_json::Value> = if use_year { in_year } else { all.iter().collect() };
    let scope = if use_year {
        format!("{WRAP_YEAR} activity")
    } else {
        format!("most recent {} transactions (little {WRAP_YEAR} activity)", txs.len())
    };

    let (mut sent, mut received, mut night) = (0u64, 0u64, 0u64);
    let mut fees_eth = 0.0f64;
    let mut eth_price: Option<f64> = price;
    let mut biggest: Option<serde_json::Value> = None;
    let mut counterparty: HashMap<String, (u64, Option<String>)> = HashMap::new();
    let mut days: HashSet<String> = HashSet::new();
    let mut month_counts = [0u64; 12];

    for tx in &txs {
        let is_sent = tx["from_hash"].as_str().unwrap_or("") == me;
        let other_hash = if is_sent { tx["to_hash"].as_str() } else { tx["from_hash"].as_str() }
            .unwrap_or("").to_string();
        let other_name = if is_sent { tx["to_name"].as_str() } else { tx["from_name"].as_str() }
            .map(String::from);
        if is_sent {
            sent += 1;
            fees_eth += wei_to_eth(&tx["fee_wei"]);
        } else {
            received += 1;
        }
        if !other_hash.is_empty() && other_hash != me {
            let entry = counterparty.entry(other_hash.clone()).or_insert((0, other_name.clone()));
            entry.0 += 1;
        }
        if let Some(ts) = tx["timestamp"].as_str() {
            if ts.len() >= 13 {
                days.insert(ts[..10].to_string());
                if let Ok(m) = ts[5..7].parse::<usize>() {
                    if (1..=12).contains(&m) {
                        month_counts[m - 1] += 1;
                    }
                }
                if let Ok(h) = ts[11..13].parse::<u32>() {
                    if h >= 22 || h < 5 {
                        night += 1;
                    }
                }
            }
        }
        let rate = tx["rate"].as_f64().or(eth_price);
        if eth_price.is_none() {
            if let Some(r) = tx["rate"].as_f64() {
                if r > 0.0 {
                    eth_price = Some(r);
                }
            }
        }
        let eth = wei_to_eth(&tx["value"]);
        let is_biggest = biggest
            .as_ref()
            .map(|b| eth > b["eth"].as_f64().unwrap_or(0.0))
            .unwrap_or(eth > 0.0);
        if eth > 0.0 && is_biggest {
            let cp = other_name.clone()
                .unwrap_or_else(|| {
                    if other_hash.is_empty() { "contract creation".into() } else { short(&other_hash) }
                });
            biggest = Some(serde_json::json!({
                "eth": eth,
                "usd": rate.map(|r| eth * r),
                "direction": if is_sent { "sent" } else { "received" },
                "counterparty": cp,
                "date": tx["timestamp"].as_str().map(|s| s[..10.min(s.len())].to_string()),
                "hash": tx["hash"],
            }));
        }
    }

    // Longest daily streak (ISO dates sort lexicographically).
    let mut sorted_days: Vec<&String> = days.iter().collect();
    sorted_days.sort();
    let (mut streak, mut run) = if sorted_days.is_empty() { (0, 0) } else { (1, 1) };
    for w in sorted_days.windows(2) {
        run = if day_diff(w[0], w[1]) == 1 { run + 1 } else { 1 };
        streak = streak.max(run);
    }

    let bestie = counterparty
        .iter()
        .max_by_key(|(_, (count, _))| *count)
        .map(|(hash, (count, name))| {
            serde_json::json!({ "address": hash, "name": name, "interactions": count })
        });

    // Top assets: Routescan ERC-20 holdings (amounts only, no USD), Blockscout fallback.
    let mut assets: Vec<serde_json::Value> = Vec::new();
    let (mut dust_count, mut dust_usd) = (0u64, 0.0f64);
    if let Ok(data) = get_json_url(&format!("{ROUTESCAN}/address/{addr}/erc20-holdings")).await {
        if let Some(list) = data["items"].as_array() {
            for b in list {
                let decimals = b["tokenDecimals"].as_i64().unwrap_or(18) as i32;
                let amount = b["tokenQuantity"].as_str()
                    .and_then(|x| x.parse::<f64>().ok())
                    .map(|n| n / 10f64.powi(decimals)).unwrap_or(0.0);
                if amount <= 0.0 { continue; }
                assets.push(serde_json::json!({
                    "symbol": b["tokenSymbol"].as_str().unwrap_or("?"),
                    "name": b["tokenName"].as_str().unwrap_or("Unknown token"),
                    "amount": amount, "value_usd": null, "source": "balance",
                }));
            }
        }
        assets.sort_by(|a, b| b["amount"].as_f64().unwrap_or(0.0)
            .partial_cmp(&a["amount"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
    }
    if assets.is_empty() {
        if let Ok(balances) = get_json_url(&format!("{BLOCKSCOUT}/addresses/{addr}/token-balances")).await {
            if let Some(list) = balances.as_array() {
                for b in list {
                    let token = &b["token"];
                    if token["type"].as_str().unwrap_or("ERC-20") != "ERC-20" { continue; }
                    let decimals = token["decimals"].as_str().and_then(|x| x.parse::<i32>().ok())
                        .or_else(|| token["decimals"].as_i64().map(|n| n as i32)).unwrap_or(18);
                    let amount = b["value"].as_str().and_then(|x| x.parse::<f64>().ok())
                        .map(|n| n / 10f64.powi(decimals)).unwrap_or(0.0);
                    if amount <= 0.0 { continue; }
                    let rate = token["exchange_rate"].as_str().and_then(|x| x.parse::<f64>().ok());
                    let value_usd = rate.filter(|r| *r > 0.0).map(|r| amount * r);
                    if let Some(v) = value_usd {
                        if v > 0.0 && v < 5.0 { dust_count += 1; dust_usd += v; }
                    }
                    assets.push(serde_json::json!({
                        "symbol": token["symbol"].as_str().unwrap_or("?"),
                        "name": token["name"].as_str().unwrap_or("Unknown token"),
                        "amount": amount, "value_usd": value_usd, "source": "balance",
                    }));
                }
            }
            assets.sort_by(|a, b| b["value_usd"].as_f64().unwrap_or(-1.0)
                .partial_cmp(&a["value_usd"].as_f64().unwrap_or(-1.0)).unwrap_or(std::cmp::Ordering::Equal));
        }
    }
    assets.truncate(5);

    let tx_count = txs.len() as u64;
    let night_share = if tx_count > 0 { night as f64 / tx_count as f64 } else { 0.0 };
    let personality = personality(tx_count, fees_eth, night_share, counterparty.len(), streak, sent, received);

    Ok(serde_json::json!({
        "address": addr,
        "ens_name": null,
        "year": 2026,
        "scope": scope,
        "sampled_txs": all.len(),
        "total_txs_all_time": null,
        "tx_count": tx_count,
        "sent": sent,
        "received": received,
        "active_days": days.len(),
        "active_months": month_counts.iter().filter(|c| **c > 0).count(),
        "month_counts": month_counts,
        "longest_streak_days": streak,
        "fees_eth": fees_eth,
        "fees_usd": eth_price.map(|p| fees_eth * p),
        "biggest_move": biggest,
        "bestie": bestie,
        "top_assets": assets,
        "dust_count": dust_count,
        "dust_value_usd": dust_usd,
        "personality": personality,
    }))
}

fn personality(
    tx_count: u64, fees_eth: f64, night_share: f64, unique: usize,
    streak: u64, sent: u64, received: u64,
) -> serde_json::Value {
    let (name, emoji, flavor) = if tx_count == 0 {
        ("Ghost Wallet", "👻", "Silent all year. Cold storage or forgotten — respect.".to_string())
    } else if fees_eth >= 0.5 {
        ("Gas Guzzler", "⛽", format!("Paid {fees_eth:.3} ETH in fees. Validators send their regards."))
    } else if night_share >= 0.45 && tx_count >= 10 {
        ("Night Owl", "🦉", "Most moves happened while the world slept.".into())
    } else if unique >= 40 {
        ("Social Butterfly", "🦋", format!("Touched {unique} different addresses."))
    } else if tx_count >= 150 {
        ("Degen Explorer", "🧭", format!("{tx_count} transactions in scope. Early to everything."))
    } else if streak >= 7 {
        ("Streak Machine", "🔥", format!("{streak} days in a row on-chain."))
    } else if sent > 0 && received >= sent * 3 {
        ("Magnet Wallet", "🧲", "Funds flow in far more than out.".into())
    } else if tx_count <= 5 {
        ("Diamond Hands", "💎", "Barely touched the wallet. HODL as personality.".into())
    } else {
        ("Steady Builder", "🛠️", "Regular, measured activity. Just showing up and building.".into())
    };
    serde_json::json!({ "name": name, "emoji": emoji, "flavor": flavor })
}

/// Days between two YYYY-MM-DD dates (civil calendar algorithm).
fn day_diff(a: &str, b: &str) -> i64 {
    fn days(s: &str) -> i64 {
        let y: i64 = s[0..4].parse().unwrap_or(1970);
        let m: i64 = s[5..7].parse().unwrap_or(1);
        let d: i64 = s[8..10].parse().unwrap_or(1);
        let y = if m <= 2 { y - 1 } else { y };
        let era = if y >= 0 { y } else { y - 399 } / 400;
        let yoe = y - era * 400;
        let mp = (m + 9) % 12;
        let doy = (153 * mp + 2) / 5 + d - 1;
        let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
        era * 146097 + doe
    }
    days(b) - days(a)
}

aomi_sdk::package!(WalletWrapped, WalletPersonality);
