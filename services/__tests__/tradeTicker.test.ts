import { describe, it, expect } from 'vitest';
import { buildTickerItems, tradeVolumeLabel } from '../tradeTicker';
import { mkStock, mkTrade } from './test-utils';

const mk = (trades: ReturnType<typeof mkTrade>[], price: number, name = '云天化') =>
  mkStock('600096', name, { price, stockTrades: trades });

describe('tradeVolumeLabel', () => {
  it('按成交金额 2500 一档，第一档不显示', () => {
    expect(tradeVolumeLabel(mkTrade({ price: 20, shares: 100 }))).toBe('');   // 2000 → 第一档
    expect(tradeVolumeLabel(mkTrade({ price: 50, shares: 100 }))).toBe('I');  // 5000
    expect(tradeVolumeLabel(mkTrade({ price: 75, shares: 100 }))).toBe('II'); // 7500
  });
});

describe('buildTickerItems', () => {
  it('上涨超过阈值 → up 条目带可获利金额', () => {
    const items = buildTickerItems([mk([mkTrade({ price: 15.54, shares: 100, createdAt: 1 })], 16.35)], { minProfit: 0 });
    expect(items).toHaveLength(1);
    expect(items[0].dir).toBe('up');
    expect(items[0].lots[0].pct).toBeCloseTo(5.2123, 3);
    expect(items[0].lots[0].amount).toBeCloseTo(81, 5);
    expect(items[0].lots[0].statusLabel).toBe('买入');
  });

  it('下跌超过阈值 → down 条目不带金额', () => {
    const items = buildTickerItems([mk([mkTrade({ price: 10, shares: 100, createdAt: 1 })], 9)]);
    expect(items).toHaveLength(1);
    expect(items[0].dir).toBe('down');
    expect(items[0].lots[0].pct).toBeCloseTo(-10, 5);
    expect(items[0].lots[0].amount).toBeNull();
  });

  it('幅度未达阈值不播报', () => {
    const items = buildTickerItems([mk([mkTrade({ price: 10, shares: 100, createdAt: 1 })], 10.2)]);
    expect(items).toHaveLength(0);
  });

  it('部分卖出后按剩余份额算金额；完全卖出的买入不再播报', () => {
    const partial = mkStock('600096', '云天化', {
      price: 12,
      stockTrades: [
        mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
        mkTrade({ id: 's1', side: 'sell', price: 11, shares: 60, createdAt: 2 }),
      ],
    });
    const items = buildTickerItems([partial], { minProfit: 0 });
    expect(items[0].lots[0].amount).toBeCloseTo(2 * 40, 5);

    const closed = mkStock('600096', '云天化', {
      price: 20,
      stockTrades: [
        mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
        mkTrade({ id: 's1', side: 'sell', price: 20, shares: 100, createdAt: 2 }),
      ],
    });
    expect(buildTickerItems([closed])).toHaveLength(0);
  });

  it('每股上限生效：按幅度降序截断并给出省略数量', () => {
    const trades = [
      mkTrade({ id: 'b1', price: 10, shares: 100, createdAt: 1 }), // +20%
      mkTrade({ id: 'b2', price: 10.5, shares: 100, createdAt: 2 }), // +14.3%
      mkTrade({ id: 'b3', price: 11, shares: 100, createdAt: 3 }), // +9.1%
      mkTrade({ id: 'b4', price: 11.5, shares: 100, createdAt: 4 }), // +4.3%
    ];
    const items = buildTickerItems([mk(trades, 12)], { maxPerStock: 2, minProfit: 0 });
    expect(items[0].lots).toHaveLength(2);
    expect(items[0].lots[0].pct).toBeCloseTo(20, 5);
    expect(items[0].hiddenCount).toBe(2);
  });

  it('涨幅达标但可获利不足最小金额 → 不播报', () => {
    // +5.2%，但 10 股 × 0.81 ≈ 8.1 元 < 150 元
    const small = mk([mkTrade({ price: 15.54, shares: 10, createdAt: 1 })], 16.35);
    expect(buildTickerItems([small])).toHaveLength(0);
    // 同一笔放大到 200 股（约 162 元）→ 正常播报
    const big = mk([mkTrade({ price: 15.54, shares: 200, createdAt: 1 })], 16.35);
    expect(buildTickerItems([big])[0].lots[0].amount).toBeCloseTo(162, 0);
  });

  it('含税开关打开时成本抬高、涨幅变小', () => {
    const stock = mk([mkTrade({ price: 10, shares: 10000, createdAt: 1 })], 10.5);
    const noTax = buildTickerItems([stock], { upThreshold: 0, withTax: false })[0];
    const withTax = buildTickerItems([stock], { upThreshold: 0, withTax: true })[0];
    expect(withTax.lots[0].pct).toBeLessThan(noTax.lots[0].pct ?? NaN);
  });

  it('最近一笔买入跌幅未达阈值（说明已在低位补仓）→ 更早的下跌不再播报', () => {
    const stock = mkStock('600110', '云铝股份', {
      price: 10,
      stockTrades: [
        mkTrade({ id: 'b1', price: 20, shares: 100, createdAt: 1 }),  // 老单 -50%
        mkTrade({ id: 'b2', price: 9.8, shares: 100, createdAt: 2 }),  // 最近补仓 +2% → 截断
      ],
    });
    expect(buildTickerItems([stock]).filter(i => i.dir === 'down')).toHaveLength(0);
  });

  it('下跌条目只取最近连续跌破阈值的买入单（新的在前）', () => {
    const stock = mkStock('600110', '云铝股份', {
      price: 10,
      stockTrades: [
        mkTrade({ id: 'b1', price: 14, shares: 100, createdAt: 1 }),   // -28.6%
        mkTrade({ id: 'b2', price: 10.5, shares: 100, createdAt: 2 }), // -4.8%
      ],
    });
    const down = buildTickerItems([stock]).find(i => i.dir === 'down');
    expect(down?.lots).toHaveLength(2);
    expect(down?.lots[0].pct).toBeCloseTo(-4.7619, 3);
  });

  it('即将成交 / 即将过期的挂单也会播报', () => {
    const now = Date.now();
    const stock = mkStock('600096', '云天化', {
      price: 10.48,
      stockTrades: [
        // 挂卖 10.5，现价 10.48 → 差 0.19%（阈值 0.3%）
        mkTrade({ id: 's1', side: 'sell', price: 10.5, shares: 100, status: 'pending', createdAt: now - 1000 }),
        // 挂买 9.5，第 5 个自然日（最后一天）→ 剩 1 天过期
        mkTrade({ id: 'b1', side: 'buy', price: 9.5, shares: 100, status: 'pending', createdAt: now - 4 * 86_400_000 }),
      ],
    });
    const items = buildTickerItems([stock]);
    const near = items.find(i => i.kind === 'nearFill');
    expect(near?.lots[0].statusLabel).toBe('挂卖');
    expect(near?.lots[0].gapPct).toBeCloseTo(-0.1905, 3);
    expect(near?.lots[0].likelyFill).toBe(false); // 现价未到挂卖价 → 价差不着色
    expect(near?.lots[0].note).toBe('即将成交');
    const expiring = items.find(i => i.kind === 'expiring');
    expect(expiring?.lots[0].note).toBe('当日过期');
    // 过期挂单也要给出挂单价与现价差距
    expect(expiring?.lots[0].orderPrice).toBe(9.5);
    expect(expiring?.lots[0].gapPct).toBeCloseTo(10.3158, 3);
  });

  it('下跌条目附带股息率网格差距：买入价股息率 ｜ 与现价股息率之差', () => {
    const stock = mkStock('000858', '五粮液', {
      price: 9,
      stockTrades: [mkTrade({ price: 10, shares: 100, createdAt: 1 })],
    });
    // 年分红 0.9：买入价股息率 9.00%，现价股息率 10.00% → 差 -1.00 个百分点
    const withDiv = buildTickerItems([stock], { dividendOf: () => 0.9 }).find(i => i.dir === 'down');
    expect(withDiv?.lots[0].divText).toBe('9.00%｜-1.00%');
    // 没有分红数据时不展示
    const noDiv = buildTickerItems([stock]).find(i => i.dir === 'down');
    expect(noDiv?.lots[0].divText).toBeNull();
  });

  it('已过期或已删除的挂单不播报', () => {
    const now = Date.now();
    const stock = mkStock('600096', '云天化', {
      price: 10.45,
      stockTrades: [
        // 已超过 5 天有效期
        mkTrade({ id: 'b1', side: 'buy', price: 10.4, shares: 100, status: 'pending', createdAt: now - 10 * 86_400_000 }),
        mkTrade({ id: 'b2', side: 'buy', price: 10.4, shares: 100, status: 'pending', createdAt: now, isDeleted: true }),
      ],
    });
    expect(buildTickerItems([stock])).toHaveLength(0);
  });
});

describe('卖出后回落到买点（买回提示）', () => {
  const mkRebuy = (trades: ReturnType<typeof mkTrade>[], price: number) =>
    buildTickerItems([mkStock('600096', '云天化', { price, stockTrades: trades })]);

  it('卖出价到买点跌幅 ≥3%，现价回落到买点 → 播报买回', () => {
    // 买 10 → 卖 11（跌幅 9.09%），现价回到 10
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 2 }),
    ], 10);
    const rebuy = items.find(i => i.kind === 'rebuy');
    expect(rebuy).toBeTruthy();
    expect(rebuy?.dir).toBe('down');
    expect(rebuy?.lots[0].statusLabel).toContain('卖出');
    expect(rebuy?.lots[0].pct).toBeCloseTo(0, 5);   // 现价正好在买点
    expect(rebuy?.lots[0].sellPrice).toBe(11);
    expect(rebuy?.lots[0].sellGapPct).toBeCloseTo(-9.0909, 3); // 现价 10 距卖出 11 的回落幅度
    expect(rebuy?.lots[0].buyPrice).toBe(10);
    expect(rebuy?.lots[0].buyDate).toBe(1);         // 买点那笔买入的时间
    expect(rebuy?.lots[0].buyLabel).toBe('买入');   // 与「卖出III」同一表达：标签 + 体量档位
    expect(rebuy?.lots[0].note).toBeNull();         // 只有一个买点时不提示数量
    expect(rebuy?.lots[0].shares).toBe(100);        // 未被回补的份额：留给交易弹窗预填手数
  });

  it('部分回补 → 播报且手数取未回补的差额', () => {
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 300, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 300, createdAt: 2 }),
      mkTrade({ id: 'b2', side: 'buy', price: 10, shares: 200, createdAt: 3 }),
    ], 10);
    const rebuy = items.find(i => i.kind === 'rebuy');
    expect(rebuy?.lots[0].shares).toBe(100);
  });

  it('多个买点符合 → 只播最低买点，末尾提示跨 n 个买点', () => {
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
      mkTrade({ id: 'b2', side: 'buy', price: 9.5, shares: 100, createdAt: 2 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 3 }),
    ], 9.5);
    const rebuy = items.find(i => i.kind === 'rebuy');
    expect(rebuy?.lots[0].buyPrice).toBe(9.5);
    expect(rebuy?.lots[0].note).toBe('跨2个买点');
    expect(rebuy?.lots[0].pct).toBeCloseTo(0, 5);
  });

  it('卖出到买点跌幅不足 3% → 不播报买回', () => {
    // 买 11 → 卖 11.1（跌幅 0.9%）
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 11, shares: 100, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11.1, shares: 100, createdAt: 2 }),
    ], 11);
    expect(items.some(i => i.kind === 'rebuy')).toBe(false);
  });

  it('现价仍在买点上方超过 0.5% → 不播报买回', () => {
    // 买点 10，上沿 10.05；现价 10.2 已回到 2% 上方但未进入 0.5% 区间
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 2 }),
    ], 10.2);
    expect(items.some(i => i.kind === 'rebuy')).toBe(false);
  });

  it('买点在卖出之后不算买点', () => {
    const items = mkRebuy([
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 1 }),
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 2 }),
    ], 10);
    expect(items.some(i => i.kind === 'rebuy')).toBe(false);
  });

  it('卖出之后已有等额/超额买入接盘 → 不再提示买回', () => {
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 2 }),
      // 卖出后又买回 100 股（等额覆盖）
      mkTrade({ id: 'b2', side: 'buy', price: 10, shares: 100, createdAt: 3 }),
    ], 10);
    expect(items.some(i => i.kind === 'rebuy')).toBe(false);
  });

  it('卖出之后只回补了部分手数 → 仍然提示买回', () => {
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 2 }),
      mkTrade({ id: 'b2', side: 'buy', price: 10, shares: 50, createdAt: 3 }),
    ], 10);
    const rebuy = items.find(i => i.kind === 'rebuy');
    expect(rebuy).toBeTruthy();
    expect(rebuy?.lots[0].buyPrice).toBe(10);
  });

  it('两笔卖出只回补了一笔 → 只有被回补的那笔不播报（回补份额不重复计数）', () => {
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, createdAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, createdAt: 2 }),
      mkTrade({ id: 's2', side: 'sell', price: 11, shares: 100, createdAt: 3 }),
      // 只买回 100 股：按「最近优先」回补 s2，s1 仍然有缺口
      mkTrade({ id: 'b2', side: 'buy', price: 10, shares: 100, createdAt: 4 }),
    ], 10);
    const rebuy = items.find(i => i.kind === 'rebuy');
    expect(rebuy?.lots).toHaveLength(1);
  });

  it('卖出后挂了等额买回单 → 视为已接盘，不再播报买回', () => {
    const now = Date.now();
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, filledAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, filledAt: 2 }),
      // 挂了 100 股买回单（未成交、仍在有效期内）
      mkTrade({ id: 'p1', side: 'buy', price: 10, shares: 100, status: 'pending', createdAt: now - 86_400_000 }),
    ], 10);
    expect(items.some(i => i.kind === 'rebuy')).toBe(false);
  });

  it('挂买只覆盖部分手数 → 仍播报，手数取剩余缺口', () => {
    const now = Date.now();
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, filledAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, filledAt: 2 }),
      mkTrade({ id: 'p1', side: 'buy', price: 10, shares: 40, status: 'pending', createdAt: now - 86_400_000 }),
    ], 10);
    const rebuy = items.find(i => i.kind === 'rebuy');
    expect(rebuy?.lots[0].shares).toBe(60);
  });

  it('买回挂单已过期 → 不算接盘，仍然播报', () => {
    const now = Date.now();
    const items = mkRebuy([
      mkTrade({ id: 'b1', side: 'buy', price: 10, shares: 100, filledAt: 1 }),
      mkTrade({ id: 's1', side: 'sell', price: 11, shares: 100, filledAt: 2 }),
      // 已超出 5 天有效期
      mkTrade({ id: 'p1', side: 'buy', price: 10, shares: 100, status: 'pending', createdAt: now - 10 * 86_400_000 }),
    ], 10);
    expect(items.some(i => i.kind === 'rebuy')).toBe(true);
  });
});
