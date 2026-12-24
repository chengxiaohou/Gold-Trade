import type { StockEntry, StockTrade } from '../types';
import { calcDtPnlForTrades, calcTradeFees } from './realizedPnl';
import { PENDING_TTL_DAYS, pendingDayIndex, isPendingTradeActive, tradePriceGapPct, dividendRateAtPrice, formatDividendRatePair } from './stockTradeOps';

// ── 交易体量罗马数字（列表状态标签与滚动播报共用，SSOT）──
// 按成交金额每 2500 元一档并取最接近的档位，但第一档（2500 元）不写罗马数字，
// 从 5000 元起为 I：2500→无、5000→I、7500→II、10000→III（2000 / 3000 仍属第一档，不写）。
// 汇总记录优先用其记录的成交总金额，普通记录用 价格 × 股数。
const TRADE_VOLUME_STEP = 2500;
const toRomanNumeral = (n: number): string => {
  if (!Number.isFinite(n) || n <= 0) return '';
  const table: Array<[number, string]> = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let rest = Math.floor(n);
  let out = '';
  for (const [value, symbol] of table) {
    while (rest >= value) { out += symbol; rest -= value; }
  }
  return out;
};
export const tradeVolumeLabel = (t: StockTrade): string => {
  const amount = Math.abs(t.amount ?? (t.price ?? 0) * (t.shares ?? 0));
  // 档位从 1 起算；第一档不显示，故减 1 后再转罗马数字（0 → 空串）
  return toRomanNumeral(Math.round(amount / TRADE_VOLUME_STEP) - 1);
};

// ── 滚动播报：持仓买入单的涨跌提醒 ──
// 播报对象固定为「已成交且仍有未卖出份额的买入单」（做T口径配对，avg 口径没有单笔概念）。
// 涨跌幅基准 = 该笔买入的每股成本（含税开关打开时含买入税费），与交易弹窗的做T浮盈同源。
// 「可领取」= (现价 − 每股成本) × 剩余未卖出份额，仅上涨条目展示。
// 下跌条目只提示「最近连续几笔买入都跌破阈值」的情况：只要最近一笔买入没跌破阈值
// （说明近期已在该价位附近补过仓），更早的下跌一律不再播报。
export const TICKER_DEFAULT_THRESHOLD = 3; // 默认触发阈值（%）：上涨、下跌各自独立，默认都是 3
export const TICKER_DEFAULT_MAX_PER_STOCK = 3; // 每只股票每个方向最多播报几单
export const TICKER_DEFAULT_MIN_PROFIT = 150; // 上涨条目最小可获利金额（元）：不足则忽略，避免小额噪音
// 挂单播报阈值：挂单价差 ≤0.3% 视为「即将成交」；剩余有效期 ≤1 天视为「即将过期」
export const PENDING_NEAR_MATCH_PCT = 0.3;
export const PENDING_EXPIRING_DAYS = 1;
// 买回提示：卖出点 → 买点的跌幅至少 3% 才算「值得买回的价差」
export const REBOUND_MIN_DROP_PCT = 3;
// 买回提示：现价回落到买点上方 0.5% 以内（含任意更低）即触发
export const REBOUND_NEAR_BUY_PCT = 0.5;

export type TickerKind = 'position' | 'nearFill' | 'expiring' | 'rebuy';

export interface TickerLot {
  date: number;        // 买入时间戳（成交时间优先）
  statusLabel: string; // 如「买入III」「挂卖II」
  pct: number | null;  // 涨跌幅（%）；挂单条目为 null（改用 gapPct + note 表达）
  amount: number | null; // 可获利金额（仅上涨条目；其余为 null）
  /** 挂单条目：挂单价格（元/股），与 gapPct 一起展示「挂单价 ↔ 现价」 */
  orderPrice?: number | null;
  /** 挂单价差（%，与列表「交易」列同口径：以交易价为基准，现价高于交易价为正） */
  gapPct?: number | null;
  /** 挂单是否已到价（可能已成交）：与列表「交易」列 likelyFill 同判定，决定价差是否着色 */
  likelyFill?: boolean;
  /** 挂单补充说明（中性文字），如「即将成交」「当日过期」 */
  note?: string | null;
  /** 下跌条目的股息率网格差距文案（如「6.84%｜+0.26%」）：该笔买入价股息率 ｜ 与现价股息率之差 */
  divText?: string | null;
  /** 买回条目：卖出价（元/股） */
  sellPrice?: number | null;
  /** 买回条目：现价相对卖出价的涨跌幅（%，恒为负：已从卖出点回落） */
  sellGapPct?: number | null;
  /** 买回条目：最低买点价（元/股） */
  buyPrice?: number | null;
  /** 买回条目：买点那笔买入的时间戳（与卖出条目同样先给日期） */
  buyDate?: number | null;
  /** 买回条目：买点标签（含该笔买入的体量档位，如「买入II」），与「卖出III」同一表达格式 */
  buyLabel?: string | null;
  /** 买回条目：该笔卖出尚未被回补的份额（点开交易弹窗时预填为买入手数） */
  shares?: number | null;
}

export interface TickerItem {
  stockId: string;
  stockName: string;
  /** 该股现价（播报标题里跟在名字后面展示）；0 表示暂无价格 */
  price: number;
  dir: 'up' | 'down';
  kind: TickerKind;     // position=持仓买入；nearFill=即将成交挂单；expiring=即将过期挂单；rebuy=卖出后回落到买点
  lots: TickerLot[];   // 已按幅度降序排列，最多 maxPerStock 条
  hiddenCount: number; // 超出上限被省略的单数
  leadPct: number;     // 该条目中最强的一单涨跌幅（用于条目间排序）
}

export interface TickerOptions {
  /** 上涨播报阈值（%），默认 TICKER_DEFAULT_THRESHOLD */
  upThreshold?: number;
  /** 下跌播报阈值（%），默认 TICKER_DEFAULT_THRESHOLD */
  downThreshold?: number;
  maxPerStock?: number;
  withTax?: boolean;
  /** 挂单「即将成交」价差阈值（%），默认 PENDING_NEAR_MATCH_PCT */
  nearMatchPct?: number;
  /** 上涨播报的最小可获利金额（元），默认 TICKER_DEFAULT_MIN_PROFIT */
  minProfit?: number;
  /** 取某只股票的年分红（元/股）：下跌条目据此算股息率网格差距，口径与交易弹窗一致 */
  dividendOf?: (stock: StockEntry) => number;
}

const buyDateOf = (t: StockTrade): number => t.filledAt ?? t.originalCreatedAt ?? t.createdAt ?? 0;
// 挂单剩余有效天数（与列表状态标签同一套口径：ttlDays 优先，从 ttlUpdatedAt 起算）
const pendingRemainingDays = (t: StockTrade, now: number): number => {
  const ttl = t.ttlDays ?? PENDING_TTL_DAYS;
  return Math.max(0, ttl - (pendingDayIndex(t.ttlUpdatedAt ?? t.createdAt, now) - 1));
};
const pendingSideLabel = (t: StockTrade): string => `挂${t.side === 'sell' ? '卖' : '买'}${tradeVolumeLabel(t)}`;

/**
 * 反向做T配对：算出每笔卖出「尚未被后续买入回补的份额」。
 * 规则与做T的 matchDtSell 完全同源，只是方向反过来：
 *   - 按成交时间顺序扫描；卖出进入「待回补栈」；
 *   - 之后的买入优先回补**最近一笔**还没补满的卖出（LIFO，与 matchDtSell 取 lots 末尾一致）；
 *   - 份额被补满的卖出视为已接盘，不再提示买回。
 * 参与回补的买入既包括已成交的买入，也包括仍然有效的挂买（未过期）：
 * 挂了买回单就说明已经打算接盘，不该再反复提示「回落至买点」。
 * 返回只包含「仍有缺口」的卖出（id → 剩余未被回补的份额）。
 */
function uncoveredSellShares(trades: StockTrade[], now: number): Map<string, number> {
  const sorted = trades
    .filter(t => !t.isDeleted)
    .sort((a, b) => buyDateOf(a) - buyDateOf(b));
  const openSells: Array<{ id: string; rest: number }> = [];
  for (const t of sorted) {
    let shares = t.shares ?? 0;
    if (shares <= 0) continue;
    if (t.side === 'sell') {
      if (t.status !== 'filled') continue;
      openSells.push({ id: t.id, rest: shares });
      continue;
    }
    // 买入：已成交，或仍有效（未过期、未合并）的挂买，都算作接盘
    const isFilled = t.status === 'filled';
    const isActivePending = t.status === 'pending' && !t.isMerged && isPendingTradeActive(t, now);
    if (!isFilled && !isActivePending) continue;
    // 优先回补最近的一笔未补满卖出
    while (shares > 0 && openSells.length > 0) {
      const s = openSells[openSells.length - 1];
      const take = Math.min(shares, s.rest);
      s.rest -= take;
      shares -= take;
      if (s.rest <= 0) openSells.pop();
    }
  }
  const out = new Map<string, number>();
  for (const s of openSells) if (s.rest > 0) out.set(s.id, s.rest);
  return out;
}

export function buildTickerItems(stocks: StockEntry[], opts: TickerOptions = {}): TickerItem[] {
  const upThreshold = Math.max(0, opts.upThreshold ?? TICKER_DEFAULT_THRESHOLD);
  const downThreshold = Math.max(0, opts.downThreshold ?? TICKER_DEFAULT_THRESHOLD);
  const maxPerStock = Math.max(1, Math.round(opts.maxPerStock ?? TICKER_DEFAULT_MAX_PER_STOCK));
  const nearMatchPct = Math.max(0, opts.nearMatchPct ?? PENDING_NEAR_MATCH_PCT);
  const minProfit = Math.max(0, opts.minProfit ?? TICKER_DEFAULT_MIN_PROFIT);
  const withTax = !!opts.withTax;
  const items: TickerItem[] = [];
  const nearFillItems: TickerItem[] = [];
  const expiringItems: TickerItem[] = [];
  const rebuyItems: TickerItem[] = [];
  const now = Date.now();

  for (const s of stocks) {
    const trades = s.stockTrades;
    const curPrice = s.price;
    if (!trades || trades.length === 0 || !(curPrice > 0)) continue;
    // 该股年分红：只用于下跌条目的股息率网格差距（口径 = 选中年份分红 ÷ 价格，与交易弹窗同源）
    const dividend = opts.dividendOf?.(s) ?? 0;
    const curDivRate = dividendRateAtPrice(dividend, curPrice);
    // 做T口径配对：判断每笔买入还剩多少份额没被卖出
    const dt = calcDtPnlForTrades(trades, withTax, s.name);

    // 候选买入单（仍有剩余份额）：先统一收集，再分别按「涨」「跌」规则筛选
    const cand: Array<{ lot: TickerLot; pct: number; date: number; cost: number; rest: number; divText: string | null }> = [];
    // 挂单（即将成交 / 即将过期）：按方向分开收集，颜色与买红卖…保持一致
    const nearSell: Array<{ lot: TickerLot; gap: number }> = [];
    const nearBuy: Array<{ lot: TickerLot; gap: number }> = [];
    const expSell: Array<{ lot: TickerLot; days: number }> = [];
    const expBuy: Array<{ lot: TickerLot; days: number }> = [];
    for (const t of trades) {
      if (t.side === 'buy' && t.status === 'filled' && !t.isDeleted) {
        const match = dt.buyMatchMap[t.id];
        if (!match) continue;
        const rest = match.original - match.matched;
        const shares = t.shares ?? 0;
        if (!(rest > 0) || !(shares > 0)) continue;
        const feeTotal = withTax ? calcTradeFees(t, s.name).total : 0;
        const cost = (t.price ?? 0) + feeTotal / shares; // 每股成本（含税摊入）
        if (!(cost > 0)) continue;
        const pct = ((curPrice - cost) / cost) * 100;
        const date = buyDateOf(t);
        // 股息率网格差距：该笔买入价对应股息率 ｜ 与现价股息率之差（与交易弹窗同一套计算）
        const divText = formatDividendRatePair(dividendRateAtPrice(dividend, t.price ?? 0), curDivRate) || null;
        cand.push({ lot: { date, statusLabel: `买入${tradeVolumeLabel(t)}`, pct, amount: null }, pct, date, cost, rest, divText });
        continue;
      }
      // 挂单：已过期（超出有效期）的不播报
      if (t.status !== 'pending' || t.isDeleted || t.isMerged) continue;
      if (!isPendingTradeActive(t, now)) continue;
      const orderPrice = t.price ?? 0;
      if (!(orderPrice > 0)) continue;
      // 价差口径与列表「交易」列完全一致（tradePriceGapPct：以交易价为基准，现价高于交易价为正）
      const signedGap = tradePriceGapPct(orderPrice, curPrice) ?? 0;
      const gap = Math.abs(signedGap);
      // 与交易列「可能已成交」同判定：挂买现价≤挂单价、挂卖现价≥挂单价 → 已到价（决定价差是否着色）
      const likelyFill = t.side === 'buy' ? signedGap <= 0 : signedGap >= 0;
      if (gap <= nearMatchPct) {
        const lot: TickerLot = {
          date: t.createdAt,
          statusLabel: pendingSideLabel(t),
          pct: null,
          amount: null,
          orderPrice,
          gapPct: signedGap,
          likelyFill,
          note: '即将成交',
        };
        (t.side === 'sell' ? nearSell : nearBuy).push({ lot, gap });
      }
      const days = pendingRemainingDays(t, now);
      if (days <= PENDING_EXPIRING_DAYS) {
        const lot: TickerLot = {
          date: t.createdAt,
          statusLabel: pendingSideLabel(t),
          pct: null,
          amount: null,
          orderPrice,
          gapPct: signedGap,
          likelyFill,
          note: days <= 1 ? '当日过期' : `剩${days}天过期`,
        };
        (t.side === 'sell' ? expSell : expBuy).push({ lot, days });
      }
    }

    // 上涨条目：涨幅达标且「可获利金额」也达到下限的买入单（仍持有），按涨幅从大到小
    const ups = cand
      .filter(c => c.pct >= upThreshold && (curPrice - c.cost) * c.rest >= minProfit)
      .sort((a, b) => b.pct - a.pct);
    if (ups.length > 0) {
      const lots = ups.slice(0, maxPerStock).map(c => {
        c.lot.amount = (curPrice - c.cost) * c.rest; // 可领取金额（含税口径已摊入成本）
        return c.lot;
      });
      items.push({
        stockId: s.id,
        stockName: s.name,
        price: curPrice,
        dir: 'up',
        kind: 'position',
        lots,
        hiddenCount: Math.max(0, ups.length - maxPerStock),
        leadPct: ups[0].pct,
      });
    }

    // 下跌条目：从最近一笔买入开始逐笔往前看，只有「连续跌破阈值」的才提醒。
    // 一旦遇到一笔跌幅未达阈值的买单，说明近期已在这个价位附近补过仓，更早的下跌不再提示。
    const downs: typeof cand = [];
    for (const c of [...cand].sort((a, b) => b.date - a.date)) {
      if (c.pct <= -downThreshold) downs.push(c);
      else break;
    }
    if (downs.length > 0) {
      items.push({
        stockId: s.id,
        stockName: s.name,
        price: curPrice,
        dir: 'down',
        kind: 'position',
        lots: downs.slice(0, maxPerStock).map(c => ({ ...c.lot, divText: c.divText })),
        hiddenCount: Math.max(0, downs.length - maxPerStock),
        leadPct: downs.reduce((min, c) => Math.min(min, c.pct), 0),
      });
    }

    // 买回提示：卖出之后，价格回落到前期买点附近（买点上方 0.5% 以内，或任意更低）。
    // 条件：卖出价 → 该买点的跌幅 ≥3%；现价 ≤ 买点 ×(1+0.5%)。
    // 同一笔卖出有多个买点符合时只播「最低买点」，其余只在末尾提示数量（等 n 个买点）。
    const rebuyLots: TickerLot[] = [];
    const sellTrades = trades
      .filter(t => t.side === 'sell' && t.status === 'filled' && !t.isDeleted && (t.price ?? 0) > 0)
      .sort((a, b) => buyDateOf(b) - buyDateOf(a));
    if (sellTrades.length > 0) {
      const buyPoints = trades.filter(t => t.side === 'buy' && t.status === 'filled' && !t.isDeleted && (t.price ?? 0) > 0);
      // 与做T配对同源的反向检查：这笔卖出若已被之后的买入（含仍有效的挂买）等额/超额回补，
      // 说明已经接盘或已经挂单等着接盘，不再提示买回
      const uncovered = uncoveredSellShares(trades, now);
      const usedBuyIds = new Set<string>();
      for (const sell of sellTrades) {
        if (rebuyLots.length >= maxPerStock) break;
        const sellPrice = sell.price ?? 0;
        const sellDate = buyDateOf(sell);
        if (!((uncovered.get(sell.id) ?? 0) > 0)) continue;
        // 只认「卖出之前」的买点，且卖出价到买点的跌幅要够
        const qualified = buyPoints.filter(b => {
          const bp = b.price ?? 0;
          if (!(bp > 0) || buyDateOf(b) > sellDate) return false;
          return ((sellPrice - bp) / sellPrice) * 100 >= REBOUND_MIN_DROP_PCT;
        });
        // 现价必须已回落到买点附近（上方 0.5% 以内到任意更低）
        const reached = qualified.filter(b => curPrice <= (b.price ?? 0) * (1 + REBOUND_NEAR_BUY_PCT / 100));
        if (reached.length === 0) continue;
        // 取最低买点（同一个买点只提示一次，避免多笔卖出重复播同一个价位）
        const lowest = reached.reduce((min, b) => ((b.price ?? 0) < (min.price ?? 0) ? b : min));
        if (usedBuyIds.has(lowest.id)) continue;
        usedBuyIds.add(lowest.id);
        const bp = lowest.price ?? 0;
        rebuyLots.push({
          date: sellDate,
          statusLabel: `卖出${tradeVolumeLabel(sell)}`,
          // 现价相对买点的偏离（≤ +0.5%）：负数表示已跌破买点
          pct: ((curPrice - bp) / bp) * 100,
          amount: null,
          sellPrice,
          // 现价相对卖出点的回落幅度（恒为负）
          sellGapPct: ((curPrice - sellPrice) / sellPrice) * 100,
          buyPrice: bp,
          buyDate: buyDateOf(lowest),
          // 买点沿用卖出条目的表达格式：日期 + 标签（含体量档位）+ 价格
          buyLabel: `买入${tradeVolumeLabel(lowest)}`,
          // 缺口份额：点开交易弹窗时直接预填为买入手数
          shares: uncovered.get(sell.id) ?? null,
          note: reached.length > 1 ? `跨${reached.length}个买点` : null,
        });
      }
    }
    if (rebuyLots.length > 0) {
      rebuyItems.push({
        stockId: s.id,
        stockName: s.name,
        price: curPrice,
        dir: 'down',
        kind: 'rebuy',
        lots: rebuyLots,
        hiddenCount: 0,
        leadPct: rebuyLots.reduce((min, l) => Math.min(min, l.pct ?? 0), 0),
      });
    }

    // 挂单条目：同一只股票、同方向、同类型合并为一条，按「最接近成交 / 最先到期」取前 N 条
    const pushPending = (bucket: Array<{ lot: TickerLot }>, dir: 'up' | 'down', kind: TickerKind, target: TickerItem[]) => {
      if (bucket.length === 0) return;
      target.push({
        stockId: s.id,
        stockName: s.name,
        price: curPrice,
        dir,
        kind,
        lots: bucket.slice(0, maxPerStock).map(x => x.lot),
        hiddenCount: Math.max(0, bucket.length - maxPerStock),
        leadPct: 0,
      });
    };
    nearSell.sort((a, b) => a.gap - b.gap);
    nearBuy.sort((a, b) => a.gap - b.gap);
    expSell.sort((a, b) => a.days - b.days);
    expBuy.sort((a, b) => a.days - b.days);
    pushPending(nearSell, 'up', 'nearFill', nearFillItems);
    pushPending(nearBuy, 'down', 'nearFill', nearFillItems);
    pushPending(expSell, 'up', 'expiring', expiringItems);
    pushPending(expBuy, 'down', 'expiring', expiringItems);
  }

  // 持仓播报按「最该处理的」排在前，随后是「卖出后回落到买点」的买回提示、
  // 即将成交的挂单、即将过期的挂单
  const positions = items.sort((a, b) => {
    if (a.dir !== b.dir) return a.dir === 'up' ? -1 : 1;
    return a.dir === 'up' ? b.leadPct - a.leadPct : a.leadPct - b.leadPct;
  });
  return [...positions, ...rebuyItems, ...nearFillItems, ...expiringItems];
}
