
import React, { useState, useMemo, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { RefreshCcw, BrainCircuit, Wallet, History, TrendingUp, TrendingDown, CheckCircle2, Download, Upload, FileJson, CloudUpload, CloudDownload, Settings, ArrowRight, ChevronDown, Plus, SquarePlus, Minus, X, AlertTriangle, Zap, Activity, BarChart3, Receipt, Percent, LayoutGrid, RefreshCw, Eye, EyeOff, Tags, FileText, Sheet, NotepadText, RotateCcw } from 'lucide-react';
import { InputGroup } from './components/InputGroup';
import { CostChart } from './components/CostChart';
import { TradeList } from './components/TradeList';
import { TradingPlanPanel } from './components/TradingPlanPanel';
import { CloudSettingsModal } from './components/CloudSettingsModal';
import { FxConverterCard } from './components/FxConverterCard';
import { PriceQuoteBlock } from './components/PriceQuoteBlock';
import { StockDividendPage } from './components/StockDividendPage';
import { PRIMARY_BTN_CLS } from './components/uiStyles';
import { analyzeTrade } from './services/geminiService';
import { saveToGist, loadFromGist, getCloudFilePresence, CLOUD_GOLD_FILENAME, CLOUD_STOCKS_FILENAME, CLOUD_FINANCIALS_FILENAME, CLOUD_FILE_NAMES, type CloudFileName } from './services/githubService';
import { getLedgerFromStore, saveLedgerToStore } from './services/stockLedgerStore';
import type { StockLedgerMap } from './services/stockLedgerStore';
import { clearAllCache } from './services/bollService';
import { clearCacheRecord } from './services/cacheService';
import { fetchLondonGoldUsdPerOz } from './services/londonGoldService';
import { calcPositionFromTrades } from './services/realizedPnl';
import { mergeCloudStocks, buildUploadStocks, stripStockPriceCache, splitFinancialsFromStocks, resolveMemoUpdatedAt, diffStockCloudSnapshots, diffGoldSnapshots, buildGoldFileFingerprint, buildStocksFileFingerprint, buildFinancialsFileFingerprint, diffFinancialsSnapshots, collectStockNamesFromSnapshot, normalizeFingerprint, mergeCloudSnapshotsWithDiscards, joinFinancialsToStocks } from './services/stockSync';
import type { CloudDiffItem, StocksFileStock, FinancialsIndex, DiffPathSeg, DiffDiscard } from './services/stockSync';
import { HoldingState, OrderState, SimulationResult, AIAnalysisState, TradeRecord, OrderType, GithubConfig, AppSettings, StockEntry, StockSettings, BacktestStrategyPreset, DEFAULT_TAG_PARAMS } from './types';
import { safeSetItem, freeCacheSpace } from './services/storageSafe';
import { useLongPress } from './hooks/useLongPress';

const APP_VERSION = 'v2.18.263';

// 确认浮窗里「一个云端文件」的对比行：
//   items      = 本地 vs 基线（上传时就是要上传的改动）
//   cloudItems = 云端 vs 基线（仅下载差异对比时）
interface CloudFileRow {
  file: CloudFileName;
  label: string;
  dirty: boolean;
  cloudDirty: boolean;
  firstTime: boolean;
  items: CloudDiffItem[] | null;
  cloudItems: CloudDiffItem[] | null;
}

// 下载前差异对比的结果：只读取云端快照用于对比，不改动本地数据
interface CloudDownloadDiff {
  rows: CloudFileRow[];
  /** 云端三文件的指纹（与上传侧同一构造口径），合并后用作新基线 */
  cloudFingerprints: Partial<Record<CloudFileName, string>>;
}

// 被点掉（丢弃）的一条差异：按数据定位指回原始快照位置
interface DiffDiscardEntry {
  side: 'local' | 'cloud';
  file: CloudFileName;
  paths: DiffPathSeg[][];
}

// 一条差异的稳定标识（同一位置的两条差异视为同一条）
function diffDiscardKey(side: 'local' | 'cloud', file: CloudFileName, paths: DiffPathSeg[][]): string {
  return `${side}|${file}|${JSON.stringify(paths)}`;
}

// 上传文件大小的展示格式（UTF-8 字节数 → B/KB/MB）
function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

// 空闲时执行：把"上传体积统计"这类较重的序列化工作从点击响应路径上摘出去，
// 让弹窗先出现，体积数字稍后填充，避免点击后卡顿。
function runWhenIdle(fn: () => void) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 800 });
  else setTimeout(fn, 0);
}

// 收集前端未捕获错误到 localStorage，便于排查偶现白屏（如交易挂单买入崩溃）
const ERRLOG_KEY = 'gold_trade_error_log';
function recordError(tag: string, err: unknown) {
  try {
    const msg = err instanceof Error ? `${err.message}\n${err.stack || ''}` : String(err);
    const entry = { t: Date.now(), tag, msg };
    const prev = JSON.parse(localStorage.getItem(ERRLOG_KEY) || '[]') as unknown[];
    prev.push(entry);
    safeSetItem(ERRLOG_KEY, JSON.stringify(prev.slice(-20)));
    // 同步推送一份到控制台与 sessionStorage（双保险）
    console.error('[CRASH]', tag, err);
    try { sessionStorage.setItem(ERRLOG_KEY, JSON.stringify(prev.slice(-20))); } catch { /* 忽略 */ }
  } catch { /* 日志本身失败则忽略 */ }
}
// 监听全局错误与未处理的 Promise 拒绝，避免异步崩溃也丢失线索
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => recordError('window.error', e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => recordError('unhandledrejection', (e as PromiseRejectionEvent).reason));
}

// 页面级错误边界：捕获渲染崩溃，记录日志并提供可复制的报错信息，避免整页白屏
class PageErrorBoundary extends React.Component<{ children: React.ReactNode }, { err: Error | null }> {
  state: { err: Error | null } = { err: null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidCatch(err: Error, info: React.ErrorInfo) {
    recordError('render', new Error(`${err.message}\n${info.componentStack || ''}`));
  }
  render() {
    if (this.state.err) {
      const text = `${this.state.err.message}\n${this.state.err.stack || ''}`;
      return (
        <div className="min-h-screen flex items-center justify-center bg-app-bg p-6">
          <div className="max-w-md w-full bg-app-input border border-brand-red/50 rounded-xl p-5">
            <div className="text-brand-red font-bold text-base mb-2">页面渲染出错</div>
            <pre className="bg-black/30 text-app-text text-[11px] whitespace-pre-wrap break-all rounded-lg p-3 mb-3 select-all">{text}</pre>
            <div className="flex gap-2">
              <button className="flex-1 py-2 rounded-lg bg-brand-red text-white text-sm font-semibold" onClick={() => location.reload()}>重新加载</button>
              <button className="flex-1 py-2 rounded-lg bg-app-border text-app-text text-sm font-semibold" onClick={async () => {
                try {
                  if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(text);
                  } else {
                    const ta = document.createElement('textarea');
                    ta.value = text;
                    ta.style.position = 'fixed'; ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                  }
                  alert('报错信息已复制');
                } catch { alert('复制失败，请手动选择报错文本复制'); }
              }}>复制报错</button>
              <button className="flex-1 py-2 rounded-lg bg-app-border text-app-text text-sm font-semibold" onClick={() => { freeCacheSpace(); setTimeout(() => location.reload(), 100); }}>清理缓存恢复</button>
            </div>
          </div>
        </div>
      );
    }
    return (this as any).props.children;
  }
}

// 标签调色板（与 TradeList 中保持一致），用于数据分析板块渲染标签彩块
const ANALYSIS_TAG_PALETTE = [
  { key: 'gray', bg: 'bg-gray-500/10', text: 'text-gray-500', border: 'border-gray-500/20' },
  { key: 'indigo', bg: 'bg-indigo-500/10', text: 'text-indigo-500', border: 'border-indigo-500/20' },
  { key: 'red', bg: 'bg-red-500/10', text: 'text-red-500', border: 'border-red-500/20' },
  { key: 'green', bg: 'bg-brand-green/10', text: 'text-brand-green', border: 'border-brand-green/20' },
  { key: 'yellow', bg: 'bg-[var(--soft-yellow-bg)]', text: 'text-brand-softYellow', border: 'border-[var(--soft-yellow-border)]' },
  { key: 'blue', bg: 'bg-blue-500/10', text: 'text-blue-500', border: 'border-blue-500/20' },
  { key: 'orange', bg: 'bg-orange-500/10', text: 'text-orange-500', border: 'border-orange-500/20' },
  { key: 'pink', bg: 'bg-pink-500/10', text: 'text-pink-500', border: 'border-pink-500/20' },
];
// 为给定标签推导其配色（与 TradeList 规则一致：预设标签有默认色，否则用 settings.tagColors 或灰色）
function analysisTagColorKey(tag: string, tagColors?: Record<string, string>): string {
  if (tagColors?.[tag]) return tagColors[tag];
  if (['预案', '等额', '等差', '极限'].includes(tag)) return 'indigo';
  if (tag === '分红') return 'red';
  return 'gray';
}
function analysisTagStyle(key: string) {
  return ANALYSIS_TAG_PALETTE.find(p => p.key === key) || ANALYSIS_TAG_PALETTE[0];
}
// 金额格式化：千分位，最多两位小数（整数时省略小数）
function fmtAmount(n: number) {
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}
// 克数格式化：最多两位小数，去除多余尾零
function fmtGrams(n: number) {
  return parseFloat(n.toFixed(2)).toString();
}

// 默认股票数据（分红值已于 2026-08-09 从同花顺 F10 分红融资校准：按分红所属年度汇总，含中期/特别分红）
function createDefaultStocks(): StockEntry[] {
  const stockData: Array<{ code: string; name: string; dividendByYear: Record<number, number> }> = [
    { code: '601318.SH', name: '中国平安', dividendByYear: { 2025: 2.7000, 2024: 2.5500, 2023: 2.4300, 2022: 2.4200, 2021: 2.3800, 2020: 2.2000, 2019: 2.0500, 2018: 1.9200, 2017: 1.5000, 2016: 0.7500, 2015: 0.5300, 2014: 0.7500, 2013: 0.6500, 2012: 0.4500, 2011: 0.4000, 2010: 0.5500, 2009: 0.4500, 2008: 0.2000, 2007: 0.7000, 2006: 0.2200 } },
    { code: '600036.SH', name: '招商银行', dividendByYear: { 2025: 2.0160, 2024: 2.0000, 2023: 1.9720, 2022: 1.7380, 2021: 1.5220, 2020: 1.2530, 2019: 1.2000, 2018: 0.9400, 2017: 0.8400, 2016: 0.7400, 2015: 0.6900, 2014: 0.6700, 2013: 0.6200, 2012: 0.6300, 2011: 0.4200, 2010: 0.2900, 2009: 0.2100, 2008: 0.1000, 2007: 0.2800, 2006: 0.3000, 2005: 0.0800, 2004: 0.1100, 2003: 0.0920, 2002: 0.1200 } },
    { code: '000333.SZ', name: '美的集团', dividendByYear: { 2025: 4.3000, 2024: 3.5000, 2023: 3.0000, 2022: 2.5000, 2021: 1.7009, 2020: 1.6006, 2019: 1.6000, 2018: 1.3040, 2017: 1.2000, 2016: 1.0000, 2015: 1.2000, 2014: 1.0000, 2013: 2.0000 } },
    { code: '600690.SH', name: '海尔智家', dividendByYear: { 2025: 1.1607, 2024: 0.9650, 2023: 0.8013, 2022: 0.5669, 2021: 0.4614, 2020: 0.3660, 2019: 0.3750, 2018: 0.3510, 2017: 0.3420, 2016: 0.2480, 2015: 0.2120, 2014: 0.4920, 2013: 0.4600, 2012: 0.3700, 2011: 0.1700, 2010: 0.1000, 2009: 0.3000, 2008: 0.1500, 2007: 0.2000, 2006: 0.1500, 2005: 0.1000, 2004: 0.3000, 2003: 0.0500, 2002: 0.3000, 2001: 0.3000, 2000: 0.2000, 1999: 0.2000, 1997: 0.4700, 1996: 0.4300, 1995: 0.1000, 1994: 0.3500 } },
    { code: '000858.SZ', name: '五粮液', dividendByYear: { 2025: 5.1577, 2024: 5.7450, 2023: 4.6700, 2022: 3.7820, 2021: 3.0230, 2020: 2.5800, 2019: 2.2000, 2018: 1.7000, 2017: 1.3000, 2016: 0.9000, 2015: 0.8000, 2014: 0.6000, 2013: 0.7000, 2012: 0.8000, 2011: 0.5000, 2010: 0.3000, 2009: 0.1500, 2008: 0.0500, 2006: 0.0600, 2005: 0.1000, 2003: 0.2000, 2001: 0.1250, 1998: 1.2500 } },
    { code: '000568.SZ', name: '泸州老窖', dividendByYear: { 2025: 5.7750, 2024: 5.9500, 2023: 5.4001, 2022: 4.2250, 2021: 3.2440, 2020: 2.0510, 2019: 1.5900, 2018: 1.5500, 2017: 1.2500, 2016: 0.9600, 2015: 0.8000, 2014: 0.8000, 2013: 1.2500, 2012: 1.8000, 2011: 1.4000, 2010: 1.0000, 2009: 0.7500, 2008: 0.6500, 2007: 0.5600, 2006: 0.3500, 2005: 0.0400, 2004: 0.0400, 2003: 0.0600, 2002: 0.1500, 2001: 0.2500, 1999: 0.4600, 1997: 0.3000, 1996: 0.5000, 1995: 0.6000, 1994: 0.8500 } },
    { code: '600887.SH', name: '伊利股份', dividendByYear: { 2025: 1.3800, 2024: 1.2200, 2023: 1.2000, 2022: 1.0400, 2021: 0.9600, 2020: 0.8200, 2019: 0.8100, 2018: 0.7000, 2017: 0.7000, 2016: 0.6000, 2015: 0.4500, 2014: 0.8000, 2013: 0.8000, 2012: 0.2800, 2011: 0.2500, 2006: 0.1000, 2005: 0.2600, 2004: 0.2500, 2003: 0.3300, 2002: 0.2000, 2001: 0.3600, 2000: 0.3500, 1999: 0.2800, 1998: 0.2600, 1997: 0.2500, 1996: 0.1250 } },
  ];
  
  return stockData.map((item, index) => {
    return {
      id: (index + 1).toString(),
      code: item.code,
      name: item.name,
      price: 0,
      changePercent: 0,
      high: 0,
      low: 0,
      dividendByYear: item.dividendByYear,
      dividendRate2025: 0,
      positionShares: 0,
      positionCost: 0,
      priceUpdatedAt: null,
    };
  });
}

export default function App() {
  // --- Theme State ---
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('gold_app_theme');
    if (saved === 'light') return 'light';
    return 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
    localStorage.setItem('gold_app_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => prev === 'dark' ? 'light' : 'dark');
  };

  // --- Page Switch State ---
  const [currentPage, setCurrentPage] = useState<'gold' | 'stocks'>(() => {
    const saved = localStorage.getItem('gold_current_page');
    return saved === 'stocks' ? 'stocks' : 'gold';
  });

  useEffect(() => {
    localStorage.setItem('gold_current_page', currentPage);
  }, [currentPage]);

  useEffect(() => {
    const base = currentPage === 'gold' ? '黄金' : '股息';
    document.title = import.meta.env.DEV ? `${base} (debug)` : base;
  }, [currentPage]);

  // 全局 wheel 截断：滚轮落在 fixed 弹窗/浮层上时，若弹窗内部没有能承接滚动的容器，
  // 一律 preventDefault，避免滚轮带动外层股票大列表/页面。原生 passive:false 保证生效。
  useEffect(() => {
    const onGlobalWheel = (e: WheelEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      const delta = e.deltaY;
      if (delta === 0) return;
      // 找目标最近的 fixed 祖先（弹窗/浮层根）
      let overlayRoot: HTMLElement | null = null;
      let node: HTMLElement | null = t;
      while (node && node !== document.documentElement) {
        if (getComputedStyle(node).position === 'fixed') { overlayRoot = node; break; }
        node = node.parentElement;
      }
      // 从目标向上收集可滚动容器（自身+祖先，仅真正有溢出内容的）
      const scrollers: HTMLElement[] = [];
      let el: HTMLElement | null = t;
      while (el && el !== document.documentElement) {
        const st = getComputedStyle(el);
        if (/auto|scroll|overlay/.test(st.overflowY) && el.scrollHeight > el.clientHeight) scrollers.push(el);
        el = el.parentElement;
      }
      // 能朝 delta 方向滚动的容器
      const canScroll = scrollers.find(s => delta > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 1 : s.scrollTop > 0);
      // 有可滚动容器 → 一律交给浏览器原生滚动（不论它属于弹窗还是页面），
      // 避免因光标落在不同控件上产生"这里能滚、那里滚不动"的差异；
      // 弹窗内外层滚动的串扰由全局 overscroll-behavior: contain 拦住。
      if (canScroll) return;
      // 无可滚动容器：光标在弹窗内时阻止背景滚动
      if (overlayRoot) e.preventDefault();
    };
    document.addEventListener('wheel', onGlobalWheel, { passive: false });
    return () => document.removeEventListener('wheel', onGlobalWheel);
  }, []);

  const togglePage = () => {
    setCurrentPage(prev => prev === 'gold' ? 'stocks' : 'gold');
  };

  // 标题长按切换页面（黄金页入口）：判定统一走 useLongPress（移动端不依赖 leave/cancel）
  const titleLongPress = useLongPress(() => togglePage());

  // 股票页右上角按钮排是否收起：状态放在 App，才能让展开态那一排里的「设置」按钮长按也收起整排（设备本地记忆）
  const [stockHeaderActionsCollapsed, setStockHeaderActionsCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem('stock_header_actions_collapsed') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('stock_header_actions_collapsed', stockHeaderActionsCollapsed ? '1' : '0'); } catch { /* ignore */ }
  }, [stockHeaderActionsCollapsed]);
  // 长按「设置」按钮：切换这一排按钮的展开/收起（点按仍是打开设置弹窗）
  const stockHeaderSettingsLongPress = useLongPress(() => setStockHeaderActionsCollapsed(v => !v));

  // --- Stock State ---
  const [stocks, setStocks] = useState<StockEntry[]>(() => {
    const saved = localStorage.getItem('stock_dividend_stocks');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((s: StockEntry) => {
            // 持仓只从交易记录重算，不再保留旧的手动填写成本
            const { shares, avgCost } = calcPositionFromTrades(s.stockTrades);
            // 兼容极老数据：曾用固定字段 dividend2024/2025 存两年派息，这里一次性迁移进 dividendByYear
            const legacy = s as StockEntry & { dividend2024?: number; dividend2025?: number };
            return {
              ...s,
              dividendByYear: s.dividendByYear && Object.keys(s.dividendByYear).length > 0
                ? s.dividendByYear
                : {
                    ...(legacy.dividend2024 ? { 2024: legacy.dividend2024 } : {}),
                    ...(legacy.dividend2025 ? { 2025: legacy.dividend2025 } : {}),
                  },
              selectedDividendYear: s.selectedDividendYear ?? 2025,
              positionShares: shares,
              positionCost: avgCost,
            };
          });
        }
      } catch {
        // fall through to default
      }
    }
    return createDefaultStocks();
  });

  // 本地全量流水账（IndexedDB）：每只股票的完整逐笔 + 墓碑（被软删记录的 id）。
  // 云端只同步每只票最新 20 条活记录；全量以本状态为准，供盈利统计与下载合并使用。
  const ledgerRef = useRef<StockLedgerMap>({});
  const [ledgerMap, setLedgerMap] = useState<StockLedgerMap>({});
  // 启动时从 IndexedDB 回填流水账，并把更全的记录合并回 stocks.stockTrades，同时重算持仓字段
  useEffect(() => {
    getLedgerFromStore().then(full => {
      ledgerRef.current = full;
      setLedgerMap(full);
      if (Object.keys(full).length === 0) return;
      setStocks(prev => prev.map(s => {
        const ent = full[s.id];
        if (!ent || !ent.trades || ent.trades.length === 0) return s;
        // 用更全的 IndexedDB 交易记录覆盖 stockTrades，并重算持仓（只看交易记录）
        const { shares, avgCost } = calcPositionFromTrades(ent.trades);
        return {
          ...s,
          stockTrades: ent.trades,
          positionShares: shares,
          positionCost: avgCost,
        };
      }));
    });
  }, []);

  // 更新某只股票的流水账（含墓碑），同步写 IndexedDB
  const updateLedgerMap = useCallback((updater: (prev: StockLedgerMap) => StockLedgerMap) => {
    const prev = ledgerRef.current;
    const next = updater(prev);
    ledgerRef.current = next;
    setLedgerMap(next);
    saveLedgerToStore(next);
  }, []);

  const [isAddingStock, setIsAddingStock] = useState(false);

  // --- State ---
  
  // 1. Trades History
  const [trades, setTrades] = useState<TradeRecord[]>(() => {
    const saved = localStorage.getItem('gold_trades_local');
    return saved ? JSON.parse(saved) : [];
  });
  
  const [isDragging, setIsDragging] = useState(false);
  
  // 2. Inputs Draft
  const [inputs, setInputs] = useState(() => {
    const saved = localStorage.getItem('gold_inputs_draft');
    return saved ? JSON.parse(saved) : { price: '', grams: '' };
  });

  // 3. Market Price
  const [marketPrice, setMarketPrice] = useState(() => {
    const saved = localStorage.getItem('gold_market_price');
    return saved || '';
  });

  // 4. Global App Settings (New)
  const [appSettings, setAppSettings] = useState<AppSettings>(() => {
    const saved = localStorage.getItem('gold_app_settings');
    const parsed = saved ? JSON.parse(saved) : {};
    return {
      priceStep: parsed.priceStep || 5,
      gramsStep: parsed.gramsStep || 1,
      tagColors: parsed.tagColors || {},
      touchMode: parsed.touchMode ?? true,
      priceDisplayMode: parsed.priceDisplayMode || 'both',
      totalCapital: parsed.totalCapital || 0,
      visibleColumns: parsed.visibleColumns,
      buyTaxFee: parsed.buyTaxFee ?? 5,
      sellTaxFee: parsed.sellTaxFee ?? 5,
      apiSource: parsed.apiSource,
      cacheTTLMinutes: parsed.cacheTTLMinutes,
      bollCacheTTLMinutes: parsed.bollCacheTTLMinutes,
      dividendYearRight: parsed.dividendYearRight ?? 2025,
      dividendYearLeft: parsed.dividendYearLeft ?? (parsed.dividendYearRight ? parsed.dividendYearRight - 1 : 2024),
      manualFxRate: parsed.manualFxRate || 0,
    };
  });

  // --- FX Rate (人民币/美元) 换算 ---
  const FX_CACHE_KEY = 'gold_fx_rate';
  const FX_TIME_KEY = 'gold_fx_rate_time';
  const FX_CACHE_TTL = 10 * 60 * 1000; // 汇率缓存 10 分钟
  const OZ_PER_GRAM = 31.1035; // 1 盎司 = 31.1035 克

  const [fxRate, setFxRate] = useState<number>(() => parseFloat(localStorage.getItem(FX_CACHE_KEY) || '0') || 0);
  const [fxRateTime, setFxRateTime] = useState<number>(() => parseInt(localStorage.getItem(FX_TIME_KEY) || '0', 10) || 0);
  const [showFxModal, setShowFxModal] = useState(false);
  const [fxLoading, setFxLoading] = useState(false);
  const [fxError, setFxError] = useState<string | null>(null);
  // 参考市价旁「拉取伦敦金价」的加载与错误状态
  const [goldPriceLoading, setGoldPriceLoading] = useState(false);
  const [goldPriceError, setGoldPriceError] = useState<string | null>(null);

  // 实际生效汇率：实时 > 缓存 > 手动设置
  const effectiveFxRate = fxRate > 0 ? fxRate : (appSettings.manualFxRate && appSettings.manualFxRate > 0 ? appSettings.manualFxRate : 0);

  const fetchFxRate = async () => {
    // 缓存仍有效则直接复用，避免重复请求
    if (fxRate > 0 && Date.now() - fxRateTime < FX_CACHE_TTL) return fxRate;
    setFxLoading(true);
    setFxError(null);
    try {
      const res = await fetch('https://qt.gtimg.cn/q=whUSDCNY');
      const buffer = await res.arrayBuffer();
      const text = new TextDecoder('gb18030').decode(buffer);
      const match = text.match(/v_whUSDCNY="([^"]+)"/);
      const rate = match && match[1] ? parseFloat(match[1].split('~')[3]) : 0;
      if (rate > 0) {
        setFxRate(rate);
        setFxRateTime(Date.now());
        localStorage.setItem(FX_CACHE_KEY, String(rate));
        localStorage.setItem(FX_TIME_KEY, String(Date.now()));
        return rate;
      }
      throw new Error('汇率解析失败');
    } catch {
      if (fxRate <= 0 && appSettings.manualFxRate && appSettings.manualFxRate > 0) {
        setFxError('实时汇率获取失败，已使用手动汇率');
        return appSettings.manualFxRate;
      }
      setFxError(fxRate > 0 ? '实时汇率获取失败，已使用缓存汇率' : '实时汇率获取失败');
      return fxRate;
    } finally {
      setFxLoading(false);
    }
  };

  const openFxModal = () => {
    setShowFxModal(true);
    if (Date.now() - fxRateTime >= FX_CACHE_TTL) fetchFxRate();
  };

  const [aiState, setAiState] = useState<AIAnalysisState>({
    loading: false,
    result: null,
    error: null
  });

  // Github Cloud Config State
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // 股息率弹窗「鼠标悬浮显示」开关：设备本地持久化即可，不进入 stockSettings、不上传云端
  const [divRateHoverEnabled, setDivRateHoverEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('divRateHoverEnabled') === '1'; } catch { return false; }
  });
  const changeDivRateHoverEnabled = (v: boolean) => {
    setDivRateHoverEnabled(v);
    try { localStorage.setItem('divRateHoverEnabled', v ? '1' : '0'); } catch { /* 忽略 */ }
  };
  // 移动端弹窗背景遮罩开关：设备本地持久化，不进入 stockSettings、不上传云端
  const [popupBackdropEnabled, setPopupBackdropEnabled] = useState<boolean>(() => {
    try { return localStorage.getItem('popupBackdropEnabled') === '1'; } catch { return false; }
  });
  const changePopupBackdropEnabled = (v: boolean) => {
    setPopupBackdropEnabled(v);
    try { localStorage.setItem('popupBackdropEnabled', v ? '1' : '0'); } catch { /* 忽略 */ }
  };
  const [settingsDefaultTab, setSettingsDefaultTab] = useState<'general' | 'cloud'>('general');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  
  // Localized Cloud Confirmation Popover State
  const [cloudConfirm, setCloudConfirm] = useState<'upload' | 'download' | null>(null);
  // 本次将上传的「每个文件」大小（UTF-8 字节数）；null = 未计算/非上传场景
  const [cloudFileSizes, setCloudFileSizes] = useState<Partial<Record<CloudFileName, number>> | null>(null);
  // 下载前「差异对比」结果：云端快照与本页文件相对基线的差异（不落地、不覆盖本地）
  const [cloudDownloadDiff, setCloudDownloadDiff] = useState<CloudDownloadDiff | null>(null);
  // 差异面板里被点掉（丢弃）的条目：默认全部保留，点删除后该条回退到基线值
  const [diffDiscards, setDiffDiscards] = useState<DiffDiscardEntry[]>([]);
  const [isDiffLoading, setIsDiffLoading] = useState(false);

  // 股息页同步确认浮窗的智能定位：记录被点击的按钮，箭头始终指向它
  const stockActionWrapperRef = useRef<HTMLDivElement>(null);
  const stockActionPopRef = useRef<HTMLDivElement>(null);
  const cloudAnchorRef = useRef<HTMLElement | null>(null);
  const [popoverLeft, setPopoverLeft] = useState<number | null>(null);
  const [popoverTop, setPopoverTop] = useState<number | null>(null);
  const [arrowLeft, setArrowLeft] = useState<number | null>(null);

  // ===== 确认浮窗的"悬停触发"（与列表页单元格浮窗同一套交互）=====
  // 悬停意图(hover intent)：移入按钮后延迟 HOVER_OPEN_DELAY 才弹出，避免只是划过就闪窗
  // 悬停宽限(close grace)：移出按钮/浮窗后延迟 HOVER_CLOSE_DELAY 才关闭，期间移进浮窗即取消 → 能跨过空隙进弹窗操作
  // 临时固定：点击按钮打开时置为"固定"态（只由点外部/取消/执行动作关闭），悬停打开的为"临时"态（移出即收）
  const HOVER_OPEN_DELAY = 200;
  const HOVER_CLOSE_DELAY = 200;
  const hoverOpenTimerRef = useRef<number | undefined>(undefined);
  const hoverCloseTimerRef = useRef<number | undefined>(undefined);
  const cloudConfirmPinnedRef = useRef(false);
  const cloudConfirmRef = useRef<HTMLDivElement>(null);

  const cancelHoverOpen = () => {
    if (hoverOpenTimerRef.current !== undefined) {
      clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = undefined;
    }
  };
  const cancelHoverClose = () => {
    if (hoverCloseTimerRef.current !== undefined) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = undefined;
    }
  };
  // 统一关闭入口：清空弹窗状态、解除固定、清掉两个悬停定时器
  const closeCloudConfirm = () => {
    cancelHoverOpen();
    cancelHoverClose();
    cloudConfirmPinnedRef.current = false;
    setCloudConfirm(null);
    setCloudFileSizes(null);
    setCloudDownloadDiff(null);
    setDiffDiscards([]);
  };

  // 统一计算弹窗在视口中的位置（position: fixed，坐标即视口坐标，与 wrapper 的相对定位无关，
  // 从根本上杜绝"相对坐标随布局/滚动条变化而二次偏移"的位移）。
  // popW/popH 为已知（或估算）的弹窗尺寸；点击打开时用写死值，resize/scroll 重算时用实测值，两者一致则无位移。
  const computePopoverPos = (popW: number, popH: number) => {
    const rect = cloudAnchorRef.current?.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 12;
    const width = Math.min(popW, vw - 24);
    const anchorX = rect ? rect.left + rect.width / 2 : vw / 2;
    const leftVp = Math.max(12, Math.min(anchorX - width / 2, vw - width - 12));
    const arrow = Math.max(18, Math.min(anchorX - leftVp, width - 18));
    // 默认放按钮下方 gap；下方放不下且上方也有空间时翻到上方
    let top: number;
    if (rect) {
      const below = rect.bottom + gap;
      const above = rect.top - gap - popH;
      top = below + popH <= vh - 8 ? below : (above >= 8 ? above : below);
    } else {
      top = vh / 2;
    }
    return { left: leftVp, top, arrow };
  };

  const snapPopoverToAnchor = (popW: number, popH: number) => {
    const { left, top, arrow } = computePopoverPos(popW, popH);
    setPopoverLeft(left);
    setPopoverTop(top);
    setArrowLeft(arrow);
  };

  // 首次位置由点击时的 snapPopoverToAnchor 决定（写死尺寸），此 effect 只负责
  // resize/scroll 后的重定位，不再在挂载时用实测尺寸覆盖首帧值 → 不会产生可见位移。
  useLayoutEffect(() => {
    if (!cloudConfirm) {
      setPopoverLeft(null);
      setPopoverTop(null);
      setArrowLeft(null);
      return;
    }
    const calc = () => {
      const pop = stockActionPopRef.current;
      if (!pop) return;
      const { left, top, arrow } = computePopoverPos(pop.offsetWidth, pop.offsetHeight);
      setPopoverLeft(left);
      setPopoverTop(top);
      setArrowLeft(arrow);
    };
    window.addEventListener('resize', calc);
    window.addEventListener('scroll', calc, true);
    return () => {
      window.removeEventListener('resize', calc);
      window.removeEventListener('scroll', calc, true);
    };
  }, [cloudConfirm]);

  // 点击弹窗与触发按钮之外的任意位置 → 直接关闭确认弹窗（用捕获阶段，避免被内部元素阻止冒泡）
  useEffect(() => {
    if (!cloudConfirm) return;
    const onDown = (e: MouseEvent) => {
      const pop = cloudConfirmRef.current; // 当前渲染的确认浮窗（两页共用一个 ref）
      const anchor = cloudAnchorRef.current;
      const target = e.target as Node | null;
      if (target && pop && pop.contains(target)) return;
      if (target && anchor && anchor.contains(target)) return; // 触发按钮交给它自己的点击逻辑（重新打开）
      closeCloudConfirm();
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [cloudConfirm]);

  const [githubConfig, setGithubConfig] = useState<GithubConfig>(() => {
    const saved = localStorage.getItem('gold_github_config');
    return saved ? JSON.parse(saved) : { token: '', gistId: '' };
  });

  // Stock Settings
  const [stockSettings, setStockSettings] = useState<StockSettings>(() => {
    const migrateCols = (cols: string[]) => cols.map(c =>
      c === 'dividend2024' ? 'dividendLeft' :
      c === 'dividend2025' ? 'dividendRight' :
      c === 'dividendRate2025' ? 'dividendRate' : c
    );
    const defaultCols = ['code', 'name', 'price', 'changePercent', 'high', 'low', 'dividendLeft', 'dividendRight', 'dividendRate', 'dividendRates'];
    try {
      const saved = localStorage.getItem('stock_dividend_settings');
      const parsed = saved ? JSON.parse(saved) : {};
      return {
        visibleColumns: parsed.visibleColumns ? migrateCols(parsed.visibleColumns) : defaultCols,
        dividendRateColumns: parsed.dividendRateColumns || ['3%', '3.5%', '4%', '4.5%', '5%', '5.5%', '6%', '6.5%', '7%'],
        dividendRateColorRanges: parsed.dividendRateColorRanges || [
          { min: 0, max: 4.5, color: 'red' },
          { min: 4.5, max: 5.5, color: 'yellow' },
          { min: 5.5, max: 100, color: 'green' }
        ],
        tagColors: parsed.tagColors || {},
        sortMode: parsed.sortMode || 'default',
        maxWidth: parsed.maxWidth || 942,
        memo: parsed.memo || '',
        memoUpdatedAt: parsed.memoUpdatedAt || 0,
        stockTotalCapital: parsed.stockTotalCapital ?? parsed.dividendTotalCapital,
        autoRefreshInterval: parsed.autoRefreshInterval ?? 60,
        bollRequestInterval: parsed.bollRequestInterval ?? 1000,
        tickerUpThreshold: parsed.tickerUpThreshold ?? 3,
        tickerDownThreshold: parsed.tickerDownThreshold ?? 3,
        tickerMaxPerStock: parsed.tickerMaxPerStock ?? 3,
        pendingNearMatchPct: parsed.pendingNearMatchPct ?? 0.3,
        tickerMinProfit: parsed.tickerMinProfit ?? 150,
        tagParams: parsed.tagParams || DEFAULT_TAG_PARAMS,
        customTags: parsed.customTags || []
      };
    } catch {
      return {
        visibleColumns: defaultCols,
        dividendRateColumns: ['3%', '3.5%', '4%', '4.5%', '5%', '5.5%', '6%', '6.5%', '7%'],
        dividendRateColorRanges: [
          { min: 0, max: 4.5, color: 'red' },
          { min: 4.5, max: 5.5, color: 'yellow' },
          { min: 5.5, max: 100, color: 'green' }
        ],
        tagColors: {},
        sortMode: 'default',
        maxWidth: 942,
        memo: '',
        memoUpdatedAt: 0,
        autoRefreshInterval: 60,
        bollRequestInterval: 1000,
        tickerUpThreshold: 3,
        tickerDownThreshold: 3,
        tickerMaxPerStock: 3,
        pendingNearMatchPct: 0.3,
        tickerMinProfit: 150,
        tagParams: DEFAULT_TAG_PARAMS,
        customTags: []
      };
    }
  });

  useEffect(() => {
    localStorage.setItem('stock_dividend_settings', JSON.stringify(stockSettings));
  }, [stockSettings]);

  // 一次性迁移：股票页总资金原本存在全局设置（gold.json），改到 stockSettings（stocks.json）后才随云端同步
  useEffect(() => {
    if (stockSettings.stockTotalCapital != null) return;
    let legacy = 0;
    try {
      const raw = localStorage.getItem('gold_app_settings');
      legacy = raw ? (JSON.parse(raw).dividendTotalCapital || 0) : 0;
    } catch { legacy = 0; }
    if (legacy > 0) setStockSettings(prev => ({ ...prev, stockTotalCapital: legacy }));
  }, [stockSettings.stockTotalCapital]);

  // 备忘录最近一次成功上传/下载的文字基线，用于判断是否有未同步的改动
  const [memoBaseline, setMemoBaseline] = useState<string>(() => stockSettings.memo || '');
  // 备忘录最近一次成功上传/下载的时间戳基线：内容删回基线时恢复该值，使指纹回到基线、不算差异
  const [memoUpdatedAtBaseline, setMemoUpdatedAtBaseline] = useState<number>(
    () => stockSettings.memoUpdatedAt ?? 0,
  );

  // 策略组模板（backtestStrategyPresets）存于 localStorage，每次增删改由 BacktestModal 回调令版本号自增，
  // 从而让下面的指纹随策略组变化而重算
  const [backtestPresetsVersion, setBacktestPresetsVersion] = useState(0);
  const bumpBacktestPresets = useCallback(() => setBacktestPresetsVersion(v => v + 1), []);

  // 读取策略组模板（存于 localStorage，非 React state），参与云端指纹计算
  const presetsFromStorage = useCallback((): BacktestStrategyPreset[] => {
    try {
      const raw = localStorage.getItem('bt_strategy_presets');
      if (raw) return JSON.parse(raw);
    } catch { /* 忽略解析异常 */ }
    return [];
  }, []);

  // 三个云端文件各自的基线指纹；null = 尚未同步（首次使用需先上传建备份）。
  interface CloudFileBaselines { gold: string | null; stocks: string | null; financials: string | null; }
  const [cloudFileBaselines, setCloudFileBaselines] = useState<CloudFileBaselines>(() => {
    const empty: CloudFileBaselines = { gold: null, stocks: null, financials: null };
    try {
      const raw = localStorage.getItem('stock_cloud_file_baselines');
      if (raw) {
        const o = JSON.parse(raw);
        // 历史基线按当前语义归一化（丢弃空值字段），避免旧版序列化差异被误判成"有改动"
        return {
          gold: normalizeFingerprint(o.gold ?? null),
          stocks: normalizeFingerprint(o.stocks ?? null),
          financials: normalizeFingerprint(o.financials ?? null),
        };
      }
    } catch { /* 忽略解析异常 */ }
    return empty;
  });

  // 三个文件的当前指纹，随数据变化自动重算
  const goldFileFingerprint = useMemo(
    () => buildGoldFileFingerprint({ trades, settings: appSettings }),
    [trades, appSettings],
  );
  const stocksFileFingerprint = useMemo(
    () => buildStocksFileFingerprint({ stocks, stockSettings, backtestStrategyPresets: presetsFromStorage() }),
    [stocks, stockSettings, backtestPresetsVersion, presetsFromStorage],
  );
  const financialsFileFingerprint = useMemo(() => buildFinancialsFileFingerprint(stocks), [stocks]);

  // 各文件是否有未同步改动（基线缺失视作有改动，便于首次上传建备份）
  const goldFileDirty = cloudFileBaselines.gold === null || cloudFileBaselines.gold !== goldFileFingerprint;
  const stocksFileDirty = cloudFileBaselines.stocks === null || cloudFileBaselines.stocks !== stocksFileFingerprint;
  const financialsFileDirty = cloudFileBaselines.financials === null || cloudFileBaselines.financials !== financialsFileFingerprint;
  // 铁律：股票/股息页的上传按钮只由「股票 + 分红」两文件决定，黄金的改动绝不影响本页按钮
  const stockCloudDirty = stocksFileDirty || financialsFileDirty;

  // stocks.json 的逐字段差异（复用原引擎）；null = 无基线
  const stocksFileDiffItems = useMemo<CloudDiffItem[] | null>(() => {
    if (cloudFileBaselines.stocks === null) return null;
    if (cloudFileBaselines.stocks === stocksFileFingerprint) return [];
    return diffStockCloudSnapshots(cloudFileBaselines.stocks, stocksFileFingerprint);
  }, [cloudFileBaselines.stocks, stocksFileFingerprint]);

  // gold.json 的逐字段差异（交易记录 + 全局设置）
  const goldFileDiffItems = useMemo<CloudDiffItem[] | null>(() => {
    if (cloudFileBaselines.gold === null) return null;
    if (cloudFileBaselines.gold === goldFileFingerprint) return [];
    return diffGoldSnapshots(cloudFileBaselines.gold, goldFileFingerprint);
  }, [cloudFileBaselines.gold, goldFileFingerprint]);

  // financials.json 的差异明细：按「股票 → 年份区间 → 变化项」转成 CloudDiffItem，
  // 区分新增/删除/更新；连续年份且变化项相同的合并成 1999-2008 这样的区间。
  // 抽成函数以便「下载前差异对比」用同一套渲染口径对比云端快照（namesSource 用于云端股票名称）。
  const buildFinancialsDiffItems = useCallback((currentFingerprint: string, namesSource?: Record<string, string>): CloudDiffItem[] => {
    const d = diffFinancialsSnapshots(cloudFileBaselines.financials, currentFingerprint);
    if (!d || d.stocks.length === 0) return [];
    // 分红文件不含股票名称：优先取当前本地股票，取不到（如股票已被删除）再回退到上次同步的股票基线
    const names: Record<string, string> = namesSource ?? {
      ...collectStockNamesFromSnapshot(cloudFileBaselines.stocks),
      ...Object.fromEntries(
        stocks
          .filter(s => s.nickname || s.name)
          .map(s => [s.code, (s.nickname || s.name) as string]),
      ),
    };
    const stockLabel = (code: string) => {
      const name = names[code];
      return name && name !== code ? `${name}(${code})` : code;
    };
    const FIELD_LABELS: Record<string, string> = { dividend: '每股派息', dividendTotal: '分红总额', netProfit: '归母净利润' };
    const FIELD_KEYS: Record<string, string> = { dividend: 'dividendByYear', dividendTotal: 'dividendTotalByYear', netProfit: 'parentNetProfitByYear' };
    const KIND_LABELS: Record<string, string> = { add: '新增', remove: '删除', change: '更新' };
    // 年份区间全部展示（不做折叠），弹窗内部可滚动；每段年份都带上可回退的数据定位
    return d.stocks.map((st) => {
      const children: CloudDiffItem[] = st.groups.map((g) => {
        const range = g.startYear === g.endYear ? `${g.startYear}` : `${g.startYear}-${g.endYear}`;
        // 年份段的类型与股票整体类型一致时省略前缀，避免「删除」下面每行再写一遍删除
        const kindPrefix = g.kind !== st.kind ? `${KIND_LABELS[g.kind]} ` : '';
        const paths: DiffPathSeg[][] = [];
        for (let y = g.startYear; y <= g.endYear; y++) {
          for (const f of g.fields) paths.push(['financials', st.code, FIELD_KEYS[f], String(y)]);
        }
        return {
          kind: g.kind,
          unit: true,
          text: `${kindPrefix}${range} 年：${g.fields.map(f => FIELD_LABELS[f]).join('、')}`,
          paths,
        };
      });
      // 公告链接不按年份归类，单独一行
      if (st.linkChanged) children.push({ kind: 'change', unit: true, text: '公告链接：更新', paths: [['financials', st.code, 'link']] });
      return { kind: st.kind, unit: true, text: `${KIND_LABELS[st.kind]}「${stockLabel(st.code)}」`, paths: [['financials', st.code]], children };
    });
  }, [cloudFileBaselines.financials, cloudFileBaselines.stocks, stocks]);

  const financialsDiffItems = useMemo<CloudDiffItem[] | null>(() => {
    if (cloudFileBaselines.financials === null) return null;
    if (cloudFileBaselines.financials === financialsFileFingerprint) return [];
    return buildFinancialsDiffItems(financialsFileFingerprint);
  }, [cloudFileBaselines.financials, financialsFileFingerprint, buildFinancialsDiffItems]);

  // 当前各文件是否脏（供体积估算与按文件上传共用）
  const cloudDirtyByFile = useMemo<Record<CloudFileName, boolean>>(() => ({
    [CLOUD_GOLD_FILENAME]: goldFileDirty,
    [CLOUD_STOCKS_FILENAME]: stocksFileDirty,
    [CLOUD_FINANCIALS_FILENAME]: financialsFileDirty,
  }), [goldFileDirty, stocksFileDirty, financialsFileDirty]);

  // 确认上传浮窗按文件展示差异：只展示「当前页」归属的文件（铁律：本页看不到、也碰不到对方文件）。
  // 黄金页 → 黄金；股息（股票）页 → 股票 + 分红。
  const cloudFileRows = useMemo<CloudFileRow[]>(() => (
    currentPage === 'gold'
      ? [{ file: CLOUD_GOLD_FILENAME, label: '黄金', dirty: goldFileDirty, cloudDirty: false, firstTime: cloudFileBaselines.gold === null, items: goldFileDiffItems, cloudItems: null }]
      : [
          { file: CLOUD_STOCKS_FILENAME, label: '股票', dirty: stocksFileDirty, cloudDirty: false, firstTime: cloudFileBaselines.stocks === null, items: stocksFileDiffItems, cloudItems: null },
          { file: CLOUD_FINANCIALS_FILENAME, label: '分红', dirty: financialsFileDirty, cloudDirty: false, firstTime: cloudFileBaselines.financials === null, items: financialsDiffItems, cloudItems: null },
        ]
  ), [currentPage, goldFileDirty, stocksFileDirty, financialsFileDirty, cloudFileBaselines.gold, cloudFileBaselines.stocks, cloudFileBaselines.financials, goldFileDiffItems, stocksFileDiffItems, financialsDiffItems]);

  // 持久化基线：跨刷新保持"无改动则隐藏上传按钮"
  useEffect(() => {
    localStorage.setItem('stock_cloud_file_baselines', JSON.stringify(cloudFileBaselines));
    localStorage.removeItem('stock_cloud_baseline'); // 旧版单基线不再使用，清理残留
  }, [cloudFileBaselines]);

  const resetStockData = () => {
    setStocks(createDefaultStocks());
    setStockSettings({
      tagColors: {},
      visibleColumns: ['code', 'name', 'price', 'changePercent', 'high', 'low', 'dividendLeft', 'dividendRight', 'dividendRate', 'dividendRates'],
      dividendRateColumns: ['3%', '3.5%', '4%', '4.5%', '5%', '5.5%', '6%', '6.5%', '7%'],
      dividendRateColorRanges: [
        { min: 0, max: 4.5, color: 'red' },
        { min: 4.5, max: 5.5, color: 'yellow' },
        { min: 5.5, max: 100, color: 'green' }
      ],
      tagParams: DEFAULT_TAG_PARAMS
    });
    // 同步清空本地流水账（IndexedDB）：否则刷新时启动回填会从流水账读到旧交易记录，把"重置数据"打回原形
    ledgerRef.current = {};
    setLedgerMap({});
    saveLedgerToStore({});
    clearAllCache();
    clearCacheRecord('sina');
    clearCacheRecord('tencent');
  };

  const handleSortModeChange = (mode: 'default' | 'dividendRate' | 'tag' | 'daily' | 'weekly' | 'monthly' | 'changePercent' | 'costPct' | 'tradePct' | 'positionAmount') => {
    setStockSettings(prev => ({ ...prev, sortMode: mode }));
  };

  // Modal States
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportFileName, setExportFileName] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [stockResetSignal, setStockResetSignal] = useState(0);
  const [showStockAccountPage, setShowStockAccountPage] = useState(false);
  const [showMemoModal, setShowMemoModal] = useState(false);
  const [showRequestStats, setShowRequestStats] = useState(() => {
    try {
      const saved = localStorage.getItem('gold_show_request_stats');
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });
  const [isEditingCapital, setIsEditingCapital] = useState(false);

  useEffect(() => {
    localStorage.setItem('gold_show_request_stats', JSON.stringify(showRequestStats));
  }, [showRequestStats]);

  // 5. Preview Type
  const [previewType, setPreviewType] = useState<OrderType>(() => {
    const saved = localStorage.getItem('gold_preview_type');
    return (saved === 'SELL') ? 'SELL' : 'BUY';
  });
  
  const [activeSimPanel, setActiveSimPanel] = useState<'manual' | 'plan' | 'none'>('manual');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const gramsInputRef = useRef<HTMLInputElement>(null);

  const [dividendRate, setDividendRate] = useState(() => {
    const saved = localStorage.getItem('gold_dividend_rate');
    return saved || '0';
  }); // 年收益率（百分比）
  const [dividendPeriod, setDividendPeriod] = useState(() => {
    const saved = localStorage.getItem('gold_dividend_period');
    return saved || '12';
  }); // 分红周期（月）

  // --- Refs for Event Listeners (Prevent Stale Closures in Touch/Wheel Handlers) ---
  const marketPriceValueRef = useRef(marketPrice);
  useEffect(() => {
    marketPriceValueRef.current = marketPrice;
  }, [marketPrice]);


  // --- Effects: Auto-save locally ---
  
  useEffect(() => {
    localStorage.setItem('gold_trades_local', JSON.stringify(trades));
  }, [trades]);

  useEffect(() => {
    localStorage.setItem('gold_inputs_draft', JSON.stringify(inputs));
  }, [inputs]);

  useEffect(() => {
    localStorage.setItem('gold_dividend_rate', dividendRate);
  }, [dividendRate]);

  useEffect(() => {
    localStorage.setItem('gold_dividend_period', dividendPeriod);
  }, [dividendPeriod]);

  useEffect(() => {
    localStorage.setItem('gold_market_price', marketPrice);
  }, [marketPrice]);

  useEffect(() => {
    localStorage.setItem('gold_preview_type', previewType);
  }, [previewType]);

  useEffect(() => {
    localStorage.setItem('gold_app_settings', JSON.stringify(appSettings));
  }, [appSettings]);


  // --- Position Calculation ---
  const currentPosition: HoldingState = useMemo(() => {
    let grams = 0;
    let totalCost = 0;
    let realizedPnL = 0;

    trades.forEach(t => {
      if (t.isDisabled) return;
      if (t.type === 'DIVIDEND') {
        realizedPnL += t.dividendAmount || 0;
        return;
      }
      const tradeValue = t.grams * t.price;
      if (t.type === 'BUY') {
        grams += t.grams;
        totalCost += tradeValue;
      } else {
        const currentAvg = grams > 0 ? totalCost / grams : 0;
        const costBasis = t.grams * currentAvg;
        grams = Math.max(0, grams - t.grams);
        totalCost -= costBasis; 
        realizedPnL += (tradeValue - costBasis);
      }
    });

    if (grams < 0.0001) { grams = 0; totalCost = 0; }
    const avgCost = grams > 0 ? totalCost / grams : 0;
    const breakEvenPrice = grams > 0 ? Math.max(0, (totalCost - realizedPnL) / grams) : 0;
    return { grams, avgCost, totalCost, realizedPnL, breakEvenPrice };
  }, [trades]);

  const availableFunds = Math.max(0, (appSettings.totalCapital || 0) - currentPosition.totalCost);

  const floatingPnL = useMemo(() => {
    const market = parseFloat(marketPrice) || 0;
    if (market <= 0 || currentPosition.grams <= 0) return 0;
    return (market - currentPosition.avgCost) * currentPosition.grams;
  }, [marketPrice, currentPosition]);

  // 税费统计（不纳入盈亏计算，仅作为独立参考）
  const taxFeeStats = useMemo(() => {
    let buyCount = 0;
    let sellCount = 0;
    trades.forEach(t => {
      if (t.isDisabled) return;
      if (t.type === 'BUY') buyCount++;
      else sellCount++;
    });
    const buyTaxFeeTotal = buyCount * (appSettings.buyTaxFee || 5);
    const sellTaxFeeTotal = sellCount * (appSettings.sellTaxFee || 5);
    return {
      buyCount,
      sellCount,
      buyTaxFeeTotal,
      sellTaxFeeTotal,
      totalTaxFee: buyTaxFeeTotal + sellTaxFeeTotal
    };
  }, [trades, appSettings.buyTaxFee, appSettings.sellTaxFee]);

  // 收益率统计（依赖总资金）
  const returnRateStats = useMemo(() => {
    const totalCapital = appSettings.totalCapital || 0;
    if (totalCapital <= 0) {
      return {
        floatingReturnRate: null,
        realizedReturnRate: null,
        totalReturnRate: null
      };
    }
    const floatingReturnRate = (floatingPnL / totalCapital) * 100;
    const realizedReturnRate = (currentPosition.realizedPnL / totalCapital) * 100;
    const totalReturnRate = ((floatingPnL + currentPosition.realizedPnL) / totalCapital) * 100;
    return {
      floatingReturnRate,
      realizedReturnRate,
      totalReturnRate
    };
  }, [floatingPnL, currentPosition.realizedPnL, appSettings.totalCapital]);

  // ---------- 标签统计 ----------
  // 已有标签列表（去重、排序）
  const availableTagOptions = useMemo(() => {
    const tags = new Set<string>();
    trades.forEach(t => { if (t.tag && t.tag.trim()) tags.add(t.tag.trim()); });
    return Array.from(tags).sort();
  }, [trades]);

  const [selectedAnalysisTags, setSelectedAnalysisTags] = useState<string[]>([]);

  const toggleAnalysisTag = (tag: string) => {
    setSelectedAnalysisTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
  };

  // 选中标签范围内的成交收益统计：买入/卖出总额相减
  const tagStats = useMemo(() => {
    const agg = selectedAnalysisTags.reduce<Record<string, { buyAmount: number; buyCount: number; buyGrams: number; sellAmount: number; sellCount: number; sellGrams: number }>>((acc, tag) => {
      acc[tag] = { buyAmount: 0, buyCount: 0, buyGrams: 0, sellAmount: 0, sellCount: 0, sellGrams: 0 };
      return acc;
    }, {});

    let totalBuyAmount = 0;
    let totalSellAmount = 0;
    let totalBuyGrams = 0;
    let totalSellGrams = 0;

    trades.forEach(t => {
      if (t.isDisabled || !t.tag || !selectedAnalysisTags.includes(t.tag.trim())) return;
      if (t.type === 'DIVIDEND') return; // 分红不计入买卖金额
      const amount = t.price * t.grams;
      const bucket = agg[t.tag.trim()];
      if (t.type === 'BUY') {
        bucket.buyAmount += amount;
        bucket.buyCount++;
        bucket.buyGrams += t.grams;
        totalBuyAmount += amount;
        totalBuyGrams += t.grams;
      } else if (t.type === 'SELL') {
        bucket.sellAmount += amount;
        bucket.sellCount++;
        bucket.sellGrams += t.grams;
        totalSellAmount += amount;
        totalSellGrams += t.grams;
      }
    });

    return { agg, totalBuyAmount, totalSellAmount, totalBuyGrams, totalSellGrams, profit: totalSellAmount - totalBuyAmount, perGramProfit: totalSellGrams > 0 ? (totalSellAmount - totalBuyAmount) / totalSellGrams : null };
  }, [trades, selectedAnalysisTags]);

  // --- Handlers ---
  const handleInputChange = (field: keyof typeof inputs, value: string) => {
    if (!/^\d*\.?\d*$/.test(value)) return;
    
    let processedValue = value;
    const numVal = parseFloat(value) || 0;

    if (field === 'grams' && previewType === 'SELL') {
      if (numVal > currentPosition.grams) {
        processedValue = currentPosition.grams.toString();
      }
    }

    if (previewType === 'BUY' && field === 'grams') {
      if (value.includes('.')) {
        processedValue = value.split('.')[0];
      }
    }

    if (previewType === 'BUY' && appSettings.totalCapital && appSettings.totalCapital > 0) {
      const availableCapital = appSettings.totalCapital - currentPosition.totalCost;
      const otherField = field === 'grams' ? 'price' : 'grams';
      // Use the current input state for the other field
      const otherVal = parseFloat(inputs[otherField]) || 0;
      
      if (availableCapital > 0) {
        if (numVal * otherVal > availableCapital) {
          if (field === 'grams' && otherVal > 0) {
            const maxGrams = availableCapital / otherVal;
            processedValue = Math.floor(maxGrams).toString();
          } else if (field === 'price' && otherVal > 0) {
            const maxPrice = availableCapital / otherVal;
            processedValue = (Math.floor(maxPrice * 100) / 100).toString();
          }
        }
      } else {
        // No available capital, force to 0 if they try to enter a positive number
        if (numVal > 0) {
          processedValue = "0";
        }
      }
    }
    
    setInputs(prev => ({ ...prev, [field]: processedValue }));
  };

  const handleMarketPriceChange = (value: string) => {
    if (!/^\d*\.?\d*$/.test(value)) return;
    setMarketPrice(value);
    
    // Real-time synchronization: Update simulation input price when market price changes
    setInputs(prev => {
      let newGrams = prev.grams;
      const newPriceNum = parseFloat(value) || 0;
      const currentGramsNum = parseFloat(prev.grams) || 0;
      
      if (previewType === 'BUY' && appSettings.totalCapital && appSettings.totalCapital > 0) {
        const availableCapital = appSettings.totalCapital - currentPosition.totalCost;
        if (availableCapital > 0) {
          if (newPriceNum * currentGramsNum > availableCapital && newPriceNum > 0) {
            const maxGrams = availableCapital / newPriceNum;
            newGrams = (Math.floor(maxGrams * 100) / 100).toString();
          }
        } else if (currentGramsNum > 0) {
          newGrams = "0";
        }
      }
      
      return { price: value, grams: newGrams };
    });
  };

  // Keep a ref to the handler to use in Effect without triggering re-binds
  const handleMarketPriceChangeRef = useRef(handleMarketPriceChange);
  useEffect(() => {
    handleMarketPriceChangeRef.current = handleMarketPriceChange;
  }, [handleMarketPriceChange]);

  // Sync market price with the latest active trade when trades change
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    const activeTrades = trades.filter(t => !t.isDisabled && !t.isPlan && t.type !== 'DIVIDEND');
    if (activeTrades.length > 0) {
      const latestTrade = activeTrades[activeTrades.length - 1];
      const priceStr = latestTrade.price.toString();
      if (priceStr !== marketPriceValueRef.current) {
        handleMarketPriceChangeRef.current(priceStr);
      }
    }
  }, [trades]);

  // 拉取最新伦敦金价（美元/盎司），按现有换算规则转成人民币/克并填入参考市价
  const refreshLondonGoldPrice = async () => {
    if (goldPriceLoading) return;
    setGoldPriceLoading(true);
    setGoldPriceError(null);
    try {
      const usdPerOz = await fetchLondonGoldUsdPerOz();
      // 汇率缺失时主动拉取；已有实时/缓存汇率则直接复用
      const rate = effectiveFxRate > 0 ? effectiveFxRate : await fetchFxRate();
      if (!(rate > 0)) throw new Error('汇率不可用');
      const cnyPerGram = (usdPerOz / OZ_PER_GRAM) * rate;
      handleMarketPriceChange(cnyPerGram.toFixed(2));
    } catch (e) {
      setGoldPriceError(e instanceof Error ? e.message : '伦敦金价获取失败');
    } finally {
      setGoldPriceLoading(false);
    }
  };

  // Switch Order Type logic: keeps price and grams unchanged
  const changeOrderType = (type: OrderType) => {
    setPreviewType(type);
  };

  // --- Cloud & Settings Handlers ---
  const handleSaveSettings = (newGithubConfig: GithubConfig, newAppSettings: AppSettings, newStockSettings?: StockSettings) => {
    console.log('handleSaveSettings 被调用, newStockSettings:', newStockSettings);
    setGithubConfig(newGithubConfig);
    localStorage.setItem('gold_github_config', JSON.stringify(newGithubConfig));
    setAppSettings(newAppSettings);
    if (newStockSettings) {
      console.log('保存 stockSettings 到 localStorage:', newStockSettings);
      setStockSettings(newStockSettings);
      localStorage.setItem('stock_dividend_settings', JSON.stringify(newStockSettings));
    }
  };
  
  const handleSettingsUpdate = (updates: Partial<AppSettings>) => {
    setAppSettings(prev => ({ ...prev, ...updates }));
  };

  const openSettings = (tab: 'general' | 'cloud' = 'general') => {
    setSettingsDefaultTab(tab);
    setIsSettingsOpen(true);
  };

  const requestCloudAction = (action: 'upload' | 'download') => {
    if (!githubConfig.token) {
        cloudConfirmPinnedRef.current = false; // 未真正打开浮窗，不要留下"已固定"标记
        if (action === 'download') alert("请先配置 GitHub Token");
        openSettings('cloud');
        return;
    }
    if (action === 'download' && !githubConfig.gistId) {
        cloudConfirmPinnedRef.current = false;
        alert("无法下载：未检测到 Gist ID。\n\n• 如果您是首次使用，请先点击「上传」按钮来创建新备份。\n• 如果您要恢复已有数据，请在设置中填入您的 Gist ID。");
        openSettings('cloud');
        return;
    }
    setCloudFileSizes(null);
    setCloudDownloadDiff(null);
    setDiffDiscards([]);
    setCloudConfirm(action);
  };

  // 共享的云端上传核心逻辑：仅上传有差异的文件，返回是否成功
  // ===== 铁律：页面与云端文件严格绑定 =====
  // 黄金页只上传 gold.json（黄金交易 + 全局设置）；
  // 股息（股票）页只上传 stocks.json（股票 + 分红页设置）与 financials.json（财务三表）。
  // 即使对方文件真有改动，也绝不允许从本页上传/下载对方文件——页面各自只认自己的文件。
  const performStockCloudUpload = useCallback(async (): Promise<boolean> => {
    try {
      // 本次可写入的云端文件集合由「当前页」决定，且只挑其中确有差异的写
      const pageFiles: CloudFileName[] = currentPage === 'gold'
        ? [CLOUD_GOLD_FILENAME]
        : [CLOUD_STOCKS_FILENAME, CLOUD_FINANCIALS_FILENAME];
      const filesToWrite: CloudFileName[] = pageFiles.filter(name => cloudDirtyByFile[name]);

      // 迁移检测：已存在 gist 却还没有新三文件（仍为旧版单文件备份）→ 一次性完整拆分三文件并删除旧文件。
      // 结构性迁移是铁律的唯一例外：旧单文件本身混装着三份数据，必须一次写全三文件才能正确拆开。
      let deleteLegacy = false;
      if (githubConfig.gistId) {
        try {
          const presence = await getCloudFilePresence(githubConfig.token, githubConfig.gistId);
          if (!presence.gold && !presence.stocks && !presence.financials) {
            filesToWrite.splice(0, filesToWrite.length, ...CLOUD_FILE_NAMES);
            deleteLegacy = presence.legacy;
          }
        } catch { /* 预检失败则按页面差异文件上传 */ }
      }

      if (filesToWrite.length === 0) return true; // 本页无差异，无需上传

      // 上传数据：本地全量（saveToGist 内部按 filesToWrite 裁剪写盘）
      const cloudStockSettings = stockSettings ? {
        ...stockSettings,
        maxWidth: undefined,
        sortMode: undefined,
        autoRefreshInterval: undefined,
        bollRequestInterval: undefined,
        // 滚动播报相关阈值：仅本地记忆，不上云
        tickerUpThreshold: undefined,
        tickerDownThreshold: undefined,
        tickerMaxPerStock: undefined,
        pendingNearMatchPct: undefined,
        tickerMinProfit: undefined,
      } : undefined;
      const dataToUpload = {
        trades,
        settings: appSettings,
        stocks: stripStockPriceCache(buildUploadStocks(stocks)),
        stockSettings: cloudStockSettings,
        backtestStrategyPresets: presetsFromStorage(),
      };

      const newGistId = await saveToGist(
        githubConfig.token,
        dataToUpload,
        githubConfig.gistId || undefined,
        { files: filesToWrite, deleteLegacy },
      );

      if (newGistId && newGistId !== githubConfig.gistId) {
        const newConfig = { ...githubConfig, gistId: newGistId };
        setGithubConfig(newConfig);
        localStorage.setItem('gold_github_config', JSON.stringify(newConfig));
      }

      // 上传成功：把本次实际写入文件的基线更新为当前指纹（未写入的文件基线保持不变）
      setCloudFileBaselines(prev => ({
        gold: filesToWrite.includes(CLOUD_GOLD_FILENAME) ? goldFileFingerprint : prev.gold,
        stocks: filesToWrite.includes(CLOUD_STOCKS_FILENAME) ? stocksFileFingerprint : prev.stocks,
        financials: filesToWrite.includes(CLOUD_FINANCIALS_FILENAME) ? financialsFileFingerprint : prev.financials,
      }));
      return true;
    } catch {
      return false;
    }
  }, [githubConfig, cloudDirtyByFile, currentPage, stockSettings, trades, appSettings, stocks, presetsFromStorage, goldFileFingerprint, stocksFileFingerprint, financialsFileFingerprint]);

  // 两页共用的云端上传实际执行：由确认浮窗的"确定"触发（performStockCloudUpload 内部按当前页分流）
  const handleCloudUpload = async () => {
    if (isSyncing) return;
    cloudConfirmPinnedRef.current = false;
    setCloudConfirm(null);
    setCloudFileSizes(null);
    setIsSyncing(true);
    setUploadSuccess(false);
    const ok = await performStockCloudUpload();
    if (ok) {
      setUploadSuccess(true);
      setMemoBaseline(stockSettings?.memo || '');
      setMemoUpdatedAtBaseline(stockSettings?.memoUpdatedAt ?? 0);
      setTimeout(() => setUploadSuccess(false), 2000);
    } else {
      alert('云端上传失败，请检查网络或 Token 设置');
    }
    setIsSyncing(false);
  };

  // 按三个云端文件分别构造即将上传的紧凑 JSON（与 saveToGist 实际写盘内容一致），
  // 体积估算与「下载待上传文件」共用，保证看到的体积与下载到的文件完全一致
  const buildCloudFilePayloads = useCallback((): Record<CloudFileName, string> => {
    const cloudStockSettings = stockSettings ? {
      ...stockSettings,
      maxWidth: undefined,
      sortMode: undefined,
      autoRefreshInterval: undefined,
      bollRequestInterval: undefined,
      tickerUpThreshold: undefined,
      tickerDownThreshold: undefined,
      tickerMaxPerStock: undefined,
      pendingNearMatchPct: undefined,
      tickerMinProfit: undefined,
    } : undefined;
    const { core, financials } = splitFinancialsFromStocks(stripStockPriceCache(buildUploadStocks(stocks)));
    return {
      [CLOUD_GOLD_FILENAME]: JSON.stringify({ version: 1, trades, settings: appSettings }),
      [CLOUD_STOCKS_FILENAME]: JSON.stringify({ version: 1, stocks: core, stockSettings: cloudStockSettings, backtestStrategyPresets: presetsFromStorage() }),
      [CLOUD_FINANCIALS_FILENAME]: JSON.stringify({ version: 1, financials }),
    };
  }, [trades, appSettings, stocks, stockSettings, presetsFromStorage]);

  // 估算本次上传体积：按「当前页归属文件」分别统计字节数，供确认浮窗在「待上传」标签左侧展示。
  // 黄金页 → gold.json；股息（股票）页 → stocks.json + financials.json。
  const computeUploadSizes = useCallback((): Partial<Record<CloudFileName, number>> => {
    const payloads = buildCloudFilePayloads();
    const pageFiles: CloudFileName[] = currentPage === 'gold'
      ? [CLOUD_GOLD_FILENAME]
      : [CLOUD_STOCKS_FILENAME, CLOUD_FINANCIALS_FILENAME];
    const sizes: Partial<Record<CloudFileName, number>> = {};
    for (const name of pageFiles) {
      if (cloudDirtyByFile[name]) sizes[name] = new Blob([payloads[name]]).size;
    }
    return sizes;
  }, [buildCloudFilePayloads, cloudDirtyByFile, currentPage]);

  // 上传确认浮窗左右两侧各有一组隐藏下载按钮：
  //   左侧 → 美化后的 JSON（两空格缩进，便于人工阅读）；
  //   右侧 → 原始文件（与实际上传内容逐字节一致，紧凑 JSON、无换行）。
  // 每次点击只下一个文件（浏览器会拦截一次点击触发的多文件下载）；只导出当前页归属文件。
  const downloadUploadFile = (name: CloudFileName, pretty: boolean) => {
    const payload = buildCloudFilePayloads()[name];
    const text = pretty ? JSON.stringify(JSON.parse(payload), null, 2) : payload;
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = pretty ? name.replace(/\.json$/, '.pretty.json') : name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // 两页共用的"上传到云端"入口：打开确认浮窗，展示本页文件差异，确认后一键上传全部有差异文件
  const requestStockUpload = () => {
    if (isSyncing) return;
    if (!githubConfig.token) {
      cloudConfirmPinnedRef.current = false;
      openSettings('cloud');
      return;
    }
    setCloudFileSizes(null);
    snapPopoverToAnchor(320, 460);
    setCloudConfirm('upload');
    // 体积统计需要完整序列化一次上传数据，放到空闲时算，优先保证弹窗即时出现
    runWhenIdle(() => setCloudFileSizes(computeUploadSizes()));
  };

  // ===== 确认浮窗的悬停触发（悬停意图 + 悬停宽限，见上方 HOVER_* 注释）=====
  // 悬停打开的前提：已配好云端（否则悬停不该弹窗，更不该弹设置面板）
  const canHoverOpen = (kind: 'upload' | 'download') => {
    if (!githubConfig.token) return false;
    if (kind === 'download' && !githubConfig.gistId) return false;
    return true;
  };
  // 两页共用："上传"走 requestStockUpload（带差异列表与体积）；"下载"走 requestCloudAction
  const openConfirm = (kind: 'upload' | 'download') => {
    if (kind === 'upload') { requestStockUpload(); return; }
    snapPopoverToAnchor(200, 150);
    requestCloudAction('download');
  };
  const hoverEnterConfirm = (
    e: React.MouseEvent<HTMLElement>,
    kind: 'upload' | 'download',
  ) => {
    if (cloudConfirmPinnedRef.current) return; // 点击固定态下，悬停不再改弹窗
    if (!canHoverOpen(kind)) return;
    cloudAnchorRef.current = e.currentTarget;
    cancelHoverOpen();
    cancelHoverClose();
    hoverOpenTimerRef.current = window.setTimeout(() => {
      hoverOpenTimerRef.current = undefined;
      if (cloudConfirmPinnedRef.current) return;
      openConfirm(kind);
    }, HOVER_OPEN_DELAY);
  };
  const hoverLeaveConfirm = (e: React.MouseEvent<HTMLElement>) => {
    cancelHoverOpen(); // 还没到弹出时刻就移出 → 取消待弹出
    if (cloudConfirmPinnedRef.current) return;
    // 直接移进浮窗内部则保留（relatedTarget 即浮窗）
    if (e.relatedTarget && cloudConfirmRef.current?.contains(e.relatedTarget as Node)) return;
    scheduleHoverClose();
  };
  const scheduleHoverClose = () => {
    if (cloudConfirmPinnedRef.current) return;
    cancelHoverClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      hoverCloseTimerRef.current = undefined;
      if (!cloudConfirmPinnedRef.current) closeCloudConfirm();
    }, HOVER_CLOSE_DELAY);
  };
  // 卸载时清掉悬停定时器，避免对已卸载组件 setState
  useEffect(() => () => { cancelHoverOpen(); cancelHoverClose(); }, []);

  // 备忘录专用上传：与主上传按钮上传同一份数据，返回是否成功
  // 基线在 performStockCloudUpload 内部按实际写入文件更新，无需在此重置
  const handleMemoUpload = useCallback(async (): Promise<boolean> => {
    const ok = await performStockCloudUpload();
    if (ok) {
      setMemoBaseline(stockSettings?.memo || '');
      setMemoUpdatedAtBaseline(stockSettings?.memoUpdatedAt ?? 0);
    }
    return ok;
  }, [performStockCloudUpload, stockSettings]);

  // 铁律：下载同样按页面归属文件绑定——黄金页只下载 gold.json；股息（股票）页只下载/合并
  // stocks.json 与 financials.json，绝不读取或回写对方文件。
  const handleCloudDownload = async () => {
    cloudConfirmPinnedRef.current = false;
    setCloudConfirm(null);
    setCloudFileSizes(null);
    setIsDownloading(true);
    setDownloadSuccess(false);
    try {
      const result = await loadFromGist(githubConfig.token, githubConfig.gistId);
      if (result) {
        if (currentPage === 'gold') {
          setTrades(result.trades);
          
          if (result.settings) {
            setAppSettings(prev => ({
              ...prev,
              ...result.settings
            }));
          }
          // 黄金页下载只对齐 gold.json（交易 + 设置），其余两文件基线保持不变
          setCloudFileBaselines(prev => ({
            ...prev,
            gold: buildGoldFileFingerprint({ trades: result.trades, settings: { ...appSettings, ...(result.settings || {}) } }),
          }));
        } else {
          // 记录本次下载后本地生效的股息页数据，用于重置云端上传基线（避免异步 setState 读到旧值）
          let syncStocksForBaseline: StockEntry[] = stocks;
          let syncStockSettingsForBaseline: StockSettings | undefined = stockSettings;

          if (result.stocks) {
            // 完整覆盖式下载：交易记录以云端全量记录为准（本地未上传的记录，如刚挂的单，会被丢弃），
            // 云端没有的本地股票条目一并剔除；仅保留本地价格缓存字段。软删 isDeleted 随记录携带。
            const merged = mergeCloudStocks(result.stocks as StockEntry[], stocks);
            setStocks(merged.mergedStocks);
            ledgerRef.current = merged.newLedger;
            setLedgerMap(merged.newLedger);
            saveLedgerToStore(merged.newLedger);
            syncStocksForBaseline = merged.mergedStocks;
          }

          // 铁律：股息（股票）页只下载/合并 stocks.json 与 financials.json，
          // 绝不动 gold.json（其 settings/交易 只由黄金页下载）。
          if (result.stockSettings) {
            const restoredStockSettings = {
              ...result.stockSettings,
              maxWidth: stockSettings?.maxWidth ?? result.stockSettings.maxWidth,
              sortMode: stockSettings?.sortMode ?? result.stockSettings.sortMode,
              tagParams: result.stockSettings.tagParams || DEFAULT_TAG_PARAMS,
            };
            setStockSettings(restoredStockSettings);
            localStorage.setItem('stock_dividend_settings', JSON.stringify(restoredStockSettings));
            // 下载成功后重置备忘录基线，与云端文字对齐
            setMemoBaseline(result.stockSettings.memo || '');
            setMemoUpdatedAtBaseline(result.stockSettings.memoUpdatedAt ?? 0);
            syncStockSettingsForBaseline = restoredStockSettings;
          }

          // 策略组合模板合并：云端覆盖本地同 id、云端独有的新增、本地独有的保留
          if (result.backtestStrategyPresets?.length) {
            let localPresets: BacktestStrategyPreset[] = [];
            try {
              const raw = localStorage.getItem('bt_strategy_presets');
              if (raw) localPresets = JSON.parse(raw);
            } catch { /* 忽略解析异常 */ }
            const mergedMap = new Map<string, BacktestStrategyPreset>();
            for (const p of localPresets || []) if (p?.id) mergedMap.set(p.id, p);
            for (const p of result.backtestStrategyPresets || []) if (p?.id) mergedMap.set(p.id, p); // 云端覆盖
            localStorage.setItem('bt_strategy_presets', JSON.stringify(Array.from(mergedMap.values())));
            bumpBacktestPresets(); // 让 stocks 指纹随合并后的策略组重算，避免基线与当前指纹漂移
          }

          // 下载成功后重置本页（股票/分红）两文件基线：本地已与云端对齐，无改动则不再显示上传按钮。
          // 黄金基线不动——它由黄金页下载时单独重置（铁律：本页不触碰 gold.json）。
          setCloudFileBaselines(prev => ({
            ...prev,
            stocks: buildStocksFileFingerprint({ stocks: syncStocksForBaseline, stockSettings: syncStockSettingsForBaseline, backtestStrategyPresets: presetsFromStorage() }),
            financials: buildFinancialsFileFingerprint(syncStocksForBaseline),
          }));
        }
        
        setDownloadSuccess(true);
        setTimeout(() => setDownloadSuccess(false), 2000);
      }
    } catch (error) {
      alert((error as Error).message);
    } finally {
      setIsDownloading(false);
    }
  };

  // 下载前「差异对比」：只读取云端快照用于对比，不落地、不覆盖本地。
  // 对比基准与上传保持一致（上次成功同步的基线），因此看到的就是「云端相对基线改了什么」。
  const handleDownloadDiff = async () => {
    if (isDiffLoading || isDownloading || isSyncing) return;
    setIsDiffLoading(true);
    try {
      const result = await loadFromGist(githubConfig.token, githubConfig.gistId);
      if (!result) { alert('未能读取云端数据'); return; }
      const cloudStocks = result.stocks || [];
      const cloudGoldFp = buildGoldFileFingerprint({ trades: result.trades || [], settings: (result.settings || {}) as Record<string, unknown> });
      const cloudStocksFp = buildStocksFileFingerprint({
        stocks: cloudStocks,
        stockSettings: result.stockSettings,
        backtestStrategyPresets: result.backtestStrategyPresets || [],
      });
      const cloudFinancialsFp = buildFinancialsFileFingerprint(cloudStocks);
      // 分红差异里的股票名称：云端名称优先，回落本地名称（云端已无该股票时仍能显示名字）
      const cloudFinancialNames: Record<string, string> = {
        ...Object.fromEntries(
          stocks.filter(s => s.nickname || s.name).map(s => [s.code, (s.nickname || s.name) as string]),
        ),
        ...collectStockNamesFromSnapshot(cloudStocksFp),
      };
      const makeRow = (
        file: CloudFileName,
        label: string,
        baseline: string | null,
        localFp: string,
        localItems: CloudDiffItem[] | null,
        cloudFp: string,
        buildCloudItems: () => CloudDiffItem[],
      ): CloudFileRow => ({
        file,
        label,
        dirty: baseline === null || baseline !== localFp,
        cloudDirty: baseline !== null && baseline !== cloudFp,
        firstTime: baseline === null,
        items: localItems,
        cloudItems: baseline !== null ? buildCloudItems() : null,
      });
      const rows = currentPage === 'gold'
        ? [makeRow(
            CLOUD_GOLD_FILENAME, '黄金', cloudFileBaselines.gold,
            goldFileFingerprint, goldFileDiffItems,
            cloudGoldFp, () => diffGoldSnapshots(cloudFileBaselines.gold, cloudGoldFp) || [],
          )]
        : [
            makeRow(
              CLOUD_STOCKS_FILENAME, '股票', cloudFileBaselines.stocks,
              stocksFileFingerprint, stocksFileDiffItems,
              cloudStocksFp, () => diffStockCloudSnapshots(cloudFileBaselines.stocks, cloudStocksFp) || [],
            ),
            makeRow(
              CLOUD_FINANCIALS_FILENAME, '分红', cloudFileBaselines.financials,
              financialsFileFingerprint, financialsDiffItems,
              cloudFinancialsFp, () => buildFinancialsDiffItems(cloudFinancialsFp, cloudFinancialNames),
            ),
          ];
      // 差异面板比确认面板更高更宽：重新按新尺寸定位，避免超出视口
      snapPopoverToAnchor(320, 300);
      setDiffDiscards([]);
      setCloudDownloadDiff({
        rows,
        cloudFingerprints: {
          [CLOUD_GOLD_FILENAME]: cloudGoldFp,
          [CLOUD_STOCKS_FILENAME]: cloudStocksFp,
          [CLOUD_FINANCIALS_FILENAME]: cloudFinancialsFp,
        },
      });
    } catch (error) {
      alert((error as Error).message);
    } finally {
      setIsDiffLoading(false);
    }
  };

  // 「覆盖本地」：把面板里看到的内容（云端改动 + 本地改动，去掉被点掉的条目）写回本地，
  // 并把写回后的结果作为新的基线 —— 于是面板上没有丢弃的部分都成为"已同步"状态。
  const handleApplyDownloadDiff = () => {
    const diff = cloudDownloadDiff;
    if (!diff) return;
    cloudConfirmPinnedRef.current = false;
    setCloudConfirm(null);
    setCloudFileSizes(null);
    setCloudDownloadDiff(null);
    setDiffDiscards([]);

    const discardsFor = (file: CloudFileName): DiffDiscard[] =>
      diffDiscards.filter(d => d.file === file).map(d => ({ side: d.side, paths: d.paths }));

    if (currentPage === 'gold') {
      const cloudFp = diff.cloudFingerprints[CLOUD_GOLD_FILENAME];
      if (!cloudFp) return;
      const merged = mergeCloudSnapshotsWithDiscards(
        cloudFileBaselines.gold, goldFileFingerprint, cloudFp, discardsFor(CLOUD_GOLD_FILENAME),
      );
      if (!merged) { alert('云端数据无法解析'); return; }
      const mergedTrades = Array.isArray(merged.trades) ? merged.trades as TradeRecord[] : [];
      setTrades(mergedTrades);
      if (merged.settings && typeof merged.settings === 'object') {
        const ms = merged.settings as Partial<AppSettings>;
        setAppSettings(prev => ({ ...prev, ...ms }));
      }
      // 基线对齐「云端最新」而不是写回结果：
      // 本地保留下来但云端还没有的改动，仍应显示为「待上传」；被丢弃的条目已回退到旧基线值。
      setCloudFileBaselines(prev => ({ ...prev, gold: cloudFp }));
    } else {
      const stocksFp = diff.cloudFingerprints[CLOUD_STOCKS_FILENAME];
      const finFp = diff.cloudFingerprints[CLOUD_FINANCIALS_FILENAME];
      if (!stocksFp || !finFp) return;
      const mergedStocksTree = mergeCloudSnapshotsWithDiscards(
        cloudFileBaselines.stocks, stocksFileFingerprint, stocksFp, discardsFor(CLOUD_STOCKS_FILENAME),
      );
      const mergedFinTree = mergeCloudSnapshotsWithDiscards(
        cloudFileBaselines.financials, financialsFileFingerprint, finFp, discardsFor(CLOUD_FINANCIALS_FILENAME),
      );
      if (!mergedStocksTree || !mergedFinTree) { alert('云端数据无法解析'); return; }

      const core = (Array.isArray(mergedStocksTree.stocks) ? mergedStocksTree.stocks : []) as StocksFileStock[];
      const financials = (mergedFinTree.financials || {}) as FinancialsIndex;
      // 财务三表合回股票后，仍用「云端优先 + 保留本地价格缓存/流水」的既有落地逻辑
      const cloudMerged = mergeCloudStocks(joinFinancialsToStocks(core, financials), stocks);
      setStocks(cloudMerged.mergedStocks);
      ledgerRef.current = cloudMerged.newLedger;
      setLedgerMap(cloudMerged.newLedger);
      saveLedgerToStore(cloudMerged.newLedger);

      const ms = mergedStocksTree.stockSettings as Partial<StockSettings> | undefined;
      const mergedSettings = ms
        ? ({
            ...ms,
            maxWidth: stockSettings?.maxWidth ?? ms.maxWidth,
            sortMode: stockSettings?.sortMode ?? ms.sortMode,
            tagParams: ms.tagParams || DEFAULT_TAG_PARAMS,
          } as StockSettings)
        : stockSettings;
      if (ms) {
        setStockSettings(mergedSettings);
        localStorage.setItem('stock_dividend_settings', JSON.stringify(mergedSettings));
        setMemoBaseline(mergedSettings.memo || '');
        setMemoUpdatedAtBaseline(mergedSettings.memoUpdatedAt ?? 0);
      }
      const presets = Array.isArray(mergedStocksTree.backtestStrategyPresets)
        ? mergedStocksTree.backtestStrategyPresets as BacktestStrategyPreset[]
        : presetsFromStorage();
      if (Array.isArray(mergedStocksTree.backtestStrategyPresets)) {
        localStorage.setItem('bt_strategy_presets', JSON.stringify(presets));
        bumpBacktestPresets();
      }
      // 基线对齐「云端最新」：保留在本地、云端还没有的改动继续显示为「待上传」
      setCloudFileBaselines(prev => ({ ...prev, stocks: stocksFp, financials: finFp }));
    }
    setDownloadSuccess(true);
    setTimeout(() => setDownloadSuccess(false), 2000);
  };

  // 云端上传/下载确认浮窗支持键盘操作：Enter 执行「确定」，ESC 执行「取消」
  useEffect(() => {
    if (!cloudConfirm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return; // 中文输入法组合输入中不拦截
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeCloudConfirm();
      } else if (e.key === 'Enter') {
        if (isSyncing || isDownloading) return; // 同步进行中不重复触发
        // 下载的差异面板上有「合并/抛弃」两个不同后果的按钮，Enter 不代用户做选择
        if (cloudConfirm === 'download' && cloudDownloadDiff) return;
        e.preventDefault();
        const action = cloudConfirm === 'upload' ? handleCloudUpload : handleCloudDownload;
        action();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cloudConfirm, currentPage, isSyncing, isDownloading, cloudDownloadDiff]);

  // --- Data Persistence Handlers ---

  const handleExportClick = () => {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const timestamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    
    setExportFileName(`gold-trades-${timestamp}`);
    setShowExportModal(true);
  };

  const confirmExport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!exportFileName.trim()) return;

    const exportData = {
      version: 1,
      timestamp: Date.now(),
      trades: trades,
      settings: appSettings
    };
    
    const dataStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    
    let fileName = exportFileName.trim();
    if (!fileName.toLowerCase().endsWith('.json')) {
      fileName += '.json';
    }
    
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    setShowExportModal(false);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const processFile = (file: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const result = e.target?.result;
        if (typeof result === 'string') {
          const parsed = JSON.parse(result);
          
          if (Array.isArray(parsed)) {
            const isValid = parsed.every(t => t.id && t.type && typeof t.price === 'number');
            if (isValid) {
              setTrades(parsed);
              alert(`成功导入 ${parsed.length} 条交易记录`);
            } else {
              alert('文件格式错误：无效的交易记录');
            }
            return;
          }
          
          if (parsed.trades && Array.isArray(parsed.trades)) {
             setTrades(parsed.trades);
             if (parsed.settings) setAppSettings(prev => ({ ...prev, ...parsed.settings }));
             alert(`成功导入 ${parsed.trades.length} 条交易记录`);
             return;
          }
          
          alert('无法识别的文件格式');
        }
      } catch (error) {
        alert('文件解析失败');
      }
    };
    reader.readAsText(file);
  };

  // 股息页交易历史全量备份导出（stocks + 流水账 ledger + 墓碑 + 设置）
  const handleStockFullExport = () => {
    if (stocks.length === 0 && Object.keys(ledgerRef.current).length === 0) {
      alert('暂无股息页数据可导出');
      return;
    }
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    const exportData = {
      version: 2,
      kind: 'stock-full',
      timestamp: Date.now(),
      stocks,                       // 含软删标记 isDeleted
      ledger: ledgerRef.current,    // 每只股票：{ trades 全量逐笔, deletedIds 墓碑 }
      stockSettings,
    };
    const dataStr = JSON.stringify(exportData, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `stock-full-backup-${ts}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // 股息页交易历史全量备份恢复
  const handleStockFullImport = (file: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const result = e.target?.result;
        if (typeof result !== 'string') return;
        const parsed = JSON.parse(result);
        if (!parsed || parsed.kind !== 'stock-full' || !Array.isArray(parsed.stocks)) {
          alert('不是有效的股息页全量备份文件（kind 应为 stock-full）');
          return;
        }
        const newStocks: StockEntry[] = parsed.stocks;
        const ledger: StockLedgerMap = parsed.ledger && typeof parsed.ledger === 'object' ? parsed.ledger : {};
        // 回写全量流水账（IndexedDB，含墓碑）
        ledgerRef.current = ledger;
        setLedgerMap(ledger);
        saveLedgerToStore(ledger);
        // 恢复股票列表（含软删标记），并覆盖本地快照
        setStocks(newStocks);
        safeSetItem('stock_dividend_stocks', JSON.stringify(newStocks));
        // 恢复股息项设置
        if (parsed.stockSettings && typeof parsed.stockSettings === 'object') {
          setStockSettings(parsed.stockSettings);
          safeSetItem('stock_dividend_settings', JSON.stringify(parsed.stockSettings));
        }
        alert(`全量备份恢复成功：${newStocks.length} 只股票`);
      } catch (error) {
        alert('全量备份文件解析失败');
      }
    };
    reader.readAsText(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = '';
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) setIsDragging(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      if (file.type === "application/json" || file.name.endsWith('.json')) {
        processFile(file);
      } else {
        alert("请拖入 JSON 文件");
      }
    }
  };

  const getSimulation = (type: OrderType): SimulationResult => {
    const price = parseFloat(inputs.price) || 0;
    const grams = parseFloat(inputs.grams) || 0;
    let newTotalGrams = 0;
    let newTotalCost = 0;
    let projectedPnL = 0;
    let newRealizedPnL = currentPosition.realizedPnL;

    if (type === 'BUY') {
      newTotalGrams = currentPosition.grams + grams;
      newTotalCost = currentPosition.totalCost + (price * grams);
    } else {
      newTotalGrams = Math.max(0, currentPosition.grams - grams);
      const costBasis = grams * currentPosition.avgCost;
      newTotalCost = currentPosition.totalCost - costBasis;
      projectedPnL = (price * grams) - costBasis;
      newRealizedPnL += projectedPnL;
    }

    const newAvgCost = newTotalGrams > 0 ? newTotalCost / newTotalGrams : 0;
    const newBreakEvenPrice = newTotalGrams > 0 ? Math.max(0, (newTotalCost - newRealizedPnL) / newTotalGrams) : 0;
    
    const costDifference = currentPosition.avgCost > 0 
      ? ((newAvgCost - currentPosition.avgCost) / currentPosition.avgCost) * 100 
      : 0;
    
    const totalValueChange = currentPosition.totalCost > 0
      ? ((newTotalCost - currentPosition.totalCost) / currentPosition.totalCost) * 100
      : (currentPosition.totalCost === 0 && newTotalCost > 0 ? 100 : 0);

    return { 
      newTotalGrams, 
      newAvgCost, 
      newBreakEvenPrice,
      totalInvestment: newTotalCost, 
      costDifference, 
      totalValueChange,
      projectedPnL: type === 'SELL' ? projectedPnL : undefined 
    };
  };

  const simulation = useMemo(() => getSimulation(previewType), [currentPosition, inputs, previewType]);

  const executeTrade = () => {
    const type = previewType;
    const price = parseFloat(inputs.price);
    const grams = parseFloat(inputs.grams);
    if (!price || !grams) return;
    if (type === 'SELL' && grams > currentPosition.grams) { alert("卖出数量不能大于持仓量"); return; }
    const newTrade: TradeRecord = { id: Date.now().toString(), type, price, grams, timestamp: Date.now(), isDisabled: false };
    setTrades(prev => [...prev, newTrade]);
    setMarketPrice(inputs.price);
    setInputs({ price: inputs.price, grams: inputs.grams }); // Keep both price and grams
    setAiState({ loading: false, result: null, error: null });
  };

  // 回车键处理：在两个输入框之间智能跳转或触发成交
  const handlePriceEnter = () => {
    const price = parseFloat(inputs.price);
    const grams = parseFloat(inputs.grams);
    if (price > 0 && grams > 0) {
      // 两个都有合法值：直接成交，不取消焦点，方便连续修改
      executeTrade();
    } else if (price > 0 && !grams) {
      // 只有价格合法：聚焦到数量输入框
      gramsInputRef.current?.focus();
      gramsInputRef.current?.select();
    }
  };

  const handleGramsEnter = () => {
    const price = parseFloat(inputs.price);
    const grams = parseFloat(inputs.grams);
    if (price > 0 && grams > 0) {
      // 两个都有合法值：直接成交，不取消焦点
      executeTrade();
    } else if (grams > 0 && !price) {
      // 只有数量合法：聚焦到价格输入框
      priceInputRef.current?.focus();
      priceInputRef.current?.select();
    }
  };

  // 处理 [ 和 ] 键切换买入/卖出，' 键来回切换
  const handleTypeSwitch = (key: string): boolean => {
    if (key === '[') {
      changeOrderType('BUY');
      return true;
    } else if (key === ']') {
      changeOrderType('SELL');
      return true;
    } else if (key === "'") {
      // 来回切换：买入变卖出，卖出变买入
      changeOrderType(previewType === 'BUY' ? 'SELL' : 'BUY');
      return true;
    }
    return false;
  };

  // 处理 Tab 键在两个输入框间循环切换
  const handlePriceTab = (): boolean => {
    gramsInputRef.current?.focus();
    gramsInputRef.current?.select();
    return true;
  };

  const handleGramsTab = (): boolean => {
    priceInputRef.current?.focus();
    priceInputRef.current?.select();
    return true;
  };

  const handleApplyPlan = (planTrades: TradeRecord[]) => {
    // Remove existing plan trades
    setTrades(prev => {
      const filtered = prev.filter(t => !t.isPlan);
      return [...filtered, ...planTrades];
    });
  };

  // 处理分红结算
  const handleDividendSettlement = () => {
    const rate = parseFloat(dividendRate);
    const period = parseFloat(dividendPeriod);
    if (rate <= 0 || period <= 0) return;

    const currentMarketPrice = parseFloat(marketPrice) || 0;
    const positionValue = currentMarketPrice * currentPosition.grams;
    if (positionValue <= 0) return;

    const singleDividendRate = rate / 100 * (period / 12);
    const dividendAmount = positionValue * singleDividendRate;
    if (dividendAmount <= 0) return;

    const dividendTrade: TradeRecord = {
      id: `trade-${Date.now()}`,
      type: 'DIVIDEND',
      grams: 0,
      price: 0,
      timestamp: Date.now(),
      tag: '分红',
      dividendAmount,
      annualDividendRate: rate,
      dividendPeriodMonths: period,
      positionValue
    };

    setTrades(prev => [...prev, dividendTrade]);
  };

  const handleClearPlan = () => {
    setTrades(prev => prev.filter(t => !t.isPlan));
  };

  const hasPlan = useMemo(() => trades.some(t => t.isPlan), [trades]);

  const deleteTrade = (id: string) => setTrades(prev => prev.filter(t => t.id !== id));
  const updateTrade = (id: string, updates: Partial<TradeRecord>) => setTrades(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
  const handleReorderTrades = (newTrades: TradeRecord[]) => setTrades(newTrades);

  const requestReset = () => setShowResetConfirm(true);
  const confirmReset = () => {
    setTrades([]);
    setInputs({ price: '', grams: '' });
    setMarketPrice('');
    setAiState({ loading: false, result: null, error: null });
    setPreviewType('BUY');
    setShowResetConfirm(false);
  };

  const handleAIAnalysis = async () => {
    const order: OrderState = { price: parseFloat(inputs.price) || 0, grams: parseFloat(inputs.grams) || 0 };
    if (!order.price || !order.grams) return;
    setAiState({ loading: true, result: null, error: null });
    const resultText = await analyzeTrade(currentPosition, order, previewType === 'BUY', simulation);
    setAiState({ loading: false, result: resultText, error: null });
  };

  const renderPriceLabel = (baseLabel: string) => {
    const isAvg = baseLabel.includes('均价') || baseLabel.includes('平均成本');
    if (!isAvg) return baseLabel;
    
    if (appSettings.priceDisplayMode === 'breakEven') return baseLabel.replace('均价', '回本价').replace('平均成本', '回本价');
    if (appSettings.priceDisplayMode === 'avgCost') return baseLabel.replace('回本价', '持仓均价').replace('平均成本', '持仓均价');
    return (
      <span className="flex flex-col leading-tight">
        <span>{baseLabel.replace('均价', '回本价').replace('平均成本', '回本价')}</span>
        <span className="text-[10px] opacity-70">持仓均价</span>
      </span>
    );
  };

  const renderPriceValue = (breakEven: number, avgCost: number, smallClassName: string = "text-sm text-app-subtext") => {
    if (appSettings.priceDisplayMode === 'breakEven') return breakEven.toFixed(2);
    if (appSettings.priceDisplayMode === 'avgCost') return avgCost.toFixed(2);
    return (
      <span className="flex flex-col leading-tight">
        <span>{breakEven.toFixed(2)}</span>
        <span className={smallClassName}>{avgCost.toFixed(2)}</span>
      </span>
    );
  };

  const renderPriceDiff = (newBreakEven: number, oldBreakEven: number, newAvg: number, oldAvg: number) => {
    const diffBreakEven = newBreakEven - oldBreakEven;
    const diffAvg = newAvg - oldAvg;
    
    const renderSingleDiff = (diff: number) => {
      if (Math.abs(diff) < 0.001) return <div className="flex items-center h-4 text-xs text-app-subtext font-mono">-</div>;
      return (
        <div className={`flex items-center h-4 text-xs font-bold font-mono ${diff < 0 ? 'text-brand-red' : 'text-brand-green'}`}>
            {diff > 0 ? (
              <div className="w-0 h-0 border-l-[3px] border-l-transparent border-r-[3px] border-r-transparent border-b-[4px] border-b-current mr-1" />
            ) : (
              <div className="w-0 h-0 border-l-[3px] border-l-transparent border-r-[3px] border-r-transparent border-t-[4px] border-t-current mr-1" />
            )}
            {Math.abs(diff).toFixed(2)}
        </div>
      );
    };

    if (appSettings.priceDisplayMode === 'breakEven') return renderSingleDiff(diffBreakEven);
    if (appSettings.priceDisplayMode === 'avgCost') return renderSingleDiff(diffAvg);
    
    return (
      <div className="flex flex-col items-end leading-tight">
        {renderSingleDiff(diffBreakEven)}
        <div className="opacity-70 scale-90 origin-right">
          {renderSingleDiff(diffAvg)}
        </div>
      </div>
    );
  };

  // 云端上传/下载确认浮窗（黄金页与股息页完全共用同一套交互）：
  // 跟随触发按钮定位、上传展示本页文件的差异与体积、标题两侧隐藏下载、Enter/ESC、点外部关闭。
  const renderCloudConfirmPopover = () => {
    if (!cloudConfirm) return null;
    // 下载侧的差异对比结果（点击「差异对比」后才有）
    const downloadDiff = cloudConfirm === 'download' ? cloudDownloadDiff : null;
    // 上传 → 本地 vs 基线；下载 → 云端/本地 vs 基线。只展示有变更的文件
    const diffRows = (cloudConfirm === 'upload' ? cloudFileRows : downloadDiff?.rows ?? [])
      .filter((row) => row.dirty || row.cloudDirty);

    const isDiscarded = (side: 'local' | 'cloud', file: CloudFileName, paths?: DiffPathSeg[][]) =>
      !!paths && diffDiscards.some(d => diffDiscardKey(d.side, d.file, d.paths) === diffDiscardKey(side, file, paths));

    const isDiffEmpty = (row: CloudFileRow) => (row.items?.length ?? 0) + (row.cloudItems?.length ?? 0) === 0;

    const toggleDiscard = (side: 'local' | 'cloud', file: CloudFileName, paths: DiffPathSeg[][]) => {
      const key = diffDiscardKey(side, file, paths);
      setDiffDiscards(prev => prev.some(d => diffDiscardKey(d.side, d.file, d.paths) === key)
        ? prev.filter(d => diffDiscardKey(d.side, d.file, d.paths) !== key)
        : [...prev, { side, file, paths }]);
    };

    // 渲染一条差异（子条目递归展开）；本地来源用主题紫 + 「本地」标签，云端来源保持默认样式。
    // 只有"整条记录"级别的条目（unit）可丢弃，实体内部的细节字段不单独丢弃；
    // 若子条目本身已是记录级（如某只股票下的多条交易记录），则父条目不再提供整块丢弃。
    const renderDiffItems = (
      items: CloudDiffItem[],
      side: 'local' | 'cloud',
      file: CloudFileName,
      opts: { tagLocal: boolean; allowDiscard: boolean },
      depth = 0,
      muted = false,
    ): React.ReactNode => {
      const isLocal = side === 'local';
      return items.map((d, i) => {
        const children = d.children ?? [];
        const keptChildren = children.filter(c => !isDiscarded(side, file, c.paths));
        // 子条目全部被丢弃 → 整条（如"更新「五粮液」"）也不再展示
        if (children.length > 0 && keptChildren.length === 0) return null;
        const discarded = isDiscarded(side, file, d.paths);
        const dimmed = discarded || muted;
        const canDiscard = opts.allowDiscard && isLocal && !!d.unit && !!d.paths
          && !children.some(c => c.unit);
        const tone = dimmed
          ? 'text-app-subtext line-through opacity-40'
          : isLocal && opts.tagLocal
            ? (depth === 0 ? 'text-brand-indigo font-semibold' : 'text-brand-indigo')
            : depth > 0
              ? 'text-app-rowtext'
              : 'text-app-text font-semibold';
        return (
          <div key={`${depth}-${i}`}>
            <div className={`flex items-start gap-1 ${depth > 0 ? 'pl-4' : 'pl-2.5'} py-[3px]`}>
              {depth > 0
                ? <span className="mt-[6px] w-[3px] h-[3px] rounded-full shrink-0 bg-app-subtext opacity-50"></span>
                : <span className={`mt-[5px] w-[5px] h-[5px] rounded-full shrink-0 ${d.kind === 'add' ? 'bg-brand-green' : d.kind === 'remove' ? 'bg-brand-red' : 'bg-indigo-400'}`}></span>}
              <div className={`flex-1 min-w-0 text-[10px] leading-relaxed break-words [overflow-wrap:anywhere] ${tone}`}>
                {d.text}
              </div>
              {depth === 0 && isLocal && opts.tagLocal && (
                <span className="shrink-0 mt-[1px] text-[9px] leading-[14px] px-1 rounded bg-indigo-500/10 text-brand-indigo border border-indigo-500/20">本地</span>
              )}
              {canDiscard && (
                <button
                  type="button"
                  onClick={() => toggleDiscard(side, file, d.paths!)}
                  className={`shrink-0 mt-[1px] transition-colors ${discarded ? 'text-app-subtext hover:text-brand-green' : 'text-app-subtext hover:text-brand-red'}`}
                  title={discarded ? '恢复这一条' : '丢弃这一条（按旧基线回退）'}
                >
                  {discarded ? <RotateCcw size={10} /> : <X size={10} />}
                </button>
              )}
            </div>
            {children.length > 0 && renderDiffItems(children, side, file, opts, depth + 1, dimmed)}
          </div>
        );
      });
    };
    return (
    <div
      ref={stockActionPopRef}
      className="fixed z-[100] pointer-events-none"
      style={popoverLeft !== null
        ? { left: popoverLeft, top: popoverTop, maxWidth: 'calc(100vw - 24px)' }
        : { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', maxWidth: 'calc(100vw - 24px)' }}
    >
       <div
          ref={cloudConfirmRef}
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
          className={`bg-app-card border border-app-border shadow-[0_8px_30px_rgba(0,0,0,0.5)] rounded-xl p-3 flex flex-col items-center text-center pointer-events-auto ${cloudConfirm === 'upload' || downloadDiff ? 'w-[320px] max-w-full' : 'w-[200px] max-w-full'}`}>
          {/* 标题行：警告图标 + 标题，同一行、同一字号 */}
          <div className="relative w-full flex items-center justify-center gap-1.5 mb-2 whitespace-nowrap">
            <AlertTriangle size={14} className="text-indigo-400 shrink-0" />
            <span className="text-xs font-bold text-app-subtext">
              {cloudConfirm === 'upload' ? '确认上传' : '确认下载'}
            </span>
            {/* 左侧隐藏下载：美化后的本页云端文件（便于人工阅读） */}
            {cloudConfirm === 'upload' && (
              <div className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {cloudFileRows.map((row) => (
                  <button
                    key={row.file}
                    type="button"
                    onClick={() => downloadUploadFile(row.file, true)}
                    className="text-[10px] font-mono text-white/[0.01] hover:text-app-text transition-colors cursor-pointer select-none"
                    title={`下载美化后的 ${row.file}`}
                  >
                    {row.label}
                  </button>
                ))}
              </div>
            )}
            {/* 右侧隐藏下载：原始本页云端文件（与上传内容逐字节一致） */}
            {cloudConfirm === 'upload' && (
              <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                {cloudFileRows.map((row) => (
                  <button
                    key={row.file}
                    type="button"
                    onClick={() => downloadUploadFile(row.file, false)}
                    className="text-[10px] font-mono text-white/[0.01] hover:text-app-text transition-colors cursor-pointer select-none"
                    title={`下载原始 ${row.file}`}
                  >
                    {row.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {cloudConfirm === 'download' && !downloadDiff && (
            <p className="text-[10px] text-app-subtext mb-2 leading-tight whitespace-nowrap">将覆盖本地交易记录</p>
          )}
          {downloadDiff && (
            <p className="text-[10px] text-app-subtext mb-2 leading-tight">云端改动默认保留；紫色为本地的改动。行尾 × 可丢弃该条</p>
          )}
          {/* 差异明细：上传 = 本地 vs 基线；下载 = 云端 vs 基线（同一套渲染） */}
          {(cloudConfirm === 'upload' || downloadDiff) && (
            <div className="w-full max-h-[240px] overflow-y-auto custom-scrollbar text-left mb-2 border border-app-border rounded-lg bg-app-input divide-y divide-app-border">
              {diffRows.length === 0 ? (
                <div className="px-2 py-2 text-[10px] text-app-subtext leading-relaxed">云端与基线一致，没有新内容</div>
              ) : diffRows.map((row) => (
                <div key={row.file} className="px-2 py-2">
                  {/* 文件标题行：中文名 + 体积（仅上传） + 状态（体积贴着状态左侧） */}
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="w-[7px] h-[7px] rounded-full shrink-0 bg-indigo-400"></span>
                    <span className="text-[11px] font-bold text-app-text">{row.label}</span>
                    <span className="ml-auto flex items-center gap-1.5 whitespace-nowrap">
                      {cloudConfirm === 'upload' && (
                        <span className="text-[10px] text-app-subtext">
                          {cloudFileSizes?.[row.file] !== undefined
                            ? formatByteSize(cloudFileSizes[row.file]!)
                            : '计算中…'}
                        </span>
                      )}
                      <span className="text-[10px] text-indigo-400">
                        {cloudConfirm === 'upload'
                          ? (row.firstTime ? '首次上传' : '待上传')
                          : (row.firstTime
                              ? '云端首次上传'
                              : [row.cloudDirty ? '云端有更新' : '', row.dirty ? '本地有改动' : ''].filter(Boolean).join(' · '))}
                      </span>
                    </span>
                  </div>
                  {/* 差异明细：上传 = 本地 vs 基线；下载 = 云端 vs 基线 + 本地 vs 基线 */}
                  {row.firstTime ? (
                    <div className="text-[10px] text-app-subtext leading-relaxed pl-2.5">
                      {cloudConfirm === 'upload' ? '首次上传，暂无可对比的历史备份' : '云端首次上传，暂无可对比的历史备份'}
                    </div>
                  ) : isDiffEmpty(row) ? (
                    <div className="text-[10px] text-app-subtext leading-relaxed pl-2.5">内容有更新</div>
                  ) : (
                    <>
                      {cloudConfirm === 'upload'
                        ? renderDiffItems(row.items ?? [], 'local', row.file, { tagLocal: false, allowDiscard: false })
                        : (
                          <>
                            {renderDiffItems(row.cloudItems ?? [], 'cloud', row.file, { tagLocal: false, allowDiscard: true })}
                            {renderDiffItems(row.items ?? [], 'local', row.file, { tagLocal: true, allowDiscard: true })}
                          </>
                        )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className={`${downloadDiff ? 'flex' : 'grid grid-cols-2'} gap-1.5 w-full`}>
            {downloadDiff ? (
              <button
                onClick={handleApplyDownloadDiff}
                className="flex-1 py-1.5 rounded-lg text-[11px] text-white font-bold transition-opacity hover:opacity-90 bg-indigo-600"
                title="把面板内容（含被丢弃条目的回退）写回本地，并把结果作为新基线"
              >
                覆盖本地
              </button>
            ) : cloudConfirm === 'download' ? (
              <>
                <button
                  onClick={handleDownloadDiff}
                  disabled={isDiffLoading}
                  className="py-1.5 rounded-lg border border-app-border text-[11px] text-app-text hover:bg-app-input transition-colors font-medium disabled:opacity-50"
                  title="只读取云端数据做差异对比，不覆盖本地"
                >
                  {isDiffLoading ? '读取中…' : '差异对比'}
                </button>
                <button
                  onClick={handleCloudDownload}
                  className="py-1.5 rounded-lg text-[11px] text-white font-bold transition-opacity hover:opacity-90 bg-indigo-600"
                >
                  确定
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={closeCloudConfirm}
                  className="py-1.5 rounded-lg border border-app-border text-[11px] text-app-subtext hover:bg-app-input transition-colors font-medium"
                >
                  取消
                </button>
                <button
                  onClick={handleCloudUpload}
                  className="py-1.5 rounded-lg text-[11px] text-white font-bold transition-opacity hover:opacity-90 bg-indigo-600"
                >
                  确定
                </button>
              </>
            )}
          </div>
          <div
            className="absolute -top-1.5 w-3 h-3 bg-app-card border-l border-t border-app-border rotate-45"
            style={arrowLeft !== null ? { left: arrowLeft - 6 } : { left: '50%', transform: 'translateX(-50%) rotate(45deg)' }}
          ></div>
       </div>
    </div>
    );
  };

  const renderActionButtons = () => (
    <div className="relative">
      {renderCloudConfirmPopover()}

      <div className="flex gap-1.5 lg:gap-2">
          <button 
              onClick={() => openSettings('general')}
              className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-app-text hover:border-app-text transition-colors w-7 h-7"
              title="设置"
            >
              <Settings size={16} />
          </button>
          
          <button 
              onClick={(e) => { cloudAnchorRef.current = e.currentTarget; cloudConfirmPinnedRef.current = true; if (cloudConfirm !== 'download') { snapPopoverToAnchor(200, 150); requestCloudAction('download'); } }}
              onMouseEnter={(e) => hoverEnterConfirm(e, 'download')}
              onMouseLeave={hoverLeaveConfirm}
              disabled={isDownloading || downloadSuccess}
              className={`flex items-center justify-center bg-app-card border border-app-border rounded-md transition-all w-7 h-7 ${downloadSuccess ? 'text-brand-green border-brand-green bg-brand-green/10' : 'text-indigo-400 hover:text-indigo-400 hover:border-indigo-500'} disabled:opacity-30`}
              aria-label="从云端下载"
            >
              {isDownloading ? (
                <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"></div>
              ) : downloadSuccess ? (
                <CheckCircle2 size={16} className="animate-in zoom-in duration-300" />
              ) : (
                <CloudDownload size={16} />
              )}
          </button>

          {goldFileDirty && (
            <button 
                onClick={(e) => { cloudAnchorRef.current = e.currentTarget; cloudConfirmPinnedRef.current = true; if (cloudConfirm !== 'upload') requestStockUpload(); }}
                onMouseEnter={(e) => hoverEnterConfirm(e, 'upload')}
                onMouseLeave={hoverLeaveConfirm}
                disabled={isSyncing || uploadSuccess}
                className={`flex items-center justify-center bg-app-card border border-app-border rounded-md transition-all w-7 h-7 ${uploadSuccess ? 'text-brand-green border-brand-green bg-brand-green/10' : 'text-app-subtext hover:text-app-text hover:border-app-border'} disabled:opacity-30`}
                aria-label="上传到云端"
              >
                 {isSyncing ? (
                   <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"></div>
                 ) : uploadSuccess ? (
                   <CheckCircle2 size={16} className="animate-in zoom-in duration-300" />
                 ) : (
                   <CloudUpload size={16} />
                 )}
            </button>
          )}

          <button 
              onClick={handleExportClick}
              disabled={trades.length === 0}
              className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-app-text hover:border-app-text transition-colors disabled:opacity-50 w-7 h-7"
              title="导出数据"
            >
              <Download size={16} />
          </button>

          <button 
              onClick={handleImportClick} 
              className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-app-text hover:border-app-text transition-colors w-7 h-7"
              title="导入数据"
            >
              <Upload size={16} />
          </button>

          <button 
              onClick={requestReset} 
              className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-red-400 hover:border-red-400 transition-colors w-7 h-7"
              title="重置"
            >
              <RefreshCcw size={16} />
          </button>
      </div>
    </div>
  );

  // 云端上传按钮独立渲染：由股息率页面放在按钮排最左侧，保证它始终在最左
  const renderStockUploadButton = () => (
    stockCloudDirty ? (
      <button 
        onClick={(e) => { cloudAnchorRef.current = e.currentTarget; cloudConfirmPinnedRef.current = true; if (cloudConfirm !== 'upload') requestStockUpload(); }}
        onMouseEnter={(e) => hoverEnterConfirm(e, 'upload')}
        onMouseLeave={hoverLeaveConfirm}
        disabled={isSyncing || uploadSuccess}
        className={`flex items-center justify-center bg-app-card border border-app-border rounded-md transition-all w-7 h-7 ${uploadSuccess ? 'text-brand-green border-brand-green bg-brand-green/10' : 'text-app-subtext hover:text-app-text hover:border-app-border'} disabled:opacity-30`}
        aria-label="上传到云端"
      >
        {isSyncing ? (
          <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"></div>
        ) : uploadSuccess ? (
          <CheckCircle2 size={16} className="animate-in zoom-in duration-300" />
        ) : (
          <CloudUpload size={16} />
        )}
      </button>
    ) : null
  );

  // 交易备忘录按钮独立渲染：由股息率页面放在加号按钮左侧
  const renderStockMemoButton = () => (
    <button 
        onClick={() => setShowMemoModal(true)}
        className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-app-text hover:border-app-border transition-colors w-7 h-7"
        title="交易备忘录"
      >
        <NotepadText size={16} />
    </button>
  );

  const renderStockActionButtons = () => (
    <div ref={stockActionWrapperRef} className="relative">
      <div className="flex justify-end gap-0.5 sm:gap-1.5 lg:gap-2 shrink-0">
          <button 
              onClick={() => setIsAddingStock(true)}
              className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-app-text hover:border-app-border transition-colors w-7 h-7"
              title="添加股票"
            >
              <SquarePlus size={16} />
          </button>
          <button 
              onClick={(e) => { cloudAnchorRef.current = e.currentTarget; cloudConfirmPinnedRef.current = true; if (cloudConfirm !== 'download') { snapPopoverToAnchor(200, 150); requestCloudAction('download'); } }}
              onMouseEnter={(e) => hoverEnterConfirm(e, 'download')}
              onMouseLeave={hoverLeaveConfirm}
              disabled={isDownloading || downloadSuccess}
              className={`flex items-center justify-center bg-app-card border border-app-border rounded-md transition-all w-7 h-7 ${downloadSuccess ? 'text-brand-green border-brand-green bg-brand-green/10' : 'text-app-subtext hover:text-app-text hover:border-app-border'} disabled:opacity-30`}
              aria-label="从云端下载"
            >
              {isDownloading ? (
                <div className="w-3.5 h-3.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"></div>
              ) : downloadSuccess ? (
                <CheckCircle2 size={16} className="animate-in zoom-in duration-300" />
              ) : (
                <CloudDownload size={16} />
              )}
          </button>
          <button 
              onClick={() => setShowRequestStats(prev => !prev)}
              className={`flex items-center justify-center bg-app-card border rounded-md transition-all w-7 h-7 ${
                showRequestStats 
                  ? 'border-app-border text-indigo-400' 
                  : 'border-app-border text-app-subtext hover:text-app-text hover:border-app-border'
              }`}
              title={showRequestStats ? '隐藏请求统计' : '显示请求统计'}
            >
              <BarChart3 size={16} />
          </button>
          <button 
              onClick={() => setShowStockAccountPage(prev => !prev)}
              className={`flex items-center justify-center bg-app-card border rounded-md transition-all w-7 h-7 ${
                showStockAccountPage 
                  ? 'border-app-border text-indigo-400' 
                  : 'border-app-border text-app-subtext hover:text-app-text hover:border-app-border'
              }`}
              title={showStockAccountPage ? '关闭对账单' : '对账单'}
            >
              <Sheet size={16} />
          </button>
          <button 
              {...stockHeaderSettingsLongPress.bind}
              onContextMenu={(e) => { e.preventDefault(); stockHeaderSettingsLongPress.trigger(); }}
              onClick={() => {
                // 长按已收起这一排按钮：这次 click 只做收尾，不再打开设置弹窗
                if (stockHeaderSettingsLongPress.swallowClick()) return;
                openSettings('general');
              }}
              className="flex items-center justify-center bg-app-card border border-app-border text-app-subtext rounded-md hover:text-app-text hover:border-app-border transition-colors w-7 h-7"
              title="设置（长按收起这一排按钮）"
            >
              <Settings size={16} />
          </button>
      </div>
    </div>
  );

  return (
    <div 
      className={`${currentPage === 'gold' ? 'min-h-screen pb-4 md:pb-8' : 'h-[calc(100dvh+6px)] overflow-hidden pb-0'} bg-app-bg text-app-text font-sans pt-1 md:pt-2 px-4 md:px-8 flex justify-center relative transition-colors duration-300`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <CloudSettingsModal 
        isOpen={isSettingsOpen} 
        onClose={() => setIsSettingsOpen(false)}
        githubConfig={githubConfig}
        appSettings={appSettings}
        stockSettings={stockSettings}
        currentPage={currentPage === 'gold' ? 'gold' : 'stock'}
        onSave={handleSaveSettings}
        initialTab={settingsDefaultTab}
        divRateHoverEnabled={divRateHoverEnabled}
        onDivRateHoverEnabledChange={changeDivRateHoverEnabled}
        popupBackdropEnabled={popupBackdropEnabled}
        onPopupBackdropEnabledChange={changePopupBackdropEnabled}
        theme={theme}
        onToggleTheme={toggleTheme}
        onResetStockData={() => setStockResetSignal(s => s + 1)}
      />

      {showExportModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setShowExportModal(false)}>
          <div className="bg-app-card border border-app-border rounded-xl w-full max-w-sm shadow-2xl relative p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-app-text">导出数据</h3>
              <button onClick={() => setShowExportModal(false)} className="text-app-subtext hover:text-app-text transition-colors"><X size={20} /></button>
            </div>
            <form onSubmit={confirmExport} className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm text-app-subtext font-medium">文件名称</label>
                <div className="flex items-center relative">
                  <input type="text" value={exportFileName} onChange={(e) => setExportFileName(e.target.value)} className="w-full bg-app-input border border-app-border rounded-lg pl-3 pr-14 py-2 text-app-text focus:border-brand-yellow outline-none transition-all font-mono text-sm" autoFocus />
                  <span className="absolute right-3 text-app-subtext text-xs pointer-events-none">.json</span>
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="button" onClick={() => setShowExportModal(false)} className="flex-1 py-2.5 rounded-lg border border-app-border text-app-subtext hover:bg-app-input hover:text-app-text font-medium text-sm">取消</button>
                <button type="submit" disabled={!exportFileName.trim()} className={`flex-1 py-2.5 rounded-lg ${PRIMARY_BTN_CLS} font-bold text-sm disabled:opacity-50`}>确认导出</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showResetConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setShowResetConfirm(false)}>
          <div className="bg-app-card border border-app-border rounded-xl w-full max-sm shadow-2xl relative p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
             <div className="flex justify-between items-center">
               <h3 className="text-lg font-bold text-app-text">确认重置</h3>
                <button onClick={() => setShowResetConfirm(false)} className="text-app-subtext hover:text-app-text transition-colors"><X size={20} /></button>
             </div>
             <p className="text-app-subtext text-sm leading-relaxed">确定要清空所有交易记录和临时输入吗？<br/><span className="text-brand-red font-bold">此操作无法撤销。</span></p>
             <div className="flex gap-2 pt-2">
                <button onClick={() => setShowResetConfirm(false)} className="flex-1 py-2.5 rounded-lg border border-app-border text-app-subtext hover:bg-app-input hover:text-app-text font-medium text-sm">取消</button>
                <button onClick={confirmReset} className="flex-1 py-2.5 rounded-lg bg-brand-red text-white hover:bg-red-500 font-bold text-sm">确认重置</button>
              </div>
          </div>
        </div>
      )}

      {showFxModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setShowFxModal(false)}>
          <FxConverterCard
            marketPrice={marketPrice}
            onMarketPriceChange={handleMarketPriceChange}
            effectiveFxRate={effectiveFxRate}
            fxLoading={fxLoading}
            fxError={fxError}
            onRefresh={() => { setFxRateTime(0); fetchFxRate(); }}
            onClose={() => setShowFxModal(false)}
            breakEvenPrice={currentPosition.breakEvenPrice}
            avgCost={currentPosition.avgCost}
            ozPerGram={OZ_PER_GRAM}
            touchMode={appSettings.touchMode}
            priceStep={appSettings.priceStep}
          />
        </div>
      )}

      {isDragging && (
        <div className="absolute inset-0 bg-brand-yellow/10 backdrop-blur-sm z-50 flex items-center justify-center border-4 border-dashed border-brand-yellow m-4 rounded-3xl pointer-events-none text-center">
           <div><FileJson size={64} className="mx-auto text-brand-yellow mb-4" /><h3 className="text-2xl font-bold text-app-text">松开以导入数据</h3></div>
        </div>
      )}

      <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept=".json" />

      <div className={`max-w-[1400px] w-full flex flex-col ${currentPage === 'gold' ? 'pb-12' : 'h-full min-h-0 pb-0'}`}>
        {currentPage === 'gold' && (
        <header className="mb-6 flex items-end justify-between gap-4">
          <h1
            {...titleLongPress.bind}
            onContextMenu={(e) => e.preventDefault()}
            className={`text-3xl font-bold tracking-wide select-none ${import.meta.env.DEV ? 'text-orange-400' : 'text-app-subtext'}`}
          >黄金交易模拟{import.meta.env.DEV ? ' debug' : ''}</h1>
          <div className="flex items-center gap-3">{renderActionButtons()}</div>
        </header>
        )}

        {currentPage === 'gold' ? (
          <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6 items-start">
            <div className="lg:col-span-8 flex flex-col gap-6 order-2 lg:order-1">
               <div className="space-y-3">
                  <div className="flex items-center gap-2 text-app-subtext pl-1"><Wallet size={16} /><h3 className="font-medium text-sm">持仓详情</h3></div>
                  <div className="bg-app-card border border-app-border rounded-xl p-6 shadow-sm grid grid-cols-2 md:grid-cols-3 gap-4">
                      <div className="bg-app-bg p-3 rounded-lg border border-app-border flex flex-col justify-center gap-1.5 transition-colors relative group hover:border-indigo-500/50 focus-within:border-indigo-500">
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">总资金</span>
                              {isEditingCapital ? (
                                  <input 
                                      autoFocus
                                      type="number" 
                                      value={appSettings.totalCapital || ''} 
                                      onChange={(e) => handleSettingsUpdate({ totalCapital: parseFloat(e.target.value) || 0 })} 
                                      onBlur={() => setIsEditingCapital(false)}
                                      placeholder="0.00" 
                                      className="no-spinners text-sm font-bold text-app-text font-mono bg-transparent border-none p-0 text-right outline-none w-24" 
                                  />
                              ) : (
                                  <span 
                                      onClick={() => setIsEditingCapital(true)}
                                      className="text-sm font-bold font-mono text-app-text cursor-pointer hover:text-indigo-400 transition-colors"
                                  >
                                      {appSettings.totalCapital ? appSettings.totalCapital.toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '0.00'}
                                  </span>
                              )}
                          </div>
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">可用资金</span>
                              <span className="text-sm font-bold font-mono text-app-text">
                                  {appSettings.totalCapital ? (appSettings.totalCapital - currentPosition.totalCost).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '--'}
                              </span>
                          </div>
                      </div>
                      <div className="bg-app-bg p-3 rounded-lg border border-app-border flex flex-col justify-center gap-1.5">
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">持仓净值</span>
                              <span className="text-sm font-bold font-mono text-app-text">
                                  {marketPrice ? (currentPosition.grams * (parseFloat(marketPrice) || 0)).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '--'}
                              </span>
                          </div>
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">持仓数量</span>
                              <span className="text-sm font-bold font-mono text-app-text">{currentPosition.grams.toFixed(2)} 克</span>
                          </div>
                      </div>
                      <div className="bg-app-bg p-3 rounded-lg border border-app-border flex flex-col justify-center gap-1.5">
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">持仓总投入</span>
                              <span className="text-sm font-bold font-mono text-app-text">
                                  {currentPosition.totalCost.toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}
                              </span>
                          </div>
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">仓位占比</span>
                              <span className="text-sm font-bold font-mono text-app-text">
                                  {appSettings.totalCapital && appSettings.totalCapital > 0 ? ((currentPosition.totalCost / appSettings.totalCapital) * 100).toFixed(1) + '%' : '--'}
                              </span>
                          </div>
                      </div>
                      <div className="bg-app-bg p-3 rounded-lg border border-app-border flex flex-col justify-center gap-1.5">
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">浮动盈亏</span>
                              <span className={`text-sm font-bold font-mono ${floatingPnL >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>{marketPrice ? (floatingPnL > 0 ? '+' : '') + floatingPnL.toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '--'}</span>
                          </div>
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">已实现盈亏</span>
                              <span className={`text-sm font-bold font-mono ${currentPosition.realizedPnL >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>{currentPosition.realizedPnL >= 0 ? '+' : ''}{currentPosition.realizedPnL.toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span>
                          </div>
                      </div>
                      <div 
                          onClick={openFxModal}
                          className="bg-app-bg p-3 rounded-lg border border-app-border flex flex-col justify-center gap-1.5 cursor-pointer hover:border-brand-yellow/50 transition-colors"
                      >
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">回本价</span>
                              <span className={`text-sm font-bold font-mono ${parseFloat(marketPrice) > currentPosition.breakEvenPrice ? 'text-brand-red' : parseFloat(marketPrice) < currentPosition.breakEvenPrice ? 'text-brand-green' : 'text-app-text'}`}>{currentPosition.breakEvenPrice.toFixed(2)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                              <span className="text-[11px] text-app-subtext">持仓均价</span>
                              <span className={`text-sm font-bold font-mono ${parseFloat(marketPrice) > currentPosition.avgCost ? 'text-brand-red' : parseFloat(marketPrice) < currentPosition.avgCost ? 'text-brand-green' : 'text-app-text'}`}>{currentPosition.avgCost.toFixed(2)}</span>
                          </div>
                      </div>
                      <div className="bg-app-bg p-3 rounded-lg border border-app-border relative group hover:border-brand-yellow/50 focus-within:border-brand-yellow transition-colors">
                          <PriceQuoteBlock
                            bordered={false}
                            marketPrice={marketPrice}
                            onMarketPriceChange={handleMarketPriceChange}
                            effectiveFxRate={effectiveFxRate}
                            ozPerGram={OZ_PER_GRAM}
                            touchMode={appSettings.touchMode}
                            rmbStep={appSettings.priceStep}
                            usdStep={50}
                            headerAction={
                              <button
                                onClick={refreshLondonGoldPrice}
                                disabled={goldPriceLoading}
                                title="拉取最新伦敦金价，同时填入人民币与美元价"
                                className="text-app-subtext hover:text-brand-yellow transition-colors disabled:opacity-60 cursor-pointer select-none p-0.5"
                              >
                                <RefreshCw size={14} className={goldPriceLoading ? 'animate-spin' : ''} />
                              </button>
                            }
                          />
                          {goldPriceError && <div className="text-[11px] text-orange-400 mt-1">{goldPriceError}</div>}
                      </div>
                  </div>
               </div>
               <div className="space-y-3">
                 <div className="flex items-center gap-2 text-app-subtext pl-1"><History size={16} /><h3 className="font-medium text-sm">成交记录</h3></div>
                 <TradeList trades={trades} onDelete={deleteTrade} onUpdate={updateTrade} onReorder={handleReorderTrades} settings={appSettings} onSettingsChange={handleSettingsUpdate} />
               </div>
               <div className="bg-app-card border border-app-border rounded-xl p-4 transition-colors">
                 <div className="flex items-center gap-2 mb-3">
                   <BarChart3 size={16} className="text-indigo-400"/>
                   <h3 className="text-app-text font-medium text-sm">数据分析</h3>
                 </div>
                 
                 {/* 税费统计 */}
                 <div className="mb-4 p-3 bg-app-input rounded-lg border border-app-border">
                   <div className="text-sm text-app-subtext font-bold mb-2">税费统计<span className="text-xs opacity-70">（未计入盈亏）</span></div>
                   <div className="grid grid-cols-2 gap-1.5 text-xs">
                     <div className="flex items-center gap-2">
                       <span className="text-app-subtext w-16">买入笔数：</span>
                       <span className="text-app-text font-mono font-medium">{taxFeeStats.buyCount}</span>
                     </div>
                     <div className="flex items-center gap-2">
                       <span className="text-app-subtext w-16">卖出笔数：</span>
                       <span className="text-app-text font-mono font-medium">{taxFeeStats.sellCount}</span>
                     </div>
                     <div className="flex items-center gap-2">
                       <span className="text-app-subtext w-16">买入税费：</span>
                       <span className="text-app-text font-mono font-medium">{taxFeeStats.buyTaxFeeTotal.toFixed(2)}元</span>
                     </div>
                     <div className="flex items-center gap-2">
                       <span className="text-app-subtext w-16">卖出税费：</span>
                       <span className="text-app-text font-mono font-medium">{taxFeeStats.sellTaxFeeTotal.toFixed(2)}元</span>
                     </div>
                     <div className="col-span-2 flex items-center gap-2 pt-1 border-t border-app-border">
                       <span className="text-app-subtext w-16 font-medium">总税费：</span>
                       <span className="text-app-text font-mono font-bold">{taxFeeStats.totalTaxFee.toFixed(2)}元</span>
                     </div>
                   </div>
                 </div>
                 
                 {/* 收益率统计 */}
                 <div className="mb-4 p-3 bg-app-input rounded-lg border border-app-border">
                   <div className="text-sm text-app-subtext font-bold mb-2">收益率统计</div>
                   {returnRateStats.floatingReturnRate === null ? (
                     <div className="text-xs text-app-subtext italic text-center py-2">
                       请在设置中填写总资金以计算收益率
                     </div>
                   ) : (
                     <div className="flex flex-col gap-1.5 text-xs">
                       <div className="flex items-center gap-2">
                         <span className="text-app-subtext whitespace-nowrap">浮动盈亏收益率：</span>
                         <span className={`font-mono font-bold ${floatingPnL >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                           {returnRateStats.floatingReturnRate >= 0 ? '+' : ''}{returnRateStats.floatingReturnRate.toFixed(2)}%
                         </span>
                       </div>
                       <div className="flex items-center gap-2">
                         <span className="text-app-subtext whitespace-nowrap">已实现盈亏收益率：</span>
                         <span className={`font-mono font-bold ${currentPosition.realizedPnL >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                           {returnRateStats.realizedReturnRate >= 0 ? '+' : ''}{returnRateStats.realizedReturnRate.toFixed(2)}%
                         </span>
                       </div>
                       <div className="flex items-center gap-2 pt-1 border-t border-app-border">
                         <span className="text-app-subtext whitespace-nowrap font-medium">总体收益率：</span>
                         <span className={`font-mono font-bold text-sm ${returnRateStats.totalReturnRate >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                           {returnRateStats.totalReturnRate >= 0 ? '+' : ''}{returnRateStats.totalReturnRate.toFixed(2)}%
                         </span>
                       </div>
                     </div>
                   )}
                 </div>

                 {/* 标签统计 */}
                 <div className="p-3 bg-app-input rounded-lg border border-app-border">
                   <div className="text-sm text-app-subtext font-bold mb-2 flex items-center gap-1.5"><Tags size={14} />标签统计<span className="text-xs opacity-70">（按标签统计买卖金额与成交收益）</span></div>
                   {availableTagOptions.length === 0 ? (
                     <div className="text-xs text-app-subtext italic text-center py-2">暂无标签，请在成交记录中先为记录添加标签</div>
                   ) : (
                     <>
                       <div className="flex items-center gap-2 mb-2">
                         <span className="text-app-subtext text-xs whitespace-nowrap">选择标签：</span>
                         <div className="flex flex-wrap gap-1.5">
                           {availableTagOptions.map(tag => {
                             const key = analysisTagColorKey(tag, appSettings.tagColors);
                             const style = analysisTagStyle(key);
                             const selected = selectedAnalysisTags.includes(tag);
                             return (
                               <button
                                 key={tag}
                                 onClick={() => toggleAnalysisTag(tag)}
                                 className={`inline-flex items-center justify-center px-1.5 h-[22px] rounded text-[10px] font-medium min-w-[22px] border transition-all ${style.bg} ${style.text} ${style.border} ${selected ? 'opacity-100 ring-2 ring-offset-1 ring-offset-app-input ring-current' : 'opacity-60 hover:opacity-100'}`}
                                 title={selected ? `点击取消「${tag}」` : `点击选择「${tag}」`}
                               >
                                 {tag}
                               </button>
                             );
                           })}
                         </div>
                       </div>
                       {selectedAnalysisTags.length === 0 ? (
                         <div className="text-xs text-app-subtext italic text-center py-1.5">请至少选择一个标签查看统计</div>
                       ) : (
                         <div className="flex flex-col gap-1.5 text-xs pt-1 border-t border-app-border">
                           {[
                             { label: '买入', amount: tagStats.totalBuyAmount, grams: tagStats.totalBuyGrams, count: selectedAnalysisTags.map(t => tagStats.agg[t].buyCount).reduce((a, b) => a + b, 0) },
                             { label: '卖出', amount: tagStats.totalSellAmount, grams: tagStats.totalSellGrams, count: selectedAnalysisTags.map(t => tagStats.agg[t].sellCount).reduce((a, b) => a + b, 0) },
                           ].map(row => (
                             <div key={row.label} className="flex items-baseline gap-2 flex-wrap">
                               <span className="text-app-subtext whitespace-nowrap">{row.label}：</span>
                               <span className="font-mono text-app-text whitespace-nowrap">{row.count}<span className="text-app-subtext/70 ml-0.5">笔</span></span>
                               <span className="font-mono text-app-text whitespace-nowrap">{fmtGrams(row.grams)}<span className="text-app-subtext/70 ml-0.5">克</span></span>
                               <span className="font-mono font-medium text-app-text whitespace-nowrap">{fmtAmount(row.amount)}<span className="text-app-subtext/70 ml-0.5">元</span></span>
                             </div>
                           ))}
                           <div className="flex items-center gap-4 pt-1 border-t border-app-border">
                             <div className="flex items-center gap-2">
                               <span className="text-app-subtext whitespace-nowrap font-medium">成交收益：</span>
                               <span className={`font-mono font-bold text-sm ${tagStats.profit >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                                 {tagStats.profit >= 0 ? '+' : ''}{fmtAmount(tagStats.profit)}
                               </span>
                             </div>
                             <div className="flex items-center gap-2">
                               <span className="text-app-subtext whitespace-nowrap font-medium">每克收益：</span>
                               {tagStats.perGramProfit === null ? (
                                 <span className="font-mono font-bold text-sm text-app-subtext">-</span>
                               ) : (
                                 <span className={`font-mono font-bold text-sm ${tagStats.perGramProfit >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                                   {tagStats.perGramProfit >= 0 ? '+' : ''}{fmtAmount(tagStats.perGramProfit)}
                                 </span>
                               )}
                             </div>
                           </div>
                         </div>
                       )}
                     </>
                   )}
                 </div>
               </div>
            </div>

            <div className="lg:col-span-4 lg:col-start-9 order-1 lg:order-2 lg:sticky lg:top-6 space-y-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-app-subtext pl-1"><TrendingUp size={16} /><h3 className="font-medium text-sm">模拟交易</h3></div>
                <div className="bg-app-card border border-app-border rounded-xl overflow-hidden shadow-2xl flex flex-col">
                  <button 
                    onClick={() => setActiveSimPanel(prev => prev === 'manual' ? 'none' : 'manual')}
                    className="flex items-center justify-between p-3 bg-app-input/50 hover:bg-app-hover transition-colors"
                  >
                    <div className="flex items-center gap-2 text-app-text font-medium text-sm">
                      <Activity size={16} className={previewType === 'BUY' ? 'text-brand-red' : 'text-brand-green'} />
                      交易窗口
                    </div>
                    <ChevronDown size={16} className={`text-app-subtext transition-transform ${activeSimPanel === 'manual' ? 'rotate-180' : ''}`} />
                  </button>
                  
                  {activeSimPanel === 'manual' && (
                    <div className="p-4 flex flex-col gap-3 border-t border-app-border">
                      {/* 买入/卖出切换 */}
                      <div className="grid grid-cols-2 p-1 bg-app-input rounded-lg">
                        <button onClick={() => changeOrderType('BUY')} className={`py-2 pr-2 rounded-md text-sm font-bold flex items-center justify-center transition-all ${previewType === 'BUY' ? 'bg-brand-red text-white shadow-lg shadow-brand-red/20' : 'text-app-subtext hover:text-app-text'}`}>
                          <span className="inline-flex items-center gap-2"><TrendingUp size={16} />买入</span>
                        </button>
                        <button onClick={() => changeOrderType('SELL')} className={`py-2 pr-2 rounded-md text-sm font-bold flex items-center justify-center transition-all ${previewType === 'SELL' ? 'bg-brand-green text-white shadow-lg shadow-brand-green/20' : 'text-app-subtext hover:text-app-text'}`}>
                          <span className="inline-flex items-center gap-2"><TrendingDown size={16} />卖出</span>
                        </button>
                      </div>
                      {/* 价格和数量输入 */}
                      <div className="grid grid-cols-2 gap-2">
                        <InputGroup 
                          label="价格 (元/克)" 
                          value={inputs.price} 
                          onChange={(v) => handleInputChange('price', v)} 
                          placeholder="0.00" 
                          step={appSettings.priceStep}
                          snapStep
                          touchMode={appSettings.touchMode} 
                          onEnter={handlePriceEnter}
                          inputRef={priceInputRef}
                          onTypeSwitch={handleTypeSwitch}
                          onTab={handlePriceTab}
                        />
                        <InputGroup 
                          label="数量 (克)" 
                          value={inputs.grams} 
                          onChange={(v) => handleInputChange('grams', v)} 
                          placeholder="0.00" 
                          step={appSettings.gramsStep} 
                          isQuantity={true}
                          touchMode={appSettings.touchMode} 
                          onEnter={handleGramsEnter}
                          inputRef={gramsInputRef}
                          onTypeSwitch={handleTypeSwitch}
                          onTab={handleGramsTab}
                        />
                      </div>
                      {/* 成交后预估模块 */}
                      <div className="bg-app-input/30 rounded-xl p-4 border border-app-border space-y-3">
                          <div className="flex justify-between items-start">
                              <div>
                                  <span className="text-[10px] font-bold text-app-subtext uppercase block mb-1">{renderPriceLabel('成交后均价预估')}</span>
                                  <div className="flex items-baseline gap-1.5"><span className="text-3xl font-bold text-app-text tracking-tight font-mono">{renderPriceValue(simulation.newBreakEvenPrice, simulation.newAvgCost, "text-sm text-app-subtext font-bold")}</span><span className="text-[10px] text-app-subtext font-bold">¥</span></div>
                              </div>
                              <div className="flex items-center gap-1.5 self-end">
                                  <span className="text-[10px] text-app-subtext font-medium opacity-80">较当前</span>
                                  {renderPriceDiff(simulation.newBreakEvenPrice, currentPosition.breakEvenPrice, simulation.newAvgCost, currentPosition.avgCost)}
                              </div>
                          </div>
                          <div className="h-px bg-white/5 w-full" />
                          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                              <div>
                                  <p className="text-app-subtext text-[10px] font-medium">预计总持仓 (金额)</p>
                                  <div className="flex flex-col">
                                      <div className="flex items-baseline gap-1">
                                          <span className="text-lg font-bold text-app-text font-mono">{simulation.totalInvestment.toLocaleString('zh-CN', {maximumFractionDigits:0})}</span>
                                          <span className="text-[10px] text-app-subtext">¥</span>
                                      </div>
                                      <div className="flex items-center gap-1.5 mt-0.5">
                                          <span className="text-[10px] text-app-subtext font-medium opacity-80">较当前</span>
                                          {Math.abs(simulation.totalValueChange) > 0.001 ? (
                                          <div className={`flex items-center h-4 text-xs font-bold font-mono ${simulation.totalValueChange > 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                                              {simulation.totalValueChange > 0 ? (
                                                <div className="w-0 h-0 border-l-[3px] border-l-transparent border-r-[3px] border-r-transparent border-b-[4px] border-b-current mr-1" />
                                              ) : (
                                                <div className="w-0 h-0 border-l-[3px] border-l-transparent border-r-[3px] border-r-transparent border-t-[4px] border-t-current mr-1" />
                                              )}
                                              {Math.abs(simulation.totalValueChange).toFixed(2)}%
                                          </div>
                                          ) : (
                                          <div className="flex items-center h-4 text-xs text-app-subtext font-mono">-</div>
                                          )}
                                      </div>
                                  </div>
                              </div>
                              <div className="text-right">
                                  <p className="text-app-subtext text-[10px] font-medium">本次交易额</p>
                                  <div className="flex items-baseline gap-1 justify-end">
                                      <span className="text-lg font-bold text-app-text font-mono">{((parseFloat(inputs.price)||0) * (parseFloat(inputs.grams)||0)).toLocaleString('zh-CN', {maximumFractionDigits:0})}</span>
                                      <span className="text-[10px] text-app-subtext">¥</span>
                                  </div>
                              </div>
                              {previewType === 'SELL' && simulation.projectedPnL !== undefined && (<div className="col-span-2 border-t border-white/[0.03] pt-2 flex justify-between items-center"><span className="text-app-subtext text-[10px] font-bold">预计本次盈亏：</span><span className={`font-mono font-bold text-sm ${simulation.projectedPnL >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>{simulation.projectedPnL >= 0 ? '+' : ''}{simulation.projectedPnL.toFixed(2)}</span></div>)}
                          </div>
                          {inputs.grams && inputs.price && (
                            <CostChart currentValue={currentPosition.totalCost} newValue={simulation.totalInvestment} />
                          )}
                      </div>
                      {/* 成交按钮 */}
                      <button onClick={executeTrade} disabled={!inputs.price || !inputs.grams} className={`w-full py-2.5 rounded-lg font-semibold text-base flex items-center justify-center gap-2 transform active:scale-[0.98] disabled:opacity-50 shadow-md ${previewType === 'BUY' ? 'bg-brand-red text-white hover:bg-red-500' : 'bg-brand-green text-white hover:bg-green-500'}`}><CheckCircle2 size={16} />{previewType === 'BUY' ? '买入成交' : '卖出成交'}</button>
                    </div>
                  )}
                </div>
                
                <div className="bg-app-card border border-app-border rounded-xl overflow-hidden shadow-2xl">
                  <div className="p-4 border-t border-app-border space-y-3">
                    <div className="flex items-center gap-2 text-app-subtext pl-1">
                      <Receipt size={16} className="text-brand-red" />
                      <h3 className="font-medium text-sm">分红结算</h3>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">年收益率 (%)</label>
                        <input 
                          type="number" 
                          value={dividendRate} 
                          onChange={(e) => setDividendRate(e.target.value)} 
                          placeholder="0.00" 
                          className="w-full bg-app-input border border-app-border rounded-lg px-3 py-2.5 text-app-text font-mono text-sm focus:border-brand-red focus:ring-1 focus:ring-brand-red/50 outline-none transition-all"
                          min="0"
                          step="0.1"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">分红周期 (月/次)</label>
                        <input 
                          type="number" 
                          value={dividendPeriod} 
                          onChange={(e) => setDividendPeriod(e.target.value)} 
                          placeholder="12" 
                          className="w-full bg-app-input border border-app-border rounded-lg px-3 py-2.5 text-app-text font-mono text-sm focus:border-brand-red focus:ring-1 focus:ring-brand-red/50 outline-none transition-all"
                          min="1"
                          step="1"
                        />
                      </div>
                    </div>
                    <button 
                      onClick={handleDividendSettlement} 
                      disabled={parseFloat(dividendRate) <= 0 || parseFloat(dividendPeriod) <= 0 || currentPosition.grams <= 0}
                      className="w-full py-2.5 rounded-lg font-semibold text-base flex items-center justify-center gap-2 transform active:scale-[0.98] disabled:opacity-50 shadow-md bg-brand-red text-white hover:bg-red-500"
                    >
                      <Receipt size={16} />分红结算
                    </button>
                  </div>
                </div>
                
                <TradingPlanPanel 
                  marketPrice={marketPrice}
                  onMarketPriceChange={handleMarketPriceChange}
                  priceStep={appSettings.priceStep}
                  touchMode={appSettings.touchMode}
                  availableFunds={availableFunds}
                  isExpanded={activeSimPanel === 'plan'}
                  onToggle={() => setActiveSimPanel(prev => prev === 'plan' ? 'none' : 'plan')}
                  onApplyPlan={handleApplyPlan}
                  onClearPlan={handleClearPlan}
                  hasPlan={hasPlan}
                />
              </div>
            </div>
          </div>
          {/* 页面底部：版本号与股票切换 */}
          <div className="flex justify-center -mt-3">
            <div className="w-full flex justify-end items-center gap-3">
              <span className="text-[10px] text-white/[0.01] font-mono select-all hover:text-app-text">{APP_VERSION}</span>
              <button
                onClick={togglePage}
                className="text-[10px] text-white/[0.01] font-mono select-all hover:text-app-text transition-colors"
                title="切换到股票股息率计算器"
              >
                [股票]
              </button>
            </div>
          </div>
          </>
        ) : (
          <PageErrorBoundary>
            <StockDividendPage 
              stocks={stocks} 
              onStocksChange={setStocks}
            isAdding={isAddingStock}
            onCloseAdding={() => setIsAddingStock(false)}
            dividendRateColumns={stockSettings.dividendRateColumns}
            colorRanges={stockSettings.dividendRateColorRanges}
            tagColors={stockSettings.tagColors || {}}
            onTagColorsChange={(colors) => setStockSettings(prev => ({ ...prev, tagColors: colors }))}
            memo={stockSettings.memo}
            memoUpdatedAt={stockSettings.memoUpdatedAt}
            memoBaseline={memoBaseline}
            memoOpen={showMemoModal}
            onMemoClose={() => setShowMemoModal(false)}
            onMemoChange={(memo) => setStockSettings(prev => ({
              ...prev,
              memo,
              memoUpdatedAt: resolveMemoUpdatedAt(memo, memoBaseline, memoUpdatedAtBaseline, Date.now()),
            }))}
            onMemoUpload={handleMemoUpload}
            maxWidth={stockSettings.maxWidth}
            onMaxWidthChange={(width) => setStockSettings(prev => ({ ...prev, maxWidth: width }))}
            autoRefreshInterval={stockSettings.autoRefreshInterval ?? 60}
            bollRequestInterval={stockSettings.bollRequestInterval ?? 1000}
            tickerUpThreshold={stockSettings.tickerUpThreshold ?? 3}
            tickerDownThreshold={stockSettings.tickerDownThreshold ?? 3}
            tickerMaxPerStock={stockSettings.tickerMaxPerStock ?? 3}
            pendingNearPct={stockSettings.pendingNearMatchPct ?? 0.3}
            tickerMinProfit={stockSettings.tickerMinProfit ?? 150}
            divRateHoverEnabled={divRateHoverEnabled}
            popupBackdropEnabled={popupBackdropEnabled}
            actionButtons={renderStockActionButtons()}
            uploadButton={renderStockUploadButton()}
            cloudPopover={renderCloudConfirmPopover()}
            onOpenSettings={() => openSettings('general')}
            headerActionsCollapsed={stockHeaderActionsCollapsed}
            onHeaderActionsCollapsedChange={setStockHeaderActionsCollapsed}
            memoButton={renderStockMemoButton()}
            appVersion={APP_VERSION}
            onTogglePage={togglePage}
            apiSource={appSettings.apiSource || 'tencent'}
            tagParams={stockSettings.tagParams || DEFAULT_TAG_PARAMS}
            customTags={stockSettings.customTags}
            onResetStocks={resetStockData}
            resetSignal={stockResetSignal}
            dividendYearLeft={stockSettings.dividendYearLeft}
            dividendYearRight={stockSettings.dividendYearRight}
            sortMode={stockSettings.sortMode}
            onSortModeChange={handleSortModeChange}
            buyOrderPlaceholder={stockSettings.buyOrderPlaceholder}
            sellOrderPlaceholder={stockSettings.sellOrderPlaceholder}
            showRequestStats={showRequestStats}
            showAccountPage={showStockAccountPage}
            onCloseAccountPage={() => setShowStockAccountPage(false)}
            ledgerMap={ledgerMap}
            onLedgerMapChange={updateLedgerMap}
            onExportFullBackup={handleStockFullExport}
            onImportFullBackup={handleStockFullImport}
            onBacktestPresetsDirty={bumpBacktestPresets}
            stockTotalCapital={stockSettings.stockTotalCapital ?? 0}
            onStockTotalCapitalChange={(v) => setStockSettings(prev => ({ ...prev, stockTotalCapital: v }))}
            />
          </PageErrorBoundary>
        )}
      </div>
    </div>
  );
}
