import React, { useState, useEffect, useCallback, useMemo, useRef, useLayoutEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X, RefreshCw, Edit2, Check, TrendingUp, TrendingDown, Settings, CloudDownload, CloudUpload, Moon, Sun, Trash2, GripVertical, GripHorizontal, RotateCcw, Eye, EyeOff, Download, Upload, BarChart3, ChevronDown, UnfoldVertical, FoldVertical, Copy, ArrowLeftRight, Link, SquarePen, AlertTriangle, Megaphone, Lock } from 'lucide-react';
import { LineChart, ComposedChart, Line, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, ReferenceLine, ReferenceDot } from 'recharts';
import { StockEntry, DividendRateColorRange, StockSettings, StockTrade, ApiSource, TagParams, DEFAULT_TAG_PARAMS, UserTagRule } from '../types';
import { classifyBollBandDisplay, explainBollBandStreak, getBollPosition, bollBandLabel, buildBollBandTextParts, getBollCacheTimestamps, maFromKlines } from '../services/bollService';
import type { BollData, BollPeriod, BollAdjust, BollKline, BollBandInfo, BollStreakExplain } from '../services/bollService';
import { isStockPriceFresh, isTradingHours, getDynamicCacheTTL, formatDuration, formatTimePart, formatCacheTime, setBollFullFetchTime, getBollFullFetchTime, getCacheExpiryPoint, getLastTradingClose } from '../services/cacheService';
import { priceBureau, setBollDivergenceHandler } from '../services/priceBureau';
import { requestLogService, RequestLogEntry, type LogBatchContext } from '../services/requestLogService';
import type { TencentQuote } from '../services/tencentQuote';
import { fetchYearlyDividends, fetchParentNetProfitBatch, fetchTotalSharesByPeriod, DividendRecord, type YearlyDividends } from '../services/dividendService';
import { getNickname } from '../services/nicknameService';
import { safeSetItem } from '../services/storageSafe';
import { useLongPress } from '../hooks/useLongPress';
import { StockAccountPage } from './StockAccountPage';
import type { StockLedgerMap } from '../services/stockLedgerStore';
import { calcRealizedPnlForRange, calcPositionFromTrades, calcPositionView, calcDtPnlForTrades, calcAvgPnlForTrades, calcTradeFees, tradeAmountFormula, estimatePendingSell, estimateBuyProfitAtPrice, formatEstProfit, isEtf, roundCost, type PnlCalcMode, type DtPair } from '../services/realizedPnl';
import { analyzeKlinePatterns, analyzeKlinePatternsAt, analyzeDailySignals, analyzeFengSignals, isTodayVolumeEligible, analyzeMarketConditions, analyzeEnvironment, volBucket, buildLatestShrinkTags, buildShrinkTagsForModule, selectEnvDisplayTags, buildBreakExplainLines, latestBarFingerprint, analyzeKlineCombo, classifyVolumeAt, analyzeStandEvents, dividendRateForDay, PATTERN_CHIP_CLS as patChipCls, VOLUME5_CHIP_CLS as VOLDAY_CLS, CHIP_CLS_GREEN as greenCls, CHIP_SEL_GREEN as greenSelCls, type KlineVolume5, type StandEvent } from '../services/tagAnalyzers';
import type { KlinePattern, DailySignal, FengDaySignal, MarketEvent, EnvTag, EnvResult, PatternCombo } from '../services/tagAnalyzers';
import { toggleTradeStatus, removeTrade, tradePriceGapPct, dividendRateAtPrice, formatDividendRatePair } from '../services/stockTradeOps';
import { InputGroup } from './InputGroup';
import TickerBanner from './TickerBanner';
import { buildTickerItems, tradeVolumeLabel, TICKER_DEFAULT_MAX_PER_STOCK, TICKER_DEFAULT_MIN_PROFIT, TICKER_DEFAULT_THRESHOLD, PENDING_NEAR_MATCH_PCT, type TickerKind } from '../services/tradeTicker';
import BollStreakTip from './BollStreakTip';
import { useStepWheel } from '../hooks/useStepWheel';
import { BacktestModal } from './BacktestModal';
import PriceInfoPopover, { PriceIndicatorSection, PopoverTitleBar, usePopoverDrag } from './PriceInfoPopover';
import SignalTagsFooter from './SignalTagsFooter';
import { PRIMARY_BTN_CLS } from './uiStyles';
import { getDayTagSet, type DayTag } from '../services/signalTagDetail';
import { calcIndicators, formatPrice, formatVolume, prevCloseFromChange, changePctVsPrevClose, priceVsPrevCloseCls, priceVsPrevCloseBrandCls, type IndicatorResult } from '../services/indicators';

/* 月份快捷选择：隐藏滚动条但保留滚动能力 */
const MONTH_SCROLLER_CSS = `
.profit-month-scroller::-webkit-scrollbar { display: none; }
.profit-month-scroller { scrollbar-width: none; -ms-overflow-style: none; }
`;

const TAG_PALETTE = [
  { key: 'gray', label: '灰色', bg: 'bg-gray-500/10', text: 'text-gray-500', border: 'border-gray-500/20', hover: 'hover:border-gray-500/50' },
  { key: 'indigo', label: '默认', bg: 'bg-indigo-500/10', text: 'text-indigo-500', border: 'border-indigo-500/20', hover: 'hover:border-indigo-500/50' },
  { key: 'red', label: '红色', bg: 'bg-red-500/10', text: 'text-red-500', border: 'border-red-500/20', hover: 'hover:border-red-500/50' },
  { key: 'green', label: '绿色', bg: 'bg-brand-green/10', text: 'text-brand-green', border: 'border-brand-green/20', hover: 'hover:border-brand-green/50' },
  { key: 'yellow', label: '黄色', bg: 'bg-[var(--soft-yellow-bg)]', text: 'text-brand-softYellow', border: 'border-[var(--soft-yellow-border)]', hover: 'hover:border-[var(--soft-yellow-hover)]' },
  { key: 'blue', label: '蓝色', bg: 'bg-blue-500/10', text: 'text-blue-500', border: 'border-blue-500/20', hover: 'hover:border-blue-500/50' },
  { key: 'orange', label: '橙色', bg: 'bg-orange-500/10', text: 'text-orange-500', border: 'border-orange-500/20', hover: 'hover:border-orange-500/50' },
  { key: 'pink', label: '粉色', bg: 'bg-pink-500/10', text: 'text-pink-500', border: 'border-pink-500/20', hover: 'hover:border-pink-500/50' },
];

const EMPTY_STYLE = { 
  bg: 'bg-white/5', 
  text: 'text-gray-500', 
  border: 'border-white/10', 
  hover: 'group-hover/tag:border-white/20' 
};

const getTagStyle = (colorKey?: string) => {
  return TAG_PALETTE.find(p => p.key === colorKey) || TAG_PALETTE[0];
};

// 点按是否落在列表页弹窗遮罩上。
// 遮罩必须由它自己的 click 统一收尾：一旦某个"点击外部关闭"在 mousedown 阶段就把遮罩卸载，
// 同一次点按后续的 mouseup/click 会重新命中遮罩下方的单元格（穿透，弹出新弹窗）。
// 所以所有这些外部关闭判定都要先跳过遮罩。
const isPopupBackdropTarget = (t: EventTarget | null): boolean =>
  !!(t as HTMLElement | null)?.closest?.('[data-popup-backdrop]');

// 标签编辑控件（输入框 + 预览 + 配色 + 已有标签）：标签编辑气泡与添加股票确认弹窗共用。
// 在输入框直接输入新标签即可新增；输入后可点下方色块给该标签配色。
interface TagEditFieldsProps {
  value: string;
  onChange: (value: string) => void;
  availableTags: string[];
  tagColors: Record<string, string>;
  onTagColorChange: (tag: string, colorKey: string) => void;
  compact?: boolean;
}

const TagEditFields: React.FC<TagEditFieldsProps> = ({
  value, onChange, availableTags, tagColors = {}, onTagColorChange, compact = false,
}) => {
  const colorKey = value ? (tagColors?.[value] || 'gray') : 'gray';
  const style = value ? getTagStyle(colorKey) : EMPTY_STYLE;
  return (
    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={compact ? '输入新标签即可新增，如: 高股息' : '如: 高股息, 长线...'}
        className={compact
          ? 'w-full bg-app-input border border-app-border rounded-lg px-3 h-8 text-xs text-app-text placeholder-app-subtext/50 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/50 transition-all'
          : 'w-full bg-app-input border border-app-border rounded-lg pl-3 pr-3 h-11 text-sm text-app-text placeholder-app-subtext/50 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/50 transition-all'}
      />

      <div className="pt-1 animate-in fade-in slide-in-from-top-1">
        <div className="flex items-center gap-2 mb-2">
          <div className="text-[10px] text-app-subtext">预览:</div>
          <span className={`inline-flex items-center justify-center px-1.5 h-[22px] rounded text-[10px] font-medium min-w-[22px] border ${style.bg} ${style.text} ${style.border}`}>
            {value || '-'}
          </span>
        </div>

        {/* 色点用紧凑排列：固定小间距，避免撑满一行后间距过大 */}
        <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-1.5'}`}>
          {TAG_PALETTE.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => { if (value.trim()) onTagColorChange(value.trim(), p.key); }}
              className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} rounded-full border transition-all flex items-center justify-center ${p.bg} ${p.border} ${
                colorKey === p.key ? 'opacity-100 scale-100' : 'hover:scale-105 opacity-60 hover:opacity-100'
              }`}
              title={p.label}
            >
              {colorKey === p.key && <div className={`w-2 h-2 rounded-full ${p.text} bg-current shadow-sm`} />}
            </button>
          ))}
        </div>
      </div>

      {availableTags.length > 0 && (
        <div className={`flex flex-wrap ${compact ? 'gap-1.5' : 'gap-2'} pt-2 border-t border-app-border`}>
          {availableTags.filter(t => t !== value).map(tag => {
            const tagStyle = getTagStyle(tagColors?.[tag]);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => onChange(tag)}
                className={`inline-flex items-center justify-center px-1.5 h-[22px] rounded text-[10px] font-medium min-w-[22px] border transition-all ${tagStyle.bg} ${tagStyle.border} ${tagStyle.text} hover:opacity-80`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

// 盈利统计：快捷周期选择项
const PROFIT_RANGE_SEGS = [
  { key: 'w1', label: '近一周' },
  { key: 'w2', label: '两周' },
  { key: 'm1', label: '近一月' },
  { key: 'm3', label: '近三月' },
  { key: 'm6', label: '近半年' },
  { key: 'y1', label: '近一年' },
  { key: 'custom', label: '自定义' },
] as const;
type ProfitRangeMode = typeof PROFIT_RANGE_SEGS[number]['key'];

interface EditTagBubbleProps {
  stock: StockEntry;
  availableTags: string[];
  onUpdate: (id: string, updates: Partial<StockEntry>) => void;
  onClose: () => void;
  initialPosition: { top: number, left: number };
  tagColors: Record<string, string>;
  onTagColorChange: (tag: string, colorKey: string) => void;
  centered?: boolean; // 遮罩模式：居中显示并限制在安全区域内，同时禁用拖拽
}

const EditTagBubble: React.FC<EditTagBubbleProps> = ({ 
  stock, availableTags, onUpdate, onClose, initialPosition, tagColors, onTagColorChange, centered = false
}) => {
  const initialSnapshot = useRef({
    tag: stock.tag || '',
  });

  const [tagStr, setTagStr] = useState(stock.tag || '');
  
  const [position, setPosition] = useState(initialPosition);
  
  const bubbleRef = useRef<HTMLDivElement>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const isDragging = useRef(false);

  const handleReset = () => {
    const init = initialSnapshot.current;
    onUpdate(stock.id, { tag: init.tag });
    setTagStr(init.tag);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!bubbleRef.current || centered) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = bubbleRef.current.getBoundingClientRect();
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    isDragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    bubbleRef.current.style.transition = 'none';
    document.body.style.cursor = 'grabbing';
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging.current || !bubbleRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const newLeft = e.clientX - dragOffset.current.x;
    const newTop = e.clientY - dragOffset.current.y;
    bubbleRef.current.style.left = `${newLeft}px`;
    bubbleRef.current.style.top = `${newTop}px`;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging.current || !bubbleRef.current) return;
    isDragging.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.cursor = '';
    const rect = bubbleRef.current.getBoundingClientRect();
    setPosition({ left: rect.left, top: rect.top });
    bubbleRef.current.style.transition = '';
  };

  const handleTagChange = (val: string) => {
    setTagStr(val);
    onUpdate(stock.id, { tag: val });
  };

  return createPortal(
    <>
      <div className="fixed inset-0 z-[9998]" onClick={onClose} />
      <div 
        ref={bubbleRef}
        className="fixed z-[9999] bg-app-card border border-app-border shadow-[0_10px_40px_-10px_rgba(0,0,0,0.7)] rounded-xl w-80 flex flex-col overflow-hidden text-app-text"
        style={centered
          ? {
              left: '50%',
              top: '50%',
              transform: 'translate(-50%, -50%)',
              width: 'min(320px, calc(100vw - 24px))',
              maxHeight: 'calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
              overflowY: 'auto',
            }
          : { top: position.top, left: position.left }}
      >
        <div 
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="bg-app-bg/80 backdrop-blur-md p-3 flex justify-between items-center border-b border-white/5 cursor-grab active:cursor-grabbing touch-none select-none group"
        >
          <div className="flex items-center gap-2 text-app-subtext pointer-events-none">
            <h4 className="text-sm font-bold tracking-wider">编辑标签</h4>
          </div>
          
          <div className="flex items-center gap-1">
            <button 
              onClick={handleReset}
              onPointerDown={(e) => e.stopPropagation()}
              className="text-app-subtext hover:text-brand-yellow transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1 mr-1"
              title="撤销更改"
            >
              <RotateCcw size={14} />
            </button>
            <button onClick={onClose} onPointerDown={(e) => e.stopPropagation()} className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1">
              <X size={16} />
            </button>
          </div>
        </div>
        
        <div className="p-5 space-y-5 bg-app-card max-h-[80vh] overflow-y-auto custom-scrollbar">
          <div className="space-y-2">
             <label className="text-xs text-app-subtext font-medium">标签 (Tag)</label>
             <TagEditFields
               value={tagStr}
               onChange={handleTagChange}
               availableTags={availableTags}
               tagColors={tagColors}
               onTagColorChange={onTagColorChange}
             />
          </div>
        </div>
      </div>
    </>,
    document.body
  );
};

interface StockDividendPageProps {
  stocks: StockEntry[];
  onStocksChange: (stocks: StockEntry[]) => void;
  isAdding: boolean;
  onCloseAdding: () => void;
  visibleColumns?: string[];
  dividendRateColumns?: string[];
  colorRanges?: DividendRateColorRange[];
  tagColors?: Record<string, string>;
  onTagColorsChange?: (colors: Record<string, string>) => void;
  maxWidth?: number;
  onMaxWidthChange?: (width: number) => void; // 拖拽列表右边缘时回写"列表最大宽度"设置
  autoRefreshInterval?: number; // 股价自动刷新间隔（秒），0=关闭；设备本地设置
  bollRequestInterval?: number; // 布林线批量请求间隔（毫秒）；设备本地设置
  tickerUpThreshold?: number; // 滚动播报上涨阈值（%），设备本地设置
  tickerDownThreshold?: number; // 滚动播报下跌阈值（%），设备本地设置
  tickerMaxPerStock?: number; // 滚动播报每股每个方向最多几单，设备本地设置
  pendingNearPct?: number; // 挂单「即将成交」价差阈值（%），设备本地设置
  tickerMinProfit?: number; // 上涨播报的最小可获利金额（元），设备本地设置
  divRateHoverEnabled?: boolean; // 股息率弹窗是否支持鼠标悬浮显示；设备本地设置，不上传云端
  popupBackdropEnabled?: boolean; // 移动端弹窗背景遮罩开关；设备本地设置，不上传云端
  actionButtons?: React.ReactNode;
  uploadButton?: React.ReactNode; // 云端上传按钮：固定渲染在按钮排最左，新增按钮一律排在它右侧
  // 云端同步确认浮窗（position: fixed，按锚点自行定位）：挂在页面根节点，
  // 保证按钮排收起时点击上传/下载也能弹出确认框（不能放进 actionButtons，收起后它不会被渲染）
  cloudPopover?: React.ReactNode;
  onOpenSettings?: () => void; // 打开设置弹窗（收起态只剩设置按钮时点它直接开弹窗）
  // 右上角按钮排是否收起。状态由 App 持有：展开态那一排里的「设置」按钮在 App 侧，
  // 长按它也要能收起整排，所以收起状态必须放在两边都能访问的层。
  headerActionsCollapsed?: boolean;
  onHeaderActionsCollapsedChange?: (collapsed: boolean) => void;
  memoButton?: React.ReactNode; // 交易备忘录按钮：渲染在加号按钮左侧
  appVersion?: string;
  onTogglePage?: () => void;
  apiSource?: ApiSource;
  tagParams?: TagParams;
  customTags?: UserTagRule[]; // 用户自定义动态信号标签（随 stockSettings 云端同步）
  onResetStocks?: () => void;
  resetSignal?: number;
  dividendYearLeft?: number;
  dividendYearRight?: number;
  sortMode?: 'default' | 'dividendRate' | 'tag' | 'daily' | 'weekly' | 'monthly' | 'changePercent' | 'costPct' | 'tradePct' | 'positionAmount';
  onSortModeChange?: (mode: 'default' | 'dividendRate' | 'tag' | 'daily' | 'weekly' | 'monthly' | 'changePercent' | 'costPct' | 'tradePct' | 'positionAmount') => void;
  memo?: string;
  memoUpdatedAt?: number;
  memoBaseline?: string;
  memoOpen?: boolean;      // 交易备忘录弹窗开关（入口在上方按钮栏）
  onMemoClose?: () => void;
  onMemoChange?: (memo: string) => void;
  onMemoUpload?: () => Promise<boolean>;
  buyOrderPlaceholder?: string; // 买入挂单备注占位文字（随云端同步）
  sellOrderPlaceholder?: string; // 卖出挂单备注占位文字（随云端同步）
  showRequestStats?: boolean;
  showAccountPage?: boolean;
  onCloseAccountPage?: () => void;
  stockTotalCapital?: number;             // 股票页账户总资金（随云端同步）
  onStockTotalCapitalChange?: (v: number) => void;
  ledgerMap?: StockLedgerMap;
  onLedgerMapChange?: (updater: (prev: StockLedgerMap) => StockLedgerMap) => void;
  onExportFullBackup?: () => void;           // 全量备份导出（stocks + ledger + stockSettings）
  onImportFullBackup?: (file: File) => void; // 全量备份导入恢复
  onBacktestPresetsDirty?: () => void;       // 策略组有增删改时调用，用于触发云端"有改动需上传"
}

// 年度现金分红总额（元，税前）＝ Σ 每条分红记录的「每股派息 × 当期总股本」。
// 必须用当期股本：早年送转后股本变化很大，用当前股本会把早年分红总额放大约 3 倍
// （实测 600285 2011 年支付率会虚高到 285%）。
// sharesByDate 为「报告期 → 总股本」（东财分红明细）：年度→12-31、中期→06-30；
// 期次匹配不上（特别分红等）时退化为当年任一期次，最后回退当前总股本。
const calcDividendTotalByYear = (
  records: DividendRecord[] | undefined,
  sharesByDate: Record<string, number> | undefined,
  fallbackShares?: number,
): Record<number, number> | undefined => {
  if (!records || records.length === 0) return undefined;
  // 该年任一期次的总股本：优先年报期，其次该年最新一期
  const sharesOfYear = (year: number): number | undefined => {
    if (!sharesByDate) return undefined;
    const annual = sharesByDate[`${year}-12-31`];
    if (annual) return annual;
    const sameYear = Object.keys(sharesByDate).filter(k => k.startsWith(`${year}-`)).sort().reverse();
    return sameYear.length > 0 ? sharesByDate[sameYear[0]] : undefined;
  };
  const out: Record<number, number> = {};
  for (const r of records) {
    const profileYear = r.planProfile.match(/【(\d{4})年/);
    const year = profileYear
      ? parseInt(profileYear[1], 10)
      : parseInt((r.reportDate || '').slice(0, 4), 10); // 东财备用源无【年份】标签，用报告期
    if (!isFinite(year)) continue;
    const isInterim = /中期/.test(r.planProfile) || (r.reportDate || '').slice(5, 10) === '06-30';
    const shares = (isInterim ? sharesByDate?.[`${year}-06-30`] : undefined)
      ?? sharesOfYear(year)
      ?? fallbackShares;
    if (!shares || shares <= 0) continue;
    out[year] = (out[year] || 0) + (r.pretaxPer10 / 10) * shares;
  }
  for (const y of Object.keys(out)) out[+y] = Math.round(out[+y]);
  return Object.keys(out).length > 0 ? out : undefined;
};

// 6 位代码（去掉 .SH/.SZ/.BJ 后缀），用于匹配东财批量接口返回的键
const bareCode = (code: string): string => code.replace(/\.(SH|SZ|BJ)$/i, '').toUpperCase();

// 金额（元）→ 亿/万，适配窄单元格展示
const formatYiAmount = (v?: number): string => {
  if (v === undefined || !isFinite(v)) return '-';
  const abs = Math.abs(v);
  if (abs >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${(v / 1e4).toFixed(2)}万`;
  return v.toFixed(0);
};

// 股利支付率 = 现金分红总额 / 归母净利润（年报口径；亏损或零利润不计算）
const formatPayoutRatio = (total?: number, profit?: number): string => {
  if (total === undefined || profit === undefined) return '-';
  if (!isFinite(total) || !isFinite(profit) || profit <= 0) return '-';
  return `${((total / profit) * 100).toFixed(1)}%`;
};

// 年份下方的三项派生数据：总额 / 净利 / 支付率。两项都缺失时整块不渲染，避免无数据时占位
const DividendYearDetail = ({ total, profit }: { total?: number; profit?: number }) => {
  if (total === undefined && profit === undefined) return null;
  return (
    <div
      className="mt-0.5 text-[9px] leading-[13px] text-app-subtext font-mono whitespace-nowrap text-center"
      title={'总额＝每股派息×总股本（估算）；净利＝年报归母净利润；支付率＝总额/净利'}
    >
      <div>总额 {formatYiAmount(total)}</div>
      <div>净利 {formatYiAmount(profit)}</div>
      <div className="text-app-rowtext">支付 {formatPayoutRatio(total, profit)}</div>
    </div>
  );
};

// 分红核对弹窗里的单只股票差异条目
interface DividendDiffEntry {
  stockId: string;
  code: string;
  name: string;
  current2024: number;
  current2025: number;
  fetched2024: number | null; // null = 查不到
  fetched2025: number | null;
  fetchedDividendByYear: Record<number, number>;
  dividendTotalByYear?: Record<number, number>; // 当年现金分红总额（元，税前，估算）
  parentNetProfitByYear?: Record<number, number>; // 当年归母净利润（元，年报口径）
  hasData: boolean;
  error?: string;
  records: DividendRecord[];
  registerDate?: string; // 最新股权登记日
}

// 添加股票：拉取结果的暂存（确认阶段可编辑名称、链接、标签）
interface PendingAddStock {
  code: string;
  name: string;
  link: string;
  tag: string;
  price: number;
  changePercent: number;
  high: number;
  low: number;
  open: number;
  volume: number;
  dividendByYear: Record<number, number>;
  dividendTotalByYear?: Record<number, number>;
  parentNetProfitByYear?: Record<number, number>;
  registerDate?: string;
}

// 分红核对弹窗：单个年份的单元格（现值 → 查到值）
const formatDividendCell = (current: number, fetched: number | null, hasData: boolean) => {
  if (!hasData) return <span className="text-app-subtext">-</span>;
  const diff = Math.abs((fetched ?? 0) - current) > 0.0001;
  if (!diff) return <span className="text-app-rowtext">{current.toFixed(4)}</span>;
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="text-app-subtext line-through">{current.toFixed(4)}</span>
      <span className="text-indigo-400 font-bold">→{(fetched ?? 0).toFixed(4)}</span>
    </span>
  );
};

// ---- 交易记录通用常量与共享控件（交易窗口与交易列简易浮窗复用） ----
const TRADE_STATUS_LABEL: Record<string, string> = {
  'buy-pending': '挂买', 'sell-pending': '挂卖',
  'buy-filled': '买入', 'sell-filled': '卖出',
};
// 状态文字颜色：挂单过期（带 ? 标记）用灰色，其余挂单橙色、成交按买卖红绿
const tradeStatusColor = (t: StockTrade, now = Date.now()) => t.status === 'pending'
  ? (pendingExpirySuffix(t, now) === '?' ? 'text-gray-500' : 'text-orange-400')
  : (t.side === 'buy' ? 'text-brand-red' : 'text-brand-green');

// 列表「交易」列的展示口径：优先展示最新一笔有效挂单（已过期、带 ? 标记的挂单跳过）；
// 没有有效挂单时，退回最新一笔已成交交易；连成交都没有才展示最新一笔过期挂单。
// 交易列展示与「交易」列排序共用这一口径，保证看到的行与排序依据一致。
const latestTradeForDisplay = (trades: StockTrade[]): StockTrade | null => {
  const ordinary = trades.filter(t => !t.isMerged);
  if (ordinary.length === 0) return null;
  const sorted = [...ordinary].sort((a, b) => b.createdAt - a.createdAt);
  const now = Date.now();
  const validPending = sorted.find(t => t.status === 'pending' && pendingExpirySuffix(t, now) !== '?');
  return validPending ?? sorted.find(t => t.status === 'filled') ?? sorted[0];
};

// 备注「网格」文本的单一实现：交易弹窗备注输入框 onFocus 自动填充 与 支撑/压力位价格行点击回填共用，
// 改联动规则（股息率口径 / 文本格式 / 名称拼接）只改这里，两个入口自动同步。
// 股息率 = 选中年份分红 ÷ 价格，保留两位小数后去掉多余的 0；pickedName 为点中的支撑/压力位名称（聚焦填默认值时没有）。
const GRID_NOTE_PREFIX = '网格';
const buildGridNoteText = (dividend: number, price: number, pickedName?: string, relation?: string): string => {
  const divRate = dividend > 0 && price > 0 ? (dividend / price) * 100 : 0;
  if (divRate <= 0) return '';
  const gridStr = `${GRID_NOTE_PREFIX}${String(parseFloat(divRate.toFixed(2)))}`;
  // 名称、偏上/偏下描述按空格拼接；末尾用竖线当分隔符（替代原来的空格），其后是用户手写内容
  return [gridStr, pickedName, relation].filter(Boolean).join(' ') + '｜';
};

// 自动备注与用户手写内容的合并：竖线之后是用户文字，原样保留；没有竖线时整段按新格式覆盖
const mergeAutoGridNote = (prev: string, generated: string): string => {
  if (!generated) return prev;
  const idx = prev.indexOf('｜');
  return idx >= 0 ? `${generated}${prev.slice(idx + 1)}` : generated;
};

// 同一价位可能对应多条线：最多展示两条，其余用「+N线」概括（如 日中 日20 +3线）
const formatLevelNames = (names: string[]): string => {
  const uniq = Array.from(new Set(names.filter(Boolean)));
  if (uniq.length <= 2) return uniq.join(' ');
  return `${uniq.slice(0, 2).join(' ')} +${uniq.length - 2}线`;
};

// 按价格找最近的支撑/压力位：返回该价位上的名称摘要，以及相对它的位置描述
// 相差 2% 以内用「偏上 / 偏下」，超过 2% 用「上方 / 下方」，按展示精度取整后相等则不加描述
// （用户输入的是界面上看到的价格，故比较前统一过 formatPrice，避免 22.49 对 22.4925 被判成「偏下」）
const describeNearestLevel = (
  levels: { price: number; name: string }[],
  price: number,
  stockName?: string,
): { names: string; relation: string } => {
  if (!levels.length || !(price > 0)) return { names: '', relation: '' };
  let best = levels[0];
  for (const l of levels) if (Math.abs(l.price - price) < Math.abs(best.price - price)) best = l;
  const names = formatLevelNames(levels.filter(l => Math.abs(l.price - best.price) < 1e-9).map(l => l.name));
  const priceStr = formatPrice(price, stockName);
  const levelStr = formatPrice(best.price, stockName);
  if (priceStr === levelStr) return { names, relation: '' };
  const shownPrice = Number(priceStr);
  const shownLevel = Number(levelStr);
  const diffPct = shownLevel > 0 ? ((shownPrice - shownLevel) / shownLevel) * 100 : 0;
  const relation = Math.abs(diffPct) > 2
    ? (shownPrice > shownLevel ? '上方' : '下方')
    : (shownPrice > shownLevel ? '偏上' : '偏下');
  return { names, relation };
};
// 备注是否仍是自动生成的（空 或 以「网格」开头）：只有这种情况才允许自动覆盖，避免丢失用户手写内容
const isAutoGridNote = (note: string): boolean => !note || note.startsWith(GRID_NOTE_PREFIX);

// 把同花顺公告链接转换成 amihexin 跳转链接：
// 取 #seq= 公告编号 → 路径替换为 /tapp/app/noticebasic/index.html → 拼 ?seq= → URL 编码后加 amihexin://url= 前缀
const buildAmihexinUrl = (raw: string): string => {
  const trimmed = raw.trim();
  // 已是 amihexin:// 协议的直接透传，不再二次拼接（如用户手动输入的 amihexin://123）
  if (trimmed.startsWith('amihexin://')) return trimmed;
  const seqMatch = trimmed.match(/#seq=(\d+)/);
  const seq = seqMatch ? seqMatch[1] : '';
  let newUrl = trimmed.replace('/tapp/notice.html', '/tapp/app/noticebasic/index.html');
  // 去掉 # 片段及原有追踪参数（backwash_xxx 等分享追踪参数直接丢弃），只保留 ?seq= 公告编号
  const base = newUrl.split('#')[0].split('?')[0];
  const finalUrl = seq ? `${base}?seq=${seq}` : base;
  return `amihexin://url=${encodeURIComponent(finalUrl)}`;
};

// 触发自定义协议(amihexin://)跳转：某些 WebView 会静默拦截 location.href，改用隐藏 <a> 点击更可靠
const openScheme = (url: string): void => {
  const a = document.createElement('a');
  a.href = url;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

// 弹窗标题栏（带公告链接）——单一实现：交易弹窗与股票详情弹窗共用。
// 点击名称：默认跳转链接（传了 onTitleClick 时改为执行该回调，如交易弹窗跳回测）；
// 标题右侧的链接图标单独负责「跳转 / 编辑链接」；编辑态提供「用当前链接跳转」「保存链接」，关闭键变为「取消编辑」。
// 编辑态为组件内部局部状态，各弹窗互不影响。
function StockLinkTitleBar({
  title,
  link,
  onPointerDown,
  onSaveLink,
  onClose,
  onTitleClick,
  closeTitle = '关闭',
}: {
  title: React.ReactNode;
  link?: string;
  onPointerDown?: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSaveLink: (link: string | undefined) => void;
  onClose: () => void;
  /** 点击标题本体时的行为（不传则沿用「跳转链接」） */
  onTitleClick?: () => void;
  closeTitle?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');

  const openLink = () => {
    if (link) {
      const finalUrl = buildAmihexinUrl(link);
      // 用 openScheme 触发 amihexin:// 跳转：避免 window.open 新开空白标签页，也规避部分 WebView 拦截 location.href
      if (finalUrl) openScheme(finalUrl);
    } else {
      setInput(link || '');
      setEditing(true);
    }
  };
  const save = () => { onSaveLink(input.trim() || undefined); setEditing(false); setInput(''); };
  const cancel = () => { setEditing(false); setInput(''); };

  return (
    <div
      onPointerDown={onPointerDown}
      className={`bg-app-bg/80 backdrop-blur-md px-3 py-2 flex items-center justify-between border-b border-app-border${onPointerDown ? ' cursor-grab active:cursor-grabbing touch-none select-none group' : ''}`}
    >
      <div className="flex items-center gap-2 flex-1 min-w-0 text-app-subtext">
        <GripHorizontal size={15} className="opacity-80 shrink-0 pointer-events-none" />
        {editing ? (
          <input
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); }}
            onPointerDown={(e) => e.stopPropagation()}
            placeholder="输入公告链接"
            className="flex-1 min-w-0 mr-1 no-spinners bg-app-input border border-app-border rounded px-2 py-0.5 text-[11px] text-app-text outline-none focus:border-brand-yellow/50 focus:ring-1 focus:ring-brand-yellow/50 transition-all placeholder:text-app-subtext/40"
          />
        ) : (
          <span className="inline-flex items-center gap-1 min-w-0">
            {/* 标题本体：有 onTitleClick 时执行该回调（交易弹窗 → 打开回测），否则沿用跳转链接 */}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onTitleClick ?? openLink}
              className="inline-flex items-baseline min-w-0 text-app-subtext/70 hover:text-indigo-400 transition-colors"
              title={onTitleClick ? '打开回测' : (link ? '打开公告链接' : '添加公告链接')}
            >
              <span className="inline-flex items-baseline gap-2 min-w-0 text-[13px] font-bold tracking-wider truncate">{title}</span>
            </button>
            {/* 链接图标：始终负责链接跳转 / 添加链接 */}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={openLink}
              className="text-app-subtext/70 hover:text-indigo-400 transition-colors shrink-0 inline-flex items-center"
              title={link ? '打开公告链接' : '添加公告链接'}
            >
              {link ? <Link size={13} /> : <SquarePen size={13} />}
            </button>
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {editing && (
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => openScheme('amihexin://')} className="text-app-subtext hover:text-indigo-400 transition-colors p-1 rounded shrink-0" title="用当前链接跳转">
            <Link size={15} />
          </button>
        )}
        {editing && (
          <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={save} className="text-brand-green hover:opacity-80 p-1 rounded shrink-0" title="保存链接">
            <Check size={15} />
          </button>
        )}
        <button type="button" onClick={editing ? cancel : onClose} onPointerDown={(e) => e.stopPropagation()} className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1 shrink-0" title={editing ? '取消编辑' : closeTitle}>
          <X size={15} />
        </button>
      </div>
    </div>
  );
}

// ---- 挂单有效期判断：写死 5 个自然日 ----
const PENDING_TTL_DAYS = 5;
// 支撑/压力位浮窗：鼠标移开后的宽限毫秒数，便于移入浮窗内继续操作
const LIST_SR_HIDE_DELAY_MS = 220;
// 计算从起始日到今天经过了第几个自然日（首日计 1）。整天 24h 为一单位，跨零点即 +1。
function dayIndex(baseTime: number, now: number): number {
  const start = new Date(baseTime); start.setHours(0, 0, 0, 0);
  const end = new Date(now); end.setHours(0, 0, 0, 0);
  if (end.getTime() <= start.getTime()) return 1;
  return Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
}
// 挂单是否处于最后一个有效日（返回 '!'）、已过期（返回 '?'）或正常（返回 ''）
function pendingExpirySuffix(t: StockTrade, now: number): string {
  if (t.status !== 'pending') return '';
  const ttl = t.ttlDays ?? PENDING_TTL_DAYS;
  const base = t.ttlUpdatedAt ?? t.createdAt;
  const idx = dayIndex(base, now);
  if (idx >= ttl + 1) return '?'; // 已过期
  if (idx === ttl) return '!';     // 最后一个有效日
  return '';
}
// 交易体量罗马数字：统一由 services/tradeTicker 提供（滚动播报与状态标签共用同一档位口径）
// 生成挂单/成交的状态文字：方向 + 体量罗马数字，挂单天数（或 ! / ? 标记）用「-」接在最后，
// 如 挂卖Ⅲ-3、挂买-!（第一档无罗马数字时省略方向与天数间的空档）；成交为 买入Ⅱ 这类「方向 + 体量」顺序
const tradeStatusLabel = (t: StockTrade): string => {
  const base = TRADE_STATUS_LABEL[`${t.side}-${t.status}`];
  const vol = tradeVolumeLabel(t);
  if (t.status !== 'pending') return `${base}${vol}`;
  const suffix = pendingExpirySuffix(t, Date.now());
  const days = suffix || pendingRemainingDays(t, Date.now());
  return vol ? `${base}${vol}-${days}` : `${base}${days}`;
};
// 挂单剩余有效自然日：默认 PENDING_TTL_DAYS=5，用户改写后优先使用 t.ttlDays（从 t.ttlUpdatedAt 起算）
const pendingRemainingDays = (t: StockTrade, now: number): number => {
  if (t.status !== 'pending') return 0;
  const ttl = t.ttlDays ?? PENDING_TTL_DAYS;
  const base = t.ttlUpdatedAt ?? t.createdAt;
  return Math.max(0, ttl - (dayIndex(base, now) - 1));
};

// 交易历史记录条目（两行布局：公式+盈亏+状态徽标 / 时间+撤单+编辑+备注），撤单带确认
// 只接收单个 stock 对象，其余展示数据（stockName/currentPrice/avgCost）一律内部从 stock 派生，
// 两个调用点（交易弹窗 / 简易浮窗）传同一份 stock，新增派生字段无需改任何调用处，保证完全复用。
// 做T配对提示：悬停盈利数字，显示它匹配到的买入记录。
// 架构对齐股息率曲线浮窗：骨架 DOM 一次性渲染 + transform 定位 + textContent 直接写，
// 全程不触发 React 重渲染，鼠标再快也丝滑。仅做T模式有配对数据时展示。
// 交互：hover 显示，离开隐藏；点击固定（触屏），点外部取消。
const PairTip: React.FC<{
  pairs: DtPair[];
  fmtPrice: (v: number) => string;
  children: React.ReactNode;
  /** 自定义首行文案（默认做T「Txx% 日期」；对比上一笔成交时传「买入 11月20日」这类） */
  headerLabel?: (p: DtPair) => string;
  /** 公式方向（默认 buy，与做T配对口径一致）；对比卖出成交时传 sell */
  side?: 'buy' | 'sell';
}> = ({ pairs, fmtPrice, children, headerLabel, side: formulaSide = 'buy' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLSpanElement[]>([]);
  const headerDateRefs = useRef<HTMLSpanElement[]>([]);
  const diffPctRefs = useRef<HTMLSpanElement[]>([]);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const pinnedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  // 触摸点按保护：触屏上 touchstart 会先固定浮窗，随后浏览器再合成一次幽灵 click，
  // 若不拦截会与本次触摸相互抵消（表现为点开即消失）。此标记用于吞掉该合成 click。
  const touchGuardRef = useRef(false);
  const touchGuardTimerRef = useRef<number | undefined>(undefined);

  if (!pairs || pairs.length === 0) return <>{children}</>;

  const showAt = (triggerRect: DOMRect) => {
    const el = containerRef.current;
    if (!el) return;
    // 写内容：公式还原该笔买入的完整原始份额（price × shares），右上角百分比再表达本次占用比例，
    // 行尾差价百分比表达本次做T的买卖差价（卖出价相对买入价的涨跌幅）
    pairs.forEach((p, i) => {
      const row = rowsRef.current[i];
      if (!row) return;
      const pct = p.shares > 0 ? (p.take / p.shares) * 100 : 0;
      const pctLabel = pct >= 100 ? '100%' : `${pct.toFixed(0)}%`;
      // 公式与成交记录同一口径（SSOT：tradeAmountFormula）：原价 × 股数 ± 税费 = 含税总额
      const f = tradeAmountFormula(p.price, p.shares, p.feeTotal, formulaSide === 'sell' ? 'sell' : 'buy');
      row.textContent = f.feeTotal > 0
        ? `${fmtPrice(p.price)} × ${p.shares} ${f.sign} ${f.feeTotal.toFixed(2)} = ${fmtPrice(f.total)}`
        : `${fmtPrice(p.price)} × ${p.shares} = ${fmtPrice(f.total)}`;
      const dp = diffPctRefs.current[i];
      if (dp) dp.textContent = `${p.diffPct > 0 ? '+' : ''}${p.diffPct.toFixed(2)}%`;
      const h = headerDateRefs.current[i];
      if (h) {
        const parts = p.date.split('-');
        const dateLabel = parts.length === 3 ? `${parseInt(parts[1], 10)}月${parseInt(parts[2], 10)}日` : p.date;
        h.textContent = headerLabel
          ? headerLabel(p)
          : `T${pctLabel}  ${dateLabel}`;
      }
    });
    // 强制 reflow，读取真实尺寸再定位
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = triggerRect.left + triggerRect.width / 2;
    let y = triggerRect.top - h - 6;
    if (x - w / 2 < 8) x = w / 2 + 8;
    if (x + w / 2 > window.innerWidth - 8) x = window.innerWidth - w / 2 - 8;
    if (y < 8) y = triggerRect.bottom + 14;
    el.style.transform = `translate(${x - w / 2}px, ${y}px)`;
    el.style.opacity = '1';
  };

  const hide = () => {
    const el = containerRef.current;
    if (!el) return;
    el.style.opacity = '0';
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  };

  const requestShowAt = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      showAt(rect);
    });
  };

  // 全局点外部隐藏 pinned 浮窗
  useEffect(() => {
    const onGlobalDown = (e: MouseEvent | TouchEvent) => {
      if (!pinnedRef.current) return;
      const t = e.target as Node;
      const c = containerRef.current;
      const tr = triggerRef.current;
      if (c && c.contains(t)) return;
      if (tr && tr.contains(t)) return; // 点击触发器时 pinned 会在 click 里 toggle，这里不拦截
      pinnedRef.current = false;
      hide();
    };
    window.addEventListener('mousedown', onGlobalDown);
    window.addEventListener('touchstart', onGlobalDown);
    return () => {
      window.removeEventListener('mousedown', onGlobalDown);
      window.removeEventListener('touchstart', onGlobalDown);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <>
      <span
        ref={triggerRef}
        // 用 inline（而非 inline-block）：让触发器与相邻文字处于同一个行内格式化上下文，
        // 行框高度与基线完全一致，框选高亮不会出现高度断层（inline-block 会独立成一个盒子）。
        // 另两个调用点（交易行、逐日明细）中该 span 是 flex 子项，会被 blockify 为 block，不受影响。
        className="cursor-default"
        onMouseEnter={() => { if (touchGuardRef.current) return; requestShowAt(); }}
        onMouseLeave={() => { if (!pinnedRef.current && !touchGuardRef.current) hide(); }}
        onClick={(e) => {
          e.stopPropagation();
          if (touchGuardRef.current) { touchGuardRef.current = false; return; } // 吞掉触摸后合成的幽灵 click
          pinnedRef.current = !pinnedRef.current;
          if (pinnedRef.current) requestShowAt();
          else hide();
        }}
        onTouchStart={(e) => {
          e.stopPropagation();
          touchGuardRef.current = true;
          if (touchGuardTimerRef.current !== undefined) clearTimeout(touchGuardTimerRef.current);
          touchGuardTimerRef.current = window.setTimeout(() => { touchGuardRef.current = false; touchGuardTimerRef.current = undefined; }, 400);
          pinnedRef.current = !pinnedRef.current;
          if (pinnedRef.current) requestShowAt();
          else hide();
        }}
      >
        {children}
      </span>
      {typeof document !== 'undefined' && createPortal(
        <div
          ref={containerRef}
          style={{ width: 'max-content', minWidth: 170, opacity: 0 }}
          className="fixed left-0 top-0 z-[9999] bg-app-card border border-app-border rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] px-2.5 py-2 text-[10px] text-app-text whitespace-nowrap transition-opacity duration-100 pointer-events-none select-none"
        >
          {pairs.map((p, i) => (
            <div key={i}>
              <div className="pb-1 text-[9px] font-semibold text-app-subtext tracking-wide flex items-center">
                <span ref={(el) => { if (el) headerDateRefs.current[i] = el; }} className="text-app-subtext/80 font-normal" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span ref={(el) => { if (el) rowsRef.current[i] = el; }} className="font-mono" />
                <span
                  ref={(el) => { if (el) diffPctRefs.current[i] = el; }}
                  className={`font-mono font-semibold ${p.diffPct > 0 ? 'text-brand-red' : p.diffPct < 0 ? 'text-brand-green' : 'text-app-subtext'}`}
                />
              </div>
            </div>
          ))}
        </div>,
        document.body
      )}
    </>
  );
};

// 税费公式小浮窗：hover "税" 数字时展示，与 PairTip 同架构（骨架 DOM + transform + textContent，无 React 重渲染）。
// 内容是一行公式：佣金5 + 其他0.05 + 印花7290×0.05%=3.65 = 8.70
const FeeTip: React.FC<{ fees: ReturnType<typeof calcTradeFees>; grossAmount: number; side: 'buy' | 'sell'; children: React.ReactNode }> = ({ fees, grossAmount, side, children }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const formulaRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const pinnedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  // 触摸点按保护：触屏上 touchstart 会先固定浮窗，随后浏览器再合成一次幽灵 click，
  // 若不拦截会与本次触摸相互抵消（表现为点开即消失）。此标记用于吞掉该合成 click。
  const touchGuardRef = useRef(false);
  const touchGuardTimerRef = useRef<number | undefined>(undefined);

  if (!fees || fees.total === 0) return <>{children}</>;

  const buildFormula = () => {
    const parts: string[] = [`${fees.commission.toFixed(2)}`];
    if (fees.stampDuty) parts.push(`${fees.stampDuty.toFixed(2)}`);
    if (fees.otherFees) parts.push(`${fees.otherFees.toFixed(2)}`);
    return `${parts.join(' + ')} = ${fees.total.toFixed(2)}`;
  };

  const showAt = (triggerRect: DOMRect) => {
    const el = containerRef.current;
    const fm = formulaRef.current;
    if (!el || !fm) return;
    fm.textContent = buildFormula();
    // 强制 reflow，读取真实尺寸再定位
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = triggerRect.left + triggerRect.width / 2;
    let y = triggerRect.top - h - 6;
    if (x - w / 2 < 8) x = w / 2 + 8;
    if (x + w / 2 > window.innerWidth - 8) x = window.innerWidth - w / 2 - 8;
    if (y < 8) y = triggerRect.bottom + 14;
    el.style.transform = `translate(${x - w / 2}px, ${y}px)`;
    el.style.opacity = '1';
  };

  const hide = () => {
    const el = containerRef.current;
    if (!el) return;
    el.style.opacity = '0';
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  };

  const requestShowAt = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => { rafRef.current = null; showAt(rect); });
  };

  useEffect(() => {
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!pinnedRef.current) return;
      const t = e.target as Node;
      const c = containerRef.current;
      const tr = triggerRef.current;
      if (c && c.contains(t)) return;
      if (tr && tr.contains(t)) return;
      pinnedRef.current = false;
      hide();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const title = side === 'buy' ? '买入税费' : '卖出税费';
  return (
    <>
      <span
        ref={triggerRef}
        className="inline-block cursor-default"
        onMouseEnter={() => { if (touchGuardRef.current) return; requestShowAt(); }}
        onMouseLeave={() => { if (!pinnedRef.current && !touchGuardRef.current) hide(); }}
        onClick={(e) => {
          e.stopPropagation();
          if (touchGuardRef.current) { touchGuardRef.current = false; return; } // 吞掉触摸后合成的幽灵 click
          pinnedRef.current = !pinnedRef.current;
          if (pinnedRef.current) requestShowAt(); else hide();
        }}
        onTouchStart={(e) => {
          e.stopPropagation();
          touchGuardRef.current = true;
          if (touchGuardTimerRef.current !== undefined) clearTimeout(touchGuardTimerRef.current);
          touchGuardTimerRef.current = window.setTimeout(() => { touchGuardRef.current = false; touchGuardTimerRef.current = undefined; }, 400);
          pinnedRef.current = !pinnedRef.current;
          if (pinnedRef.current) requestShowAt(); else hide();
        }}
      >
        {children}
      </span>
      {typeof document !== 'undefined' && createPortal(
        <div
          ref={containerRef}
          style={{ opacity: 0 }}
          className="fixed left-0 top-0 z-[9999] bg-app-card border border-app-border rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] px-2.5 py-2 text-[10px] text-app-text max-w-[280px] whitespace-normal break-all transition-opacity duration-100 pointer-events-none select-none"
        >
          <div className="text-[9px] font-semibold text-app-subtext tracking-wide mb-1">{title}</div>
          <span ref={formulaRef} className="block font-mono text-[11px] text-app-subtext" />
        </div>,
        document.body
      )}
    </>
  );
};

// ERR 详情小浮窗：hover/click ERR 徽标时展示，与 FeeTip 同架构。
// 优先展示结构化数据（卖出详情 + 可用买入 + 缺口），无数据时 fallback 到 reason 字符串。
const ErrTip: React.FC<{
  reason?: string;
  price?: number;
  shares?: number;
  amount?: number;
  errShares?: number;
  availableShares?: number;
  dateLabel?: string;        // 如 "10月8日"
  children: React.ReactNode;
}> = ({ reason, price, shares, amount, errShares, availableShares, dateLabel, children }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const row1Ref = useRef<HTMLDivElement>(null);   // 卖出 72.90 × 200 = 14,580
  const row2Ref = useRef<HTMLDivElement>(null);   // 此前可用买入 100 股
  const row3Ref = useRef<HTMLDivElement>(null);   // 超出 100 股无法匹配
  const fallbackRef = useRef<HTMLSpanElement>(null); // 兜底 reason
  const triggerRef = useRef<HTMLSpanElement>(null);
  const pinnedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  // 触摸点按保护：触屏上 touchstart 会先固定浮窗，随后浏览器再合成一次幽灵 click，
  // 若不拦截会与本次触摸相互抵消（表现为点开即消失）。此标记用于吞掉该合成 click。
  const touchGuardRef = useRef(false);
  const touchGuardTimerRef = useRef<number | undefined>(undefined);

  const hasDetail = errShares !== undefined || availableShares !== undefined || price !== undefined;

  const showAt = (triggerRect: DOMRect) => {
    const el = containerRef.current;
    if (!el) return;
    if (hasDetail) {
      // 渲染结构化明细
      if (titleRef.current) {
        const head = dateLabel ? `卖出异常 · ${dateLabel}` : '卖出异常';
        titleRef.current.textContent = head;
      }
      if (row1Ref.current && price !== undefined && shares !== undefined && amount !== undefined) {
        row1Ref.current.textContent = `卖出 ${price.toFixed(2)} × ${shares} = ${amount.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}`;
      }
      if (row2Ref.current) {
        const avail = availableShares ?? (shares !== undefined && errShares !== undefined ? shares - errShares : 0);
        row2Ref.current.textContent = avail > 0 ? `此前可用买入 ${avail} 股` : '此前无可用买入';
      }
      if (row3Ref.current && errShares !== undefined) {
        row3Ref.current.textContent = errShares > 0 ? `超出 ${errShares} 股无法匹配` : '';
      }
      if (fallbackRef.current) fallbackRef.current.textContent = '';
    } else {
      if (titleRef.current) titleRef.current.textContent = '卖出异常';
      if (fallbackRef.current) fallbackRef.current.textContent = reason ?? '';
    }
    // 强制 reflow，读取真实尺寸再定位
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let x = triggerRect.left + triggerRect.width / 2;
    let y = triggerRect.top - h - 6;
    if (x - w / 2 < 8) x = w / 2 + 8;
    if (x + w / 2 > window.innerWidth - 8) x = window.innerWidth - w / 2 - 8;
    if (y < 8) y = triggerRect.bottom + 14;
    el.style.transform = `translate(${x - w / 2}px, ${y}px)`;
    el.style.opacity = '1';
  };

  const hide = () => {
    const el = containerRef.current;
    if (!el) return;
    el.style.opacity = '0';
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  };

  const requestShowAt = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => { rafRef.current = null; showAt(rect); });
  };

  useEffect(() => {
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!pinnedRef.current) return;
      const t = e.target as Node;
      const c = containerRef.current;
      const tr = triggerRef.current;
      if (c && c.contains(t)) return;
      if (tr && tr.contains(t)) return;
      pinnedRef.current = false;
      hide();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <>
      <span
        ref={triggerRef}
        className="inline-block cursor-default"
        onMouseEnter={() => { if (touchGuardRef.current) return; requestShowAt(); }}
        onMouseLeave={() => { if (!pinnedRef.current && !touchGuardRef.current) hide(); }}
        onClick={(e) => {
          e.stopPropagation();
          if (touchGuardRef.current) { touchGuardRef.current = false; return; } // 吞掉触摸后合成的幽灵 click
          pinnedRef.current = !pinnedRef.current;
          if (pinnedRef.current) requestShowAt(); else hide();
        }}
        onTouchStart={(e) => {
          e.stopPropagation();
          touchGuardRef.current = true;
          if (touchGuardTimerRef.current !== undefined) clearTimeout(touchGuardTimerRef.current);
          touchGuardTimerRef.current = window.setTimeout(() => { touchGuardRef.current = false; touchGuardTimerRef.current = undefined; }, 400);
          pinnedRef.current = !pinnedRef.current;
          if (pinnedRef.current) requestShowAt(); else hide();
        }}
      >
        {children}
      </span>
      {typeof document !== 'undefined' && createPortal(
        <div
          ref={containerRef}
          style={{ opacity: 0 }}
          className="fixed left-0 top-0 z-[9999] bg-app-card border border-app-border rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] px-2.5 py-2 text-[10px] text-app-text max-w-[280px] whitespace-normal break-all transition-opacity duration-100 pointer-events-none select-none"
        >
          <div ref={titleRef} className="text-[9px] font-semibold text-orange-400 tracking-wide mb-1">卖出异常</div>
          {hasDetail ? (
            <>
              <div ref={row1Ref} className="block font-mono text-[11px] text-app-text/90 leading-snug" />
              <div ref={row2Ref} className="block font-mono text-[10px] text-app-subtext/90 leading-snug" />
              <div ref={row3Ref} className="block font-mono text-[10px] text-orange-400 leading-snug" />
            </>
          ) : (
            <span ref={fallbackRef} className="block font-mono text-[10px] text-app-text/90" />
          )}
        </div>,
        document.body
      )}
    </>
  );
};

interface TradeRecordRowProps {
  t: StockTrade; stock: StockEntry; pnlMap: Record<string, number>; pendingMap?: Record<string, number>;
  onToggle: (t: StockTrade) => void; onEdit: (t: StockTrade) => void; onDelete: (t: StockTrade) => void;
  // 修改挂单剩余有效天数（用户点击天数下拉触发）
  onSetTTL?: (t: StockTrade, ttlDays: number) => void;
  // 有效期面板开合通知：面板是 body 级 portal，宿主浮窗需据此避免被鼠标移出误关闭
  onTTLPanelChange?: (open: boolean) => void;
  // 做T模式：卖超记录的 id 集合（仅成交卖出的 ERR 徽标；不参与获利预估）
  errIds?: Set<string>;
  // 做T模式：卖出记录 id → 与其配对的买入记录明细（盈利数字悬停/点击可追溯）
  pairMap?: Record<string, DtPair[]>;
  // 做T模式：买入 id → { original, matched }，matched >= original 表示该买入已被卖出全部对冲
  buyMatchMap?: Record<string, { original: number; matched: number }>;
  // 买入成交行：按现价预估的浮盈（与「卖出挂单」预估同一口径，由上层统一计算）
  buyEstMap?: Record<string, number>;
  // 是否计入税费（含税模式下每条记录展示税费详情）
  taxEnabled?: boolean;
}
const TradeRecordRow: React.FC<TradeRecordRowProps> = ({ t, stock, pnlMap, pendingMap, buyEstMap, onToggle, onEdit, onDelete, onSetTTL, onTTLPanelChange, errIds, pairMap, buyMatchMap, taxEnabled }) => {
  const [confirming, setConfirming] = useState(false);
  const [ttlPanelOpen, setTtlPanelOpen] = useState(false);
  const [ttlPanelPinned, setTtlPanelPinned] = useState(false);
  const ttlBtnRef = useRef<HTMLButtonElement>(null);
  const ttlPanelRef = useRef<HTMLDivElement>(null);
  const ttlHideTimer = useRef<number | null>(null);
  // 长按「挂买/挂卖」徽标跳转公告链接（统一长按判定，见 hooks/useLongPress）
  const fireLinkPress = () => {
    const url = stock.link ? buildAmihexinUrl(stock.link) : '';
    if (!url) return;
    openScheme(url);
  };
  const badgeLongPress = useLongPress(fireLinkPress, {
    delay: 500,
    // 到点即跳（桌面与旧行为一致）；移动端非手势跳转会被静默拦截，抬手时补一次
    retryOnRelease: true,
    enabled: () => t.status === 'pending' && !!stock.link,
  });
  // 有效期面板是 body 级 portal（在宿主元素之外），宿主浮窗需据此保持打开，
  // 否则鼠标移入面板会触发宿主的 mouseleave，浮窗连同面板一起被卸载，表现为"点了没反应"
  useEffect(() => {
    if (!onTTLPanelChange || !ttlPanelOpen) return;
    onTTLPanelChange(true);
    return () => onTTLPanelChange(false);
  }, [ttlPanelOpen, onTTLPanelChange]);
  const stockName = stock.name;
  const currentPrice = stock.price || 0;
  const fmtP = (v: number) => formatPrice(v, stockName);
  // 盈利金额格式化：先消除浮点误差，再让 toLocaleString 自动处理小数零位（250 → "250"，250.50 → "250.5"）
  const fmtProfit = (v: number) => {
    const n = Math.round(v * 100) / 100;
    return n.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  };
  const shares = t.shares ?? 0;
  const price = t.price ?? 0;
  const isErrSell = t.side === 'sell' && t.status === 'filled' && !!errIds && errIds.has(t.id);
  // 对照列表页「交易」列的百分比：成交价与现价的差值百分比，着色逻辑一致
  const diffNum = currentPrice > 0 && price > 0 ? ((currentPrice - price) / price) * 100 : null;
  const isSellFilled = t.side === 'sell' && t.status === 'filled';
  const isBuyFilled = t.side === 'buy' && t.status === 'filled';
  const isPending = t.status === 'pending';
  const fees = taxEnabled ? calcTradeFees(t, stockName) : null;
  // 成交金额公式：与做T配对浮窗共用 tradeAmountFormula（SSOT），税费来自 calcTradeFees
  const amtFormula = tradeAmountFormula(price, shares, fees?.total ?? 0, t.side);
  let likelyFill = false;
  if (isPending && currentPrice > 0 && price > 0) {
    likelyFill = t.side === 'buy' ? currentPrice <= price : currentPrice >= price;
  }
  const pctColor = diffNum != null && isSellFilled && diffNum < 0 ? 'text-brand-green'
    : diffNum != null && isBuyFilled && diffNum > 0 ? 'text-brand-red'
    : diffNum != null && isPending && likelyFill ? 'text-orange-400'
    : 'text-app-rowtext';
  // T 模式下买入行根据配对状态决定划线/调暗样式，两处（总金额、百分比）共享
  const buyMatchStyle = (() => {
    if (t.side !== 'buy' || t.status !== 'filled') return '';
    const m = buyMatchMap?.[t.id];
    if (!m || m.matched <= 0) return '';
    return m.matched >= m.original ? 'line-through opacity-60' : 'opacity-60';
  })();
  // 买入行被卖出抵消时，状态徽标（「买入」/「挂买」按钮）同步使用与百分比数字相同的透明度
  const buyMatchedDim = buyMatchStyle ? 'opacity-60' : '';
  const timeStr = (ts: number) => {
    const d = new Date(ts);
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  const clearHideTimer = () => {
    if (ttlHideTimer.current != null) { clearTimeout(ttlHideTimer.current); ttlHideTimer.current = null; }
  };
  const scheduleHide = (delay = 200) => {
    if (ttlPanelPinned) return; // 固定状态下不自动关
    clearHideTimer();
    ttlHideTimer.current = window.setTimeout(() => setTtlPanelOpen(false), delay);
  };
  const closePanel = () => {
    clearHideTimer();
    setTtlPanelOpen(false);
    setTtlPanelPinned(false);
  };
  // 固定模式下：点浮窗外部自动关闭
  useEffect(() => {
    if (!ttlPanelPinned) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (ttlBtnRef.current?.contains(t)) { closePanel(); return; }
      if (ttlPanelRef.current?.contains(t)) return;
      closePanel();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
    };
  }, [ttlPanelPinned]);
  return (
    <div className="bg-app-input rounded-lg px-2 py-1.5 space-y-1">
      {/* 第一行：公式 + 已实现盈亏 + 状态徽标 */}
      <div className="flex items-center gap-1.5 text-[11px] leading-tight">
        <span className="font-mono font-bold text-app-text whitespace-nowrap">
          <span className={t.side === 'buy' ? 'text-blue-500' : 'text-red-500'}>{fmtP(price)}</span>
          <span className="font-normal text-app-subtext text-[8px]"> × </span>
          <span className="font-normal text-app-subtext">{Number.isInteger(shares) ? shares : shares.toFixed(2)}</span>
          {fees && fees.total > 0 && (
            <FeeTip fees={fees} grossAmount={amtFormula.gross} side={t.side}>
              <span className="font-normal text-app-subtext text-[8px] whitespace-pre"> {amtFormula.sign} </span>
              <span className="font-normal text-app-subtext text-[9px]">{amtFormula.feeTotal.toFixed(2)}</span>
            </FeeTip>
          )}
          <span className="font-normal text-app-subtext text-[8px]"> = </span>
          <span className="font-bold text-app-subtext">
            {amtFormula.total.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}
          </span>
        </span>
        {/* 盈利金额靠右对齐：用空的 ml-auto 占位，无论有没有盈利内容都把右侧一组推到行尾 */}
        <span className="ml-auto flex items-center">
          {(() => {
            const grossAmt = (t.amount ?? (price * shares)) || 0;
            const sellContent = isErrSell ? (
              <ErrTip
                price={price}
                shares={shares}
                amount={grossAmt}
                errShares={shares}
                availableShares={0}
                dateLabel={`${new Date(t.filledAt ?? t.createdAt).getMonth() + 1}月${new Date(t.filledAt ?? t.createdAt).getDate()}日`}
              >
                <span className="font-mono text-[10px] font-bold text-orange-400">ERR</span>
              </ErrTip>
            ) : t.side === 'sell' && pnlMap[t.id] !== undefined ? (
              <span className={`font-mono text-[10px] ${pnlMap[t.id] >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                {`${pnlMap[t.id] >= 0 ? '+' : ''}${fmtProfit(pnlMap[t.id])}`}
              </span>
            ) : t.side === 'sell' && t.status === 'pending' && !!pendingMap && pendingMap[t.id] !== undefined ? (
              // 卖出挂单：预估获利（橙色，与「挂卖」状态徽标同色）同样来自同一移动加权/做T口径，与成交共用一套算法，仅颜色区分
              <span className="font-mono text-[10px] text-orange-400">
                {formatEstProfit(pendingMap[t.id])}
              </span>
            ) : t.side === 'buy' && t.status === 'filled' && buyEstMap?.[t.id] !== undefined && buyEstMap[t.id] >= 0 ? (
              // 买入成交：按现价预估的浮盈（假如此刻以现价卖出），口径与「卖出挂单」预估一致；
              // 灰色表示「仅预估、未实现」；负浮盈直接隐藏，不展示
              <span className="font-mono text-[10px] text-app-subtext">
                {formatEstProfit(buyEstMap[t.id])}
              </span>
            ) : null;
            const tradePairs = pairMap?.[t.id];
            return tradePairs && tradePairs.length > 0
              ? <PairTip pairs={tradePairs} fmtPrice={fmtP}>{sellContent}</PairTip>
              : sellContent;
          })()}
        </span>
        {t.isMerged ? (
          <span className="shrink-0 text-[8px] px-1 py-px rounded-full border font-bold text-app-subtext/60 border-app-border/60 bg-app-text/5">
            {t.side === 'buy' ? '买入汇总' : '卖出汇总'}
          </span>
        ) : (
          <span className="shrink-0 flex items-center gap-1.5">
            {diffNum != null && (
              <span className={`font-mono text-[8px] font-semibold whitespace-nowrap ${pctColor} ${buyMatchStyle}`}>
                {`${diffNum >= 0 ? '+' : ''}${diffNum.toFixed(2)}%`}
              </span>
            )}
            <button
              ref={ttlBtnRef}
              type="button"
              title={t.status === 'pending' && stock.link ? '长按打开公告链接' : undefined}
              style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
              {...badgeLongPress.bind}
              onContextMenu={(e) => {
                // 桌面右键：只屏蔽系统菜单；iOS 长按会派发 contextmenu，用它兜住定时器被打断的情况
                e.preventDefault();
                if (t.status === 'pending' && stock.link) badgeLongPress.trigger();
              }}
              // 悬停打开有效期面板仅对鼠标有效：触屏长按后浏览器会补发 mouseenter，
              // 若照常打开，就会出现「长按跳转公告后又弹出改期限面板」
              onMouseEnter={() => { if (t.status === 'pending' && !badgeLongPress.firedRecently()) { clearHideTimer(); setTtlPanelOpen(true); } }}
              onMouseLeave={() => { if (t.status === 'pending') scheduleHide(); }}
              onClick={(e) => {
                e.stopPropagation();
                // 长按已跳转链接：本次点击只做收尾，不再切换状态/开有效期面板
                if (badgeLongPress.swallowClick()) return;
                if (t.status === 'pending') {
                  if (!ttlPanelOpen) {
                    // 未打开：打开并固定
                    clearHideTimer();
                    setTtlPanelOpen(true);
                    setTtlPanelPinned(true);
                  } else if (!ttlPanelPinned) {
                    // hover 打开的：升级为固定（不关闭）
                    clearHideTimer();
                    setTtlPanelPinned(true);
                  } else {
                    // 已固定：关闭
                    closePanel();
                  }
                } else {
                  onToggle(t);
                }
              }}
              className={`shrink-0 text-[8px] px-1 py-px rounded-full border font-bold cursor-pointer ${buyMatchedDim} ${t.status === 'pending'
                ? (pendingExpirySuffix(t, Date.now()) === '?'
                  ? 'text-gray-500 border-app-border bg-app-text/5'
                  : 'text-orange-400 border-orange-400/40 bg-orange-400/10')
                : t.side === 'buy' ? 'text-brand-red border-brand-red/40 bg-brand-red/10' : 'text-brand-green border-brand-green/40 bg-brand-green/10'}`}
            >
              {tradeStatusLabel(t)}
            </button>
            {ttlPanelOpen && t.status === 'pending' && (() => {
              const rect = ttlBtnRef.current?.getBoundingClientRect();
              if (!rect) return null;
              const base = t.ttlUpdatedAt ?? t.createdAt;
              const ttl = t.ttlDays ?? PENDING_TTL_DAYS;
              const remain = pendingRemainingDays(t, Date.now());
              const deadline = new Date(base);
              deadline.setHours(0, 0, 0, 0);
              deadline.setDate(deadline.getDate() + ttl - 1);
              const deadlineStr = `${deadline.getFullYear()}/${deadline.getMonth() + 1}/${deadline.getDate()}`;
              const opts = [1, 5, 10, 20, 30];
              const suffix = pendingExpirySuffix(t, Date.now());
              const panelW = 190;
              let left = rect.right - panelW;
              left = Math.max(4, left); // 避免贴左边
              return createPortal(
                <div
                  ref={ttlPanelRef}
                  role="dialog"
                  style={{ top: rect.bottom + 4, left }}
                  // 层重要高于宿主交易弹窗（回测 K 线呼出时 z-10000）：否则面板被弹窗盖住，表现为「点了挂单没反应」
                  className="fixed z-[10002] bg-app-card border border-app-border rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.55)] py-2 px-2 text-[10px] text-app-text w-[190px]"
                  onMouseEnter={() => clearHideTimer()}
                  onMouseLeave={() => scheduleHide()}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {/* 顶部：截止日期在前，剩余天数在后（一行） */}
                  <div className="text-center text-[9px] text-app-subtext leading-none">
                    <span>截止 {deadlineStr}</span>
                    <span className="mx-1 text-app-border">·</span>
                    {suffix ? (
                      <span className="text-orange-400 font-bold">{suffix === '!' ? '最后一天' : '已过期'}</span>
                    ) : (
                      <span>剩 {remain} 天</span>
                    )}
                  </div>
                  <div className="my-1.5 h-px bg-app-border" />
                  {/* 中间：TTL 天数选择（分段控件，与对账单页「全部/已持仓/…」同一套样式） */}
                  <div className="flex items-center gap-0.5 rounded-lg bg-app-input p-0.5">
                    {opts.map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => { if (onSetTTL) onSetTTL(t, n); }}
                        className={`flex-1 px-1 py-0.5 rounded-md text-[10px] text-center whitespace-nowrap transition-colors ${n === ttl ? 'bg-app-card text-indigo-400 font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'}`}
                      >
                        {n}天
                      </button>
                    ))}
                  </div>
                  <div className="my-1.5 h-px bg-app-border" />
                  {/* 底部：成交按钮（买红卖绿） */}
                  <button
                    type="button"
                    onClick={() => { closePanel(); onToggle(t); }}
                    className={`w-full py-1 rounded text-[10px] font-bold border cursor-pointer select-none leading-none ${t.side === 'buy' ? 'text-brand-red border-brand-red/40 bg-brand-red/10 hover:bg-brand-red/20' : 'text-brand-green border-brand-green/40 bg-brand-green/10 hover:bg-brand-green/20'}`}
                  >
                    {t.side === 'buy' ? '买入成交' : '卖出成交'}
                  </button>
                </div>,
                document.body
              );
            })()}
          </span>
        )}
      </div>
      {/* 第二行：时间 + 撤单(确认) + 编辑 + 备注 */}
      <div className="flex items-center gap-2 text-[9px] text-app-subtext leading-none">
        <span className="font-mono whitespace-nowrap self-center leading-none">{timeStr(t.filledAt ?? t.createdAt)}</span>
        {!t.isMerged && (
          confirming ? (
            <span className="flex items-center space-x-0.5 -ml-1 translate-y-px select-none">
              <button type="button" onClick={() => { onDelete(t); setConfirming(false); }} className="shrink-0 px-1 py-0.5 rounded text-[9px] font-bold text-brand-red bg-indigo-500/10 hover:bg-brand-red/10 transition-colors inline-flex items-center justify-center self-center leading-none cursor-pointer select-none">确认</button>
              <button type="button" onClick={() => setConfirming(false)} className="shrink-0 px-1 py-0.5 rounded text-[9px] text-app-subtext/70 bg-indigo-500/10 hover:text-indigo-400 hover:bg-indigo-500/20 transition-colors inline-flex items-center justify-center self-center leading-none cursor-pointer select-none">取消</button>
            </span>
          ) : (
            <div className="flex items-center space-x-0.5 -ml-1 translate-y-px select-none">
              {/* 两个按钮都带一层主题紫底：留给触屏"点完还停在悬停态"时也有好看的底色 */}
              <button type="button" onClick={() => setConfirming(true)} className="shrink-0 px-1 py-0.5 rounded text-[9px] text-app-subtext/50 bg-indigo-500/10 hover:text-brand-red hover:bg-brand-red/10 transition-colors inline-flex items-center justify-center self-center leading-none cursor-pointer select-none" title="撤单（删除该记录）">撤单</button>
              <button type="button" onClick={() => onEdit(t)} className="shrink-0 px-1 py-0.5 rounded text-[9px] text-app-subtext/50 bg-indigo-500/10 hover:text-indigo-400 hover:font-bold hover:bg-indigo-500/20 transition-colors inline-flex items-center justify-center self-center leading-none cursor-pointer select-none" title="编辑该记录">编辑</button>
            </div>
          )
        )}
        {t.note && <span className="truncate min-w-0 ml-auto pl-2 self-center leading-none" title={t.note}>{t.note}</span>} {/* pl-2 保证备注与编辑按钮的间距，长备注截断时也不会贴在一起 */}
      </div>
    </div>
  );
}

// ---- 技术指标计算：由 services/indicators 统一实现（列表页与回测图共用） ----

const formatFetchTime = (timestamp: number): string => {
  if (!timestamp || timestamp < 1000000000000) return '-';
  const now = Date.now();
  const diff = now - timestamp;
  
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / (60 * 1000))}分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / (60 * 60 * 1000))}小时前`;
  
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}/${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

const getDividendRateColor = (rate: number, colorRanges: DividendRateColorRange[]): string => {
  if (!rate || rate <= 0) return 'text-app-rowtext';
  const COLOR_MAP: Record<string, string> = {
    'indigo': 'text-indigo-500',
    'gray': 'text-gray-500',
    'red': 'text-red-500',
    'green': 'text-brand-green',
    'yellow': 'text-brand-softYellow',
    'blue': 'text-blue-500',
    'orange': 'text-orange-500',
    'pink': 'text-pink-500',
  };
  for (const range of colorRanges) {
    if (rate >= range.min && rate <= range.max) {
      return COLOR_MAP[range.color] || 'text-app-rowtext';
    }
  }
  return 'text-app-rowtext';
};

const formatRelativeTime = (timestamp: number): string => {
  const now = Date.now();
  const diff = now - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes}分钟前`;
  if (hours < 24) return `${hours}小时前`;
  return `${days}天前`;
};

const formatPercent = (percent: number | null | undefined): string => {
  // 未拉取到行情（changePercent 可能为 undefined）时兜底，避免 undefined.toFixed() 崩溃
  if (percent == null || !Number.isFinite(percent)) return '0.00%';
  return percent.toFixed(2) + '%';
};

// 格式化备忘录最后编辑时间（编辑于：YYYY年M月D日 HH:MM）
const formatMemoTime = (ts?: number): string => {
  if (!ts) return '编辑于 --';
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `编辑于 ${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// 环境标签参考价值（实战含义）：key 为 EnvTag.label，文案取自 docs/行情标签体系说明书.md 第一部分
const ENV_REFERENCE: Record<string, string> = {
  '强进攻周期': '趋势/量能/动能三方共振的黄金时期。策略：重仓持有，逢回踩均线加仓，不轻易言顶。',
  '强防守周期': '鱼尾行情或变盘前夜，趋势还在但内核已弱。策略：只出不进，逐步减仓，锁定利润，等待方向明朗。',
  '弱反弹周期': '空头下的超跌反抽，标准的“逃命波”。策略：仓位重借此坚决减仓，持币观望，绝不追高。',
  '弱筑底周期': '黎明前的黑暗，下跌力量衰竭，大资金暗中吸筹。策略：轻仓试盘，急跌敢买，等放量大阳线确认反转。',
  '震荡变盘期': '方向选择前夜，多空未决。策略：控制仓位，等待突破方向确认。',
  '多头强排列': '主升浪进攻期。回踩 5/10 日线都是高胜算买点，只考虑止盈，不考虑止损离场（除非均线结构被破坏）。',
  '多头弱排列': '高位震荡/上涨中继。趋势未坏但短期赚钱效应下降，适合高抛低吸，不宜追涨杀跌。',
  '空头强排列': '主跌浪/系统性风险。反弹到 5/10 日线是标准“逃命线”，严禁抄底，持仓者应利用反弹止损。',
  '空头弱排列': '震荡筑底期。下跌动能衰竭但上涨趋势未起，适合小仓位试盘，等短期均线上穿的金叉确认。',
  '均线粘合': '方向选择的前夜（极强信号）。向上突破粘合区进入强周期，向下跌破进入弱周期。',
  '量增价升': '真金白银的拉升，趋势具有持续性。持仓不动是最优解。',
  '量缩价升': '动能衰竭的警告。高位易形成“诱多”陷阱，需立刻提高警惕。',
  '量增价跌': '视位置而定：高位是机构高位出货，坚决离场；大跌末端是恐慌盘涌出，往往接近“最后一跌”。',
  '量缩价跌': '无人接盘的阴跌，极其磨人。除非出现放量恐慌盘或大阳线，否则绝不能抄底。',
  '布林收口': '大变盘前的宁静（高价值信号）。盯紧方向：向上突破中轨做多，向下跌破中轨做空或离场。',
  '上轨扩张': '单边强趋势进行中，加速上涨标志。持仓者要拿住，但追高风险极大。',
  '下轨扩张': '单边下跌恐慌中，加速赶底。不要试图接飞刀，必须等价格重新站回下轨之上。',
};

// 环境 chip 配色 + 底座（标签弹窗"环境"区与价格弹窗底栏共用，单一配色来源，勿在别处另写一套）
const ENV_CHIP_CLS: Record<EnvTag['color'], { cls: string; sel: string }> = {
  red: { cls: 'bg-red-500/10 text-red-500 border-red-500/20', sel: ' border-red-500/60' },
  green: { cls: 'bg-green-500/10 text-green-500 border-green-500/20', sel: ' border-green-500/60' },
  orange: { cls: 'bg-orange-500/10 text-orange-500 border-orange-500/20', sel: ' border-orange-500/60' },
  indigo: { cls: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30', sel: ' border-indigo-400/60' },
  slate: { cls: 'bg-slate-500/10 text-slate-400 border-slate-500/30', sel: ' border-slate-400/60' },
};
const ENV_CHIP_BASE = 'inline-flex items-center justify-center rounded text-[9px] font-medium border px-1 py-px cursor-pointer transition-colors';

// 每日量价/MACD 显著信号的参考价值（实战含义）：key 为 DailySignal.kind，
// 与"环境量价（当前状态）"的参考价值区分——这里是时间轴上的转折点/信号提示。
const DAILY_REFERENCE: Record<DailySignal['kind'], string> = {
  'macd-gold': '短期动能转强的转折信号。需放量配合确认，单独金叉可靠性一般，结合量价与环境周期综合判断。',
  'macd-dead': '短期动能转弱的转折信号。已持仓者警惕回调，未持仓者观望等待止跌企稳。',
  'vol-up': '放量当日往往是多方真实进场的确认点。若处低位且趋势向上，延续性强；高位放量需防诱多。',
  'vol-down': '抛压集中释放日。高位放量下跌警惕主力出货；低位放量下跌往往接近恐慌末端，可留意。',
  'vol-shrink': '多空观望的地量，常是变盘前宁静。不构成买卖依据，但值得关注随后的方向突破。',
};

// 每日信号的展示标签（color+缩写，见列表渲染），与浏览器环境/破位标签区分。
const SIG_LABEL: Record<DailySignal['kind'], string> = {
  'macd-gold': 'MACD金叉', 'macd-dead': 'MACD死叉', 'vol-up': '放量上涨', 'vol-down': '放量下跌', 'vol-shrink': '极度缩量',
};


// 股息率曲线周期调节的步长：图表区域滚轮与下方的输入框共用，保证手感一致
const DIVIDEND_CHART_RANGE_STEP = 25;
// 股息率默认周期：图表"重置"、列表股息率周期单元格长按恢复，共用同一默认值，改一处两边同步
const DIVIDEND_CHART_DEFAULT_RANGE = 250;

// 图表底部「平移进度条」：去掉原生滑块把手，填充色从右边缘向左延伸；
// 支持点击任意位置直接定位、按住拖拽连续平移；滚轮平移仍由调用方通过 trackRef + useStepWheel 接管。
const PanProgressBar = React.memo(function PanProgressBar({ trackRef, value, max, onChange }: {
  trackRef: React.RefObject<HTMLDivElement | null>;
  value: number;
  max: number;
  onChange: (next: number) => void;
}) {
  const draggingRef = useRef(false);
  const rectRef = useRef<DOMRect | null>(null);
  const updateFromClientX = (clientX: number) => {
    const rect = rectRef.current ?? trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || max <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onChange(Math.round(ratio * max));
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (max <= 0 || e.button !== 0) return;
    draggingRef.current = true;
    rectRef.current = trackRef.current?.getBoundingClientRect() ?? null;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(e.clientX);
  };
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    rectRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const pct = max > 0 ? Math.max(0, Math.min(100, (1 - value / max) * 100)) : 0;
  return (
    <div
      ref={trackRef}
      className="flex-1 h-4 flex items-center cursor-pointer select-none touch-none"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      role="slider"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
    >
      <div className="relative w-full h-1 rounded-full bg-app-input overflow-hidden">
        <div className="absolute inset-y-0 right-0 rounded-full bg-indigo-500/80" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
});

// 股息率曲线共享组件：详情弹窗与列表页“股息率”浮窗共用一套渲染逻辑，
// 之后任一处的股息率曲线改动都会同时反映到另一处。
const DividendRateCurve = React.memo(function DividendRateCurve({ klines, stock, fallbackDividend, title, period, externalRange, externalOffset, onPeriodChange }: {
  klines: BollKline[];
  stock: StockEntry;
  fallbackDividend: number;
  title?: string;
  ranges: DividendRateColorRange[];
  period?: 'daily' | 'weekly' | 'monthly';
  // 单向同步的图表窗口参数（列表页股息率列的周期/位置）：列表页变化时同步进图表，
  // 图表内调整进度条或周期只改自身内部状态，绝不回写列表页
  externalRange?: number;
  externalOffset?: number;
  // 周期切换（日/周/月）：传入后标题栏显示与「区间价格」按钮同风格的三档按钮
  onPeriodChange?: (p: 'daily' | 'weekly' | 'monthly') => void;
}) {
  const [chartRange, setChartRange] = useState(() => {
    if (period && externalRange !== undefined) return externalRange;
    if (period) {
      try { return Number(localStorage.getItem(`dividendChartRange_${period}`)) || 120; } catch { /* ignore */ }
    }
    return 120;
  });
  const [chartOffset, setChartOffset] = useState(() => {
    if (period && externalOffset !== undefined) return externalOffset;
    if (period) {
      try { return Number(localStorage.getItem(`dividendChartOffset_${period}`)) || 0; } catch { /* ignore */ }
    }
    return 0;
  });
  const sliderRAFRef = useRef<number | null>(null);
  // 单向联动：列表页调整周期/位置时同步进图表；图表内的调整不经过列表页回调，因此不会反向影响列表
  useEffect(() => {
    if (period && externalRange !== undefined) setChartRange(externalRange);
  }, [period, externalRange]);
  useEffect(() => {
    if (period && externalOffset !== undefined) setChartOffset(externalOffset);
  }, [period, externalOffset]);
  const range = Math.min(chartRange, klines.length);
  const updateRange = (v: number) => {
    setChartRange(v);
  };
  const updateOffset = (v: number) => {
    setChartOffset(v);
  };
  // 价格曲线 Y 轴模式：'dynamic' = 按当前区间价格动态取范围；'history' = 按全历史价格区间锁定
  const [priceAxisMode, setPriceAxisMode] = useState<'dynamic' | 'history'>(() => {
    let v = 'dynamic';
    try { v = localStorage.getItem('dividendPriceYAxisMode') || 'dynamic'; } catch { /* ignore */ }
    // 兼容旧的 'fixed' 值，映射为最接近的 'dynamic'
    return v === 'dynamic' || v === 'history' ? v : 'dynamic';
  });

  // 图表区域滚轮/触控板调节周期：与输入框等其它控件完全共用同一套 useStepWheel 机制
  const chartWheelRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<number>(range);
  useEffect(() => { rangeRef.current = range; }, [range]);
  useStepWheel({
    ref: chartWheelRef,
    valueRef: rangeRef,
    step: DIVIDEND_CHART_RANGE_STEP,
    min: 5,
    max: 500,
    onChange: (next) => { updateRange(next); },
    // Mac 触控板双指捏合：按比例缩放周期（张开=放大=周期变小），钳制在有效区间，与双指滑动步进互斥
    pinch: true,
    onPinch: (factor) => { updateRange(Math.max(5, Math.min(500, Math.round(rangeRef.current * factor)))); },
  });

  // 底部平移进度条：光标悬停时用滚轮平移（与项目其它控件共用 useStepWheel；
  // 滚轮直接步进 offset：下滚 → offset 增大 → 进度条填充收缩、显示更早的年份）
  const sliderRef = useRef<HTMLDivElement>(null);
  const sliderMax = Math.max(0, (klines ? klines.length : 0) - range);
  const sliderValueRef = useRef(Math.min(chartOffset, sliderMax));
  useEffect(() => { sliderValueRef.current = Math.min(chartOffset, sliderMax); }, [chartOffset, sliderMax]);
  useStepWheel({
    ref: sliderRef,
    valueRef: sliderValueRef,
    step: 1,
    min: 0,
    max: sliderMax,
    onChange: (next) => updateOffset(next),
  });

  // —— 浮窗跟随移植：固定定位 + 直接改 transform 定位（不触发每帧重渲染），复用回测的边界翻转 ——
  const [floatVisible, setFloatVisible] = useState(false);
  const floatingElRef = useRef<HTMLDivElement>(null);
  // 内容区用 ref 直接写 textContent，避免 setState 触发整组件重渲染、拖慢跟随
  const floatDateRef = useRef<HTMLSpanElement>(null);
  const floatPriceRef = useRef<HTMLSpanElement>(null);
  const floatDividendRef = useRef<HTMLSpanElement>(null);
  const floatRateRef = useRef<HTMLSpanElement>(null);
  const FLOAT_W = 105;
  const FLOAT_H = 92;
  // 双指捏合缩放的起点状态：记录起始两指间距与起始周期，移动时按间距比例映射新周期
  const pinchRef = useRef<{ startDist: number; startRange: number } | null>(null);

  // 图表出现即全局监听方向键调节周期/平移（通过 ref 持最新闭包避免 stale 值）。
  // 注册 effect 放在早退之前，符合 hooks 规则；目标在输入框/编辑区时跳过以免干扰输入。
  const chartKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const fn = (e: KeyboardEvent) => chartKeyRef.current(e);
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, []);

  const currentKlines = klines;
  if (!currentKlines || currentKlines.length === 0) return null;
  const maxRange = currentKlines.length;
  const options = [5, 10, 20, 30, 60, 120, 250, 500].filter(opt => opt <= maxRange);
  const maxOffset = Math.max(0, maxRange - range);
  const offset = Math.min(chartOffset, maxOffset);
  const dividend = fallbackDividend;
  // 最新一根K线所在的年份（当前交易年份）：今年分红未完成，统一用选中年份的预估分红（fallback）计算
  const currentYear = parseInt((currentKlines[currentKlines.length - 1]?.date || '').slice(0, 4), 10);
  const chartData = currentKlines.slice(-range - offset, currentKlines.length - offset).map(k => {
    const byYear = stock.dividendByYear || {};
    const y = parseInt(k.date.slice(0, 4), 10);
    const pointDividend = (!isNaN(y) && y === currentYear) ? dividend
      : (!isNaN(y) && byYear[y] && byYear[y] > 0) ? byYear[y]
      : (!isNaN(y) && byYear[y - 1] && byYear[y - 1] > 0) ? byYear[y - 1]
      : dividend;
    const rate = k.close > 0 ? (pointDividend / k.close) * 100 : 0;
    return {
      date: k.date,
      price: k.close,
      dividend: pointDividend,
      rate: parseFloat(rate.toFixed(2)),
    };
  });
  // 计算 Y 轴 5 条等间距标尺
  const rates = chartData.map(d => d.rate);
  const rawMin = rates.length > 0 ? Math.min(...rates) : 0;
  const rawMax = rates.length > 0 ? Math.max(...rates) : 1;
  const pad = rates.length > 0 ? Math.max((rawMax - rawMin) * 0.1, 0.1) : 0.25;
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;
  const yTicks = rates.length > 0
    ? Array.from({ length: 5 }, (_, i) => yMin + (yMax - yMin) * i / 4)
    : [0, 0.25, 0.5, 0.75, 1];
  const maxTickLen = yTicks.reduce((max, v) => Math.max(max, v.toFixed(1).length + 1), 0);
  const yAxisFontSize = maxTickLen > 5 ? 7 : 8;
  // 价格曲线 Y 轴范围：dynamic = 按当前窗口 chartData 价格 min/max ±10%；history = 按全历史价格 min/max ±10% 锁定
  const priceAxisDomain: [number, number] = (() => {
    const prices = priceAxisMode === 'history' ? currentKlines.map(k => k.close) : chartData.map(d => d.price);
    const pMin = Math.min(...prices);
    const pMax = Math.max(...prices);
    const pPad = Math.max((pMax - pMin) * 0.1, 0.1);
    return [pMin - pPad, pMax + pPad];
  })();
  // X 轴标尺：始终包含首尾日期，中间均匀分布
  const xTicks = chartData.length > 0
    ? Array.from({ length: 6 }, (_, i) => chartData[Math.round(i * (chartData.length - 1) / 5)]?.date).filter(Boolean)
    : [];

  // 可视窗口内的四个极值点：最高/最低价（价格线）、最高/最低股息率（股息率线），用于在曲线上打点标注
  const maxPricePt = chartData.length > 0 ? chartData.reduce((a, b) => a.price > b.price ? a : b) : null;
  const minPricePt = chartData.length > 0 ? chartData.reduce((a, b) => a.price < b.price ? a : b) : null;
  const maxRatePt = chartData.length > 0 ? chartData.reduce((a, b) => a.rate > b.rate ? a : b) : null;
  const minRatePt = chartData.length > 0 ? chartData.reduce((a, b) => a.rate < b.rate ? a : b) : null;

  // 浮窗跟随：定位窗口（transform），并把指针 X 映射到最近 K 线点、直接改 textContent 填充真实数据。
  // 全程不 setState、不触发 React 重渲染，保证高频跟随。
  // clientX/clientY 由鼠标或触摸统一传入：鼠标走 onMouseMove，触屏走 onTouchStart/onTouchMove（手指移动即实时跟随，不等松开）。
  // 触屏(isTouch)偏移策略：X 距手指更远防遮挡、Y 让弹窗中心对准手指触碰点；鼠标保持默认 +12。
  const updateFloat = (clientX: number, clientY: number, isTouch = false) => {
    const el = floatingElRef.current;
    if (!el) return;
    const ox = isTouch ? 40 : 12;
    const oy = isTouch ? -FLOAT_H / 2 : 12;
    let x = clientX + ox;
    let y = clientY + oy;
    if (x + FLOAT_W > window.innerWidth - 8) x = Math.max(8, clientX - FLOAT_W - ox);
    if (y + FLOAT_H > window.innerHeight - 8) y = Math.max(8, clientY - FLOAT_H - oy);
    el.style.transform = `translate(${x}px, ${y}px)`;

    const container = chartWheelRef.current;
    if (!container || chartData.length === 0) return;
    const rect = container.getBoundingClientRect();
    const plotW = rect.width - 2 - 5; // 与 LineChart margin 左2 右5 保持一致
    const relX = clientX - rect.left - 2;
    const idx = Math.max(0, Math.min(chartData.length - 1, Math.round((relX / plotW) * (chartData.length - 1))));
    const d = chartData[idx];
    if (floatDateRef.current) floatDateRef.current.textContent = d.date;
    if (floatPriceRef.current) floatPriceRef.current.textContent = `¥${d.price.toFixed(2)}`;
    if (floatDividendRef.current) floatDividendRef.current.textContent = `¥${d.dividend.toFixed(3)}`;
    if (floatRateRef.current) floatRateRef.current.textContent = `${d.rate.toFixed(2)}%`;
  };
  const handleFloatMove = (e: React.MouseEvent<HTMLDivElement>) => updateFloat(e.clientX, e.clientY);
  // 触屏统一入口：单指→浮窗实时跟随；双指→捏合缩放调节周期（间距比例映射到周期，钳制在有效区间）
  const handleChartTouch = (e: React.TouchEvent<HTMLDivElement>) => {
    const ts = e.touches;
    if (ts.length >= 2) {
      // 双指捏合：起始两指间距为基准，移动时按当前间距/起始间距的比例反向映射周期（张开=放大=周期变小）
      e.preventDefault();
      const dist = Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY);
      if (!pinchRef.current) {
        pinchRef.current = { startDist: dist || 1, startRange: rangeRef.current };
      } else {
        const { startDist, startRange } = pinchRef.current;
        const ratio = startDist > 0 ? dist / startDist : 1;
        const lo = options.length > 0 ? options[0] : 5;
        const hi = options.length > 0 ? options[options.length - 1] : maxRange;
        const next = Math.max(lo, Math.min(hi, Math.round(startRange / ratio)));
        if (next !== rangeRef.current) updateRange(next);
      }
      return;
    }
    // 单指：恢复浮窗跟随，手指移动实时跟随（读取 touches[0]），松开后浮窗停留在最后位置，不主动隐藏
    pinchRef.current = null;
    const t = ts[0];
    if (!t) return;
    setFloatVisible(true);
    updateFloat(t.clientX, t.clientY, true);
  };
  const handleFloatLeave = () => setFloatVisible(false);

  // 方向键逻辑：上下改周期（与滚轮/输入框同一步长并钳制在有效区间），左右平移底部滑块（每次移动5%）
  chartKeyRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const lo = options.length > 0 ? options[0] : 5;
      const hi = options.length > 0 ? options[options.length - 1] : maxRange;
      const next = e.key === 'ArrowUp' ? range + DIVIDEND_CHART_RANGE_STEP : range - DIVIDEND_CHART_RANGE_STEP;
      updateRange(Math.min(hi, Math.max(lo, next)));
      updateOffset(0);
    } else if (e.key === '/') {
      e.preventDefault();
      updateRange(DIVIDEND_CHART_DEFAULT_RANGE);
      updateOffset(0);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const delta = Math.max(1, Math.round(maxOffset * 0.05));
      if (e.key === 'ArrowLeft') updateOffset(Math.min(maxOffset, offset + delta));
      else updateOffset(Math.max(0, offset - delta));
    }
  };

  return (
    <div className="border-t border-app-border bg-app-card pt-2">
      <div className="flex items-center mb-1">
        <span className="text-[10px] text-app-subtext shrink-0">{title.replace(/（([日月周]?)线）/, (m, unit) => `（${range}${unit}线）`)}</span>
        <button
          type="button"
          title="重置周期为250"
          className="p-0.5 text-app-subtext hover:text-app-text transition-colors shrink-0"
          onClick={() => { updateRange(250); updateOffset(0); }}
        >
          <RotateCcw size={11} strokeWidth={2} />
        </button>
        <div className="ml-auto flex items-center gap-1 shrink-0">
          {onPeriodChange && ([
            { key: 'daily' as const, label: '日' },
            { key: 'weekly' as const, label: '周' },
            { key: 'monthly' as const, label: '月' },
          ]).map(item => (
            <button
              key={item.key}
              type="button"
              title={`按${item.label}线计算股息率`}
              onClick={() => onPeriodChange(item.key)}
              className={`text-[9px] px-1.5 py-0.5 rounded border transition-colors ${
                period === item.key
                  ? 'border-indigo-500/50 text-indigo-400 hover:bg-app-hover/50'
                  : 'border-app-border text-[rgba(148,163,184,0.4)] hover:bg-app-hover/50'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            title=""
            className="text-[9px] px-1.5 py-0.5 rounded border border-app-border text-[rgba(148,163,184,0.4)] hover:bg-app-hover/50"
            onClick={() => {
              const next = priceAxisMode === 'dynamic' ? 'history' : 'dynamic';
              setPriceAxisMode(next);
              try { localStorage.setItem('dividendPriceYAxisMode', next); } catch { /* ignore */ }
            }}
          >
            {priceAxisMode === 'dynamic' ? '区间价格' : '历史价格'}
          </button>
        </div>
      </div>
      <div
        ref={chartWheelRef}
        className="h-[172px] w-full select-none touch-none"
        onMouseMove={handleFloatMove}
        onMouseEnter={() => setFloatVisible(true)}
        onMouseLeave={handleFloatLeave}
        onTouchStart={handleChartTouch}
        onTouchMove={handleChartTouch}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 5, right: 10, left: 4, bottom: 0 }}>
            {yTicks.map((v, i) => (
              <ReferenceLine key={`grid-h-${i}`} y={v} stroke="rgba(148,163,184,0.15)" strokeDasharray="3 3" />
            ))}
            <XAxis
              dataKey="date"
              tick={{ fontSize: 9, fill: '#94a3b8' }}
              stroke="rgba(148,163,184,0.3)"
              tickLine={false}
              axisLine={false}
              ticks={xTicks}
              tickMargin={6}
              tickFormatter={(v: string) => {
                const xFirst = xTicks[0];
                const xLast = xTicks[xTicks.length - 1];
                if (v === xFirst) return v;
                if (v === xLast && xLast?.slice(0, 4) !== xFirst?.slice(0, 4)) return v;
                return v.length >= 10 ? v.slice(5, 10) : v;
              }}
            />
            <YAxis
              tick={(tp: any) => {
                const { y, payload } = tp;
                return (
                  <text x={0} y={y} dy={0.355} fontSize={yAxisFontSize} fill="#94a3b8" textAnchor="start">
                    {`${(payload.value as number).toFixed(1)}%`}
                  </text>
                );
              }}
              stroke="rgba(148,163,184,0.3)"
              tickLine={false}
              axisLine={false}
              domain={[yTicks[0] - (yTicks[4] - yTicks[0]) * 0.06, yTicks[4] + (yTicks[4] - yTicks[0]) * 0.06]}
              ticks={yTicks}
              width={30}
            />
            <YAxis
              yAxisId="price"
              orientation="right"
              hide={true}
              domain={priceAxisDomain}
            />
            <Tooltip
              // 内容盒已迁移到上方固定浮窗，这里只保留垂直光标线，避免出现两个弹窗
              content={() => null}
              cursor={{ stroke: 'rgba(99,102,241,0.4)', strokeWidth: 1 }}
            />
            <Line
              type="monotone"
              dataKey="rate"
              stroke="#6366f1"
              strokeWidth={1.2}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              yAxisId="price"
              type="monotone"
              dataKey="price"
              stroke="rgba(148,163,184,0.4)"
              strokeWidth={1}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            {/* 极值点标注：在各自曲线上打点并标注数字（仿回测K线），最高/最低价 与 最高/最低股息率 */}
            {chartData.length > 0 && maxPricePt && minPricePt && maxRatePt && minRatePt && (
              <>
                <ReferenceDot x={maxPricePt.date} y={maxPricePt.price} yAxisId="price" r={0} stroke="none" label={{ value: maxPricePt.price.toFixed(2), position: 'top', fontSize: 8, fill: 'rgba(148,163,184,0.85)' }} />
                <ReferenceDot x={minPricePt.date} y={minPricePt.price} yAxisId="price" r={0} stroke="none" label={{ value: minPricePt.price.toFixed(2), position: 'bottom', fontSize: 8, fill: 'rgba(148,163,184,0.85)' }} />
                <ReferenceDot x={maxRatePt.date} y={maxRatePt.rate} r={0} stroke="none" label={{ value: `${maxRatePt.rate.toFixed(2)}%`, position: 'top', fontSize: 8, fill: '#6366f1' }} />
                <ReferenceDot x={minRatePt.date} y={minRatePt.rate} r={0} stroke="none" label={{ value: `${minRatePt.rate.toFixed(2)}%`, position: 'bottom', fontSize: 8, fill: '#6366f1' }} />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {/* 固定定位 + transform/textContent 直接写 DOM 的悬浮窗：内容随时命中、绝不触发 React 重渲染
         容器与字体沿用 PriceInfoPopover，标题只留日期、数据单行白色显示 */}
      {/* 悬浮窗必须挂到 body：外层弹窗带 transform（translateY(-50%)）与 overflow 裁剪，
          若留在弹窗内，fixed 定位会以弹窗为包含块并被裁掉，导致浮窗不显示 */}
      {createPortal(<div
        ref={floatingElRef}
        className={`pointer-events-none fixed left-0 top-0 z-[59] bg-app-input border border-slate-500/40 rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] overflow-hidden transition-opacity duration-100 ${floatVisible ? 'opacity-100' : 'opacity-0'}`}
        style={{ width: 105 }}
      >
        <div className="px-2.5 py-1.5 border-b border-app-border bg-app-input flex items-center justify-center">
          <span className="font-mono text-[10px] text-app-subtext" ref={floatDateRef} />
        </div>
        <div className="px-2.5 py-1.5 bg-app-card space-y-1">
            <div className="flex items-baseline justify-between">
              <span className="text-[10px] text-app-subtext whitespace-nowrap">股价</span>
              <span className="font-mono text-[11px] text-slate-400" ref={floatPriceRef} />
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-[10px] text-app-subtext whitespace-nowrap">股息</span>
              <span className="font-mono text-[11px] text-slate-400" ref={floatRateRef} />
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-[10px] text-app-subtext whitespace-nowrap">分红</span>
              <span className="font-mono text-[11px] text-slate-400" ref={floatDividendRef} />
            </div>
          </div>
      </div>, document.body)}
      <div className="flex items-center gap-2 mt-1 mb-1.5">
        <PanProgressBar
          trackRef={sliderRef}
          value={maxOffset - offset}
          max={maxOffset}
          onChange={(next) => {
            const newOffset = maxOffset - next;
            if (sliderRAFRef.current) cancelAnimationFrame(sliderRAFRef.current);
            sliderRAFRef.current = requestAnimationFrame(() => {
              sliderRAFRef.current = null;
              updateOffset(newOffset);
            });
          }}
        />
      </div>
    </div>
  );
});

// 年度分红图表：每股派息、派现总额、归母净利润、股利支付率四组数据。
// 悬浮窗沿用股息率曲线的模式：固定定位 + 直接改 transform 定位、直接写 textContent 填内容，
// 全程不触发 React 重渲染，保证高频跟随。
const ANNUAL_FLOAT_W = 152;
const ANNUAL_FLOAT_H = 108;

type AnnualChartRow = {
  year: string;
  perShare: number | null; // 每股派息（元）
  total: number | null;    // 派现总额（亿元）
  profit: number | null;   // 归母净利润（亿元）
  payout: number | null;   // 股利支付率（%）
  perSharePlot: number;    // 曲线用值：缺失时按 0 落点
  payoutPlot: number;      // 曲线用值：缺失时按 0 落点
};

const AnnualDividendChart = React.memo(function AnnualDividendChart({ stock }: { stock: StockEntry }) {
  const [windowOffset, setWindowOffset] = useState(0);
  const [floatVisible, setFloatVisible] = useState(false);
  const floatElRef = useRef<HTMLDivElement>(null);
  const chartBoxRef = useRef<HTMLDivElement>(null);
  const floatYearRef = useRef<HTMLSpanElement>(null);
  const floatPerShareRef = useRef<HTMLSpanElement>(null);
  const floatTotalRef = useRef<HTMLSpanElement>(null);
  const floatProfitRef = useRef<HTMLSpanElement>(null);
  const floatPayoutRef = useRef<HTMLSpanElement>(null);

  const byYear = stock.dividendByYear || {};
  const totals = stock.dividendTotalByYear || {};
  const profits = stock.parentNetProfitByYear || {};
  // 年份取三份数据的并集；缺值留空（不补 0），避免把「未披露」画成「0」
  const years = Array.from(new Set([
    ...Object.keys(byYear),
    ...Object.keys(totals),
    ...Object.keys(profits),
  ])).map(Number).filter(y => !isNaN(y)).sort((a, b) => a - b);
  // 默认一屏 10 年，用底部滑块平移（offset 从最新年份往回数）
  const WINDOW_YEARS = 10;
  const maxWindowOffset = Math.max(0, years.length - WINDOW_YEARS);
  const offset = Math.min(windowOffset, maxWindowOffset);
  const visibleYears = years.slice(years.length - WINDOW_YEARS - offset, years.length - offset);

  // 底部平移进度条：光标悬停时用滚轮平移（复用项目统一的 useStepWheel；
  // 滚轮直接步进 offset：下滚 → offset 增大 → 进度条填充收缩、显示更早的年份）
  const sliderRef = useRef<HTMLDivElement>(null);
  const sliderValueRef = useRef(Math.min(offset, maxWindowOffset));
  useEffect(() => { sliderValueRef.current = Math.min(offset, maxWindowOffset); }, [offset, maxWindowOffset]);
  useStepWheel({
    ref: sliderRef,
    valueRef: sliderValueRef,
    step: 1,
    min: 0,
    max: maxWindowOffset,
    onChange: (next) => setWindowOffset(next),
  });
  const toYi = (v: number | undefined): number | null => (v == null ? null : Math.round(v / 1e6) / 100);
  const chartData: AnnualChartRow[] = visibleYears.map(y => {
    const total = totals[y];
    const profit = profits[y];
    // 归母净利润为负/缺失时不算支付率（负值的比率没有意义）
    const ratio = total != null && profit != null && profit > 0 ? (total / profit) * 100 : null;
    const payoutValue = ratio == null ? null : Math.round(ratio * 10) / 10;
    const perShareValue = byYear[y] ?? null;
    return {
      year: y.toString(),
      perShare: perShareValue,
      total: toYi(total),
      profit: toYi(profit),
      payout: payoutValue,
      // 曲线在缺失年份落到 0，避免断线留下"空洞"
      perSharePlot: perShareValue ?? 0,
      payoutPlot: payoutValue ?? 0,
    };
  });

  // 浮窗跟随：定位窗口（transform），并把指针 X 映射到最近年份、直接改 textContent 填充数据
  const updateFloat = (clientX: number, clientY: number, isTouch = false) => {
    const el = floatElRef.current;
    if (!el) return;
    const ox = isTouch ? 40 : 12;
    const oy = isTouch ? -ANNUAL_FLOAT_H / 2 : 12;
    let x = clientX + ox;
    let y = clientY + oy;
    if (x + ANNUAL_FLOAT_W > window.innerWidth - 8) x = Math.max(8, clientX - ANNUAL_FLOAT_W - ox);
    if (y + ANNUAL_FLOAT_H > window.innerHeight - 8) y = Math.max(8, clientY - ANNUAL_FLOAT_H - oy);
    el.style.transform = `translate(${x}px, ${y}px)`;

    const box = chartBoxRef.current;
    if (!box || chartData.length === 0) return;
    const rect = box.getBoundingClientRect();
    // 绘图区左右内边距：金额模式左轴 32 + 右轴 24；老数据单线模式左轴 30 + 右外边距 10
    const padLeft = hasAmountData ? 32 : 30;
    const padRight = hasAmountData ? 24 : 10;
    const plotW = Math.max(1, rect.width - padLeft - padRight);
    const relX = clientX - rect.left - padLeft;
    const idx = Math.max(0, Math.min(chartData.length - 1, Math.floor((relX / plotW) * chartData.length)));
    const d = chartData[idx];
    if (floatYearRef.current) floatYearRef.current.textContent = `${d.year} 年`;
    if (floatPerShareRef.current) {
      floatPerShareRef.current.textContent = d.perShare == null ? '-' : `¥${Number(d.perShare.toFixed(4))}`;
    }
    if (floatTotalRef.current) {
      floatTotalRef.current.textContent = d.total == null ? '-' : `${d.total.toFixed(2)} 亿`;
    }
    if (floatProfitRef.current) {
      floatProfitRef.current.textContent = d.profit == null ? '-' : `${d.profit.toFixed(2)} 亿`;
    }
    if (floatPayoutRef.current) {
      floatPayoutRef.current.textContent = d.payout == null ? '-' : `${d.payout.toFixed(1)}%`;
    }
  };
  const handleFloatMove = (e: React.MouseEvent<HTMLDivElement>) => updateFloat(e.clientX, e.clientY);
  const handleFloatTouch = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    setFloatVisible(true);
    updateFloat(t.clientX, t.clientY, true);
  };

  if (chartData.length === 0) {
    return (
      <div className="h-[120px] flex items-center justify-center text-[10px] text-app-subtext">
        暂无分红数据（点击右上方刷新按钮拉取）
      </div>
    );
  }
  // 有金额数据 → 双轴（左金额、右百分比）；老数据只有每股派息 → 退化为原单线图
  const hasAmountData = chartData.some(d => d.total != null || d.profit != null);
  const amountValues = chartData
    .flatMap(d => [d.total, d.profit])
    .filter((v): v is number => v != null);
  const amountMin = amountValues.length ? Math.min(0, ...amountValues) : 0;
  const amountMax = amountValues.length ? Math.max(0, ...amountValues) : 1;
  const maxPayout = Math.max(0, ...chartData.map(d => d.payout ?? 0));
  // 右轴上限取 25 的倍数，配合固定 25% 步长，刻度永远是等间距的一档 25%
  const payoutMax = Math.max(100, Math.ceil(maxPayout / 25) * 25);
  // 三轴共享同一零轴：金额轴出现负值时，按同一比例把其余轴向下扩出负区间，
  // 使 0 在所有轴上落在同一像素高度（与同花顺的处理一致）
  const zeroRatio = amountMax > amountMin
    ? Math.min(0.6, Math.max(0, -amountMin / (amountMax - amountMin)))
    : 0;
  const ratioMin = zeroRatio > 0 ? -(payoutMax * zeroRatio) / (1 - zeroRatio) : 0;
  // 网格步长按区间大小自适应：正常情况是 25% 一档（0/25/50/75/100）。
  // 支付率异常高的个股（如净利润极低导致 1000%+）若仍按 25% 一档，会产生上百条虚线，
  // 密集虚线在渲染时相位对齐、视觉上变成一片竖条纹，因此改为放大步长、把线条数控制在一屏 6 条内。
  const ratioRange = payoutMax - ratioMin;
  const ratioStep = [25, 50, 100, 200, 250, 500, 1000, 2000]
    .find(step => ratioRange / step <= 6) ?? 2000;
  const ratioTicks: number[] = [];
  for (let v = Math.ceil(ratioMin / ratioStep) * ratioStep; v <= payoutMax + 1e-6; v += ratioStep) {
    ratioTicks.push(Math.round(v));
  }
  const annualDividends = chartData.map(d => d.perShare ?? 0);
  const maxAnnualDiv = Math.max(0.0001, ...annualDividends);
  const perShareMin = zeroRatio > 0 ? -(maxAnnualDiv * zeroRatio) / (1 - zeroRatio) : 0;
  const annualTickLen = maxAnnualDiv.toFixed(1).length + 1;
  const annualYAxisFontSize = annualTickLen > 5 ? 7 : 9;
  const fmtYi = (v: number) => `${Math.round(v)}亿`;
  // 两根柱要完全重合：显式指定同一 barSize，再把组内间距设为负的同等值。
  // 可视区宽度按经验值 170px 估算，保证 barSize 小于类目宽度（否则 recharts 会重置间距）。
  const bandEstimate = 170 / Math.max(1, chartData.length);
  const barWidth = Math.max(4, Math.min(14, Math.floor(bandEstimate * 0.55)));
  // 谁更高谁在后：逐年决定叠放顺序，高柱先画（作背景）、矮柱后画（完整露出），
  // 这样无论哪根更高，两根柱子的轮廓都能看见，而不是被较高的柱子整根盖住。
  const PROFIT_FILL = 'rgba(99,102,241,0.8)';
  const TOTAL_FILL = '#38bdf8';
  const barLayers = chartData.map(d => {
    const p = d.profit;
    const t = d.total;
    if (p == null && t == null) {
      return { back: null, front: null, backFill: PROFIT_FILL, frontFill: TOTAL_FILL };
    }
    if (p == null || t == null) {
      const only = p ?? t;
      const isProfit = p != null;
      return {
        back: only,
        front: null,
        backFill: isProfit ? PROFIT_FILL : TOTAL_FILL,
        frontFill: isProfit ? TOTAL_FILL : PROFIT_FILL,
      };
    }
    // 负值取绝对值比较柱体的长度（同为负值时更长的柱子同样应该退到后面）
    const profitHigher = Math.abs(p) >= Math.abs(t);
    return {
      back: profitHigher ? p : t,
      front: profitHigher ? t : p,
      backFill: profitHigher ? PROFIT_FILL : TOTAL_FILL,
      frontFill: profitHigher ? TOTAL_FILL : PROFIT_FILL,
    };
  });
  const chartRows = chartData.map((d, i) => ({
    ...d,
    barBack: barLayers[i].back,
    barFront: barLayers[i].front,
  }));

  return (
    <>
      <div
        ref={chartBoxRef}
        className={`${hasAmountData ? 'h-[150px]' : 'h-[120px]'} w-full select-none touch-none outline-none focus-visible:outline-2 focus-visible:outline-indigo-500/50 [&_svg]:outline-none [&_svg]:focus:outline-none`}
        onMouseMove={handleFloatMove}
        onMouseEnter={() => setFloatVisible(true)}
        onMouseLeave={() => setFloatVisible(false)}
        onTouchStart={handleFloatTouch}
        onTouchMove={handleFloatTouch}
      >
        <ResponsiveContainer width="100%" height="100%">
          {hasAmountData ? (
            <ComposedChart
              data={chartRows}
              margin={{ top: 5, right: 0, left: 0, bottom: 0 }}
              // 组内间距 = -barSize，使第二根柱与第一根柱落在同一 x 位置（完全重合）
              barGap={-barWidth}
              barCategoryGap="18%"
            >
              {/* 横向网格改由右轴 5 档 ReferenceLine 绘制，避免多轴刻度产生不对齐的虚线 */}
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" horizontal={false} vertical={false} />
              <XAxis
                dataKey="year"
                tick={{ fontSize: 8, fill: '#94a3b8' }}
                stroke="rgba(148,163,184,0.3)"
                tickLine={false}
                axisLine={false}
                minTickGap={10}
                height={14}
                tickMargin={2}
              />
              <YAxis
                yAxisId="amount"
                tick={{ fontSize: 7, fill: '#94a3b8' }}
                stroke="rgba(148,163,184,0.3)"
                tickLine={false}
                axisLine={false}
                domain={[amountMin, amountMax]}
                width={32}
                tickFormatter={fmtYi}
              />
              {/* 每股派息只用一根隐藏的左轴承载刻度，不显示标尺；负区间与金额轴按同一零轴比例扩出 */}
              <YAxis
                yAxisId="perShare"
                hide
                domain={[perShareMin, maxAnnualDiv]}
              />
              <YAxis
                yAxisId="ratio"
                orientation="right"
                tick={{ fontSize: 7, fill: '#94a3b8' }}
                stroke="rgba(148,163,184,0.3)"
                tickLine={false}
                axisLine={false}
                domain={[ratioMin, payoutMax]}
                ticks={ratioTicks}
                width={32}
                tickFormatter={v => `${Math.round(v)}%`}
              />
              {/* 5 档对齐虚线：每档百分比一条，横贯整个绘图区 */}
              {ratioTicks.map(v => (
                <ReferenceLine
                  key={`ratio-grid-${v}`}
                  yAxisId="ratio"
                  y={v}
                  stroke="rgba(148,163,184,0.15)"
                  strokeDasharray="3 3"
                />
              ))}
              {/* 共享零轴：金额、百分比、每股派息三条轴的 0 都落在这条线上 */}
              {zeroRatio > 0 && (
                <ReferenceLine
                  yAxisId="amount"
                  y={0}
                  stroke="rgba(148,163,184,0.28)"
                  strokeDasharray="3 3"
                />
              )}
              {/* 内容盒已迁移到固定浮窗，这里只保留垂直光标线 */}
              <Tooltip content={() => null} cursor={{ stroke: 'rgba(99,102,241,0.4)', strokeWidth: 1 }} />
              {/* 底层柱：当年较高的那根（颜色随年份变化），先画作为背景 */}
              <Bar
                yAxisId="amount"
                dataKey="barBack"
                barSize={barWidth}
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              >
                {chartRows.map((d, i) => (
                  <Cell key={`back-${d.year}`} fill={barLayers[i].backFill} />
                ))}
              </Bar>
              {/* 上层柱：当年较矮的那根，与底层柱同宽同位置，完整覆盖露出自身高度 */}
              <Bar
                yAxisId="amount"
                dataKey="barFront"
                barSize={barWidth}
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              >
                {chartRows.map((d, i) => (
                  <Cell key={`front-${d.year}`} fill={barLayers[i].frontFill} />
                ))}
              </Bar>
              <Line
                yAxisId="ratio"
                type="monotone"
                dataKey="payoutPlot"
                stroke="#fb923c"
                strokeWidth={1.4}
                dot={{ r: 2, fill: '#fb923c', strokeWidth: 0 }}
                activeDot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Line
                yAxisId="perShare"
                type="monotone"
                dataKey="perSharePlot"
                stroke="#dc2626"
                strokeWidth={1.4}
                dot={{ r: 1.5, fill: '#dc2626', strokeWidth: 0 }}
                activeDot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          ) : (
            <LineChart data={chartData} margin={{ top: 5, right: 10, left: 4, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
              <XAxis
                dataKey="year"
                tick={{ fontSize: 9, fill: '#94a3b8' }}
                stroke="rgba(148,163,184,0.3)"
                tickLine={false}
                axisLine={false}
                minTickGap={18}
              />
              <YAxis
                tick={{ fontSize: annualYAxisFontSize, fill: '#94a3b8' }}
                stroke="rgba(148,163,184,0.3)"
                tickLine={false}
                axisLine={false}
                domain={[0, 'auto']}
                width={30}
              />
              <Tooltip content={() => null} cursor={{ stroke: 'rgba(99,102,241,0.4)', strokeWidth: 1 }} />
              <Line
                type="monotone"
                dataKey="perShare"
                stroke="#6366f1"
                strokeWidth={1.8}
                dot={{ r: 2, fill: '#6366f1', strokeWidth: 0 }}
                activeDot={false}
                isAnimationActive={false}
              />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      {/* 图例：色块对应柱/线，四组数据，居中放在图表正下方 */}
      {hasAmountData && (
        <div className="flex items-center justify-center gap-2 mt-2 mb-2 text-[9px] text-app-subtext flex-wrap">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-[1px]" style={{ background: 'rgba(99,102,241,0.8)' }} />
            归母净利润
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-[1px]" style={{ background: '#38bdf8' }} />
            派现总额
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-[2px] rounded-full" style={{ background: '#fb923c' }} />
            股利支付率
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-[2px] rounded-full" style={{ background: '#dc2626' }} />
            每股派息
          </span>
        </div>
      )}
      {/* 固定定位 + transform/textContent 直接写 DOM 的悬浮窗（与股息率曲线一致） */}
      {/* 与股息率曲线同理：挂到 body，避免被带 transform 的外层弹窗当作包含块并裁剪 */}
      {createPortal(<div
        ref={floatElRef}
        className={`pointer-events-none fixed left-0 top-0 z-[59] bg-app-input border border-slate-500/40 rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] overflow-hidden transition-opacity duration-100 ${floatVisible ? 'opacity-100' : 'opacity-0'}`}
        style={{ width: ANNUAL_FLOAT_W }}
      >
        <div className="px-2.5 py-1 border-b border-app-border bg-app-input flex items-center justify-center">
          <span className="font-mono text-[10px] text-app-subtext" ref={floatYearRef} />
        </div>
        <div className="px-2.5 py-1.5 bg-app-card space-y-0.5">
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] text-app-subtext whitespace-nowrap">每股派息</span>
            <span className="font-mono text-[11px]" style={{ color: '#dc2626' }} ref={floatPerShareRef} />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] text-app-subtext whitespace-nowrap">派现总额</span>
            <span className="font-mono text-[11px]" style={{ color: '#38bdf8' }} ref={floatTotalRef} />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] text-app-subtext whitespace-nowrap">归母净利润</span>
            <span className="font-mono text-[11px]" style={{ color: '#a5b4fc' }} ref={floatProfitRef} />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-[10px] text-app-subtext whitespace-nowrap">股利支付率</span>
            <span className="font-mono text-[11px]" style={{ color: '#fb923c' }} ref={floatPayoutRef} />
          </div>
        </div>
      </div>, document.body)}
      {/* 底部平移进度条：与股息率曲线共用同一实现，仅在年份超过一屏时出现 */}
      {maxWindowOffset > 0 && (
        <div className="flex items-center gap-2 mt-1">
          <PanProgressBar
            trackRef={sliderRef}
            value={maxWindowOffset - offset}
            max={maxWindowOffset}
            onChange={(next) => setWindowOffset(maxWindowOffset - next)}
          />
        </div>
      )}
    </>
  );
});

// 支撑/压力位浮窗中的一行：plain 为纯文本行，cell 为带名称的表格行（名称可着色，price 为该行对应价格）
type SrRow =
  | { kind: 'plain'; text: string }
  | { kind: 'cell'; name: string; color?: string; opacity?: number; rest: string; price?: number };

// 支撑/压力位弹窗的表格体 —— 单一实现：MA & BOLL 入口弹窗 与 列表/交易入口弹窗共用。
// 组件自身不决定点击用途，只把点击到的价格 + 名称通过 onPriceClick 抛给调用方；
// 仅在外部传入了 onPriceClick（即确有消费方关心点击）时，悬停才出现整行下划线。
const SupportResistanceRows: React.FC<{
  rows: SrRow[] | null;
  fallback: string | null;
  onPriceClick?: (price: number, name: string) => void;
}> = ({ rows, fallback, onPriceClick }) => (
  <div className="px-2.5 py-1.5 font-mono text-[12px] text-app-rowtext whitespace-pre leading-[1.75] text-left">
    {rows && rows.length > 0 ? (
      rows.map((row, i) => {
        if (row.kind === 'plain') return <div key={i} className="whitespace-pre">{row.text}</div>;
        const clickable = !!onPriceClick && row.price != null;
        return (
          <div
            key={i}
            className={`whitespace-pre rounded-sm${clickable ? ' cursor-pointer hover:bg-app-text/10 hover:underline transition-colors' : ''}`}
            style={row.color ? { color: row.color, opacity: row.opacity } : (row.opacity ? { opacity: row.opacity } : undefined)}
            onMouseDown={clickable ? (e) => e.stopPropagation() : undefined}
            onClick={clickable ? () => {
              // 同一价格可能对应多个位置（如 日中 / 日20），全部如实带上，按展示顺序去重
              const names: string[] = [];
              rows.forEach(r => {
                if (r.kind === 'plain' || r.price == null) return;
                if (Math.abs(r.price - (row.price as number)) > 1e-9) return;
                const n = r.name.trim();
                if (n && !names.includes(n)) names.push(n);
              });
              onPriceClick!(row.price as number, formatLevelNames(names));
            } : undefined}
          >
            <span>{row.name}</span>
            <span>{row.rest}</span>
          </div>
        );
      })
    ) : (
      fallback
    )}
  </div>
);

// 标签排序（单一实现）：与「标签」列排序完全一致——有标签的在前，标签内容按本地化字典序。
// 批量拉取 BOLL 前会强制切到该排序并按它发请求：标签只依赖本地数据、不依赖待拉取的 K 线，
// 因此能保证"请求顺序 = 列表从上到下顺序"，不会因 BOLL 数据陆续到达后重排而错位。
const sortStocksByTag = (list: StockEntry[]): StockEntry[] =>
  [...list].sort((a, b) => {
    const aHasTag = a.tag && a.tag.trim() ? 0 : 1;
    const bHasTag = b.tag && b.tag.trim() ? 0 : 1;
    if (aHasTag !== bHasTag) return aHasTag - bHasTag;
    return (a.tag || '').trim().localeCompare((b.tag || '').trim());
  });

// 请求日志快照读取器（模块级常量，保证引用稳定，供 useSyncExternalStore 使用）
const getRequestLogSnapshot = () => requestLogService.getSnapshot();

// 过期 BOLL 单元格标记：纯深色底（不再用斜纹）。
// 斜纹需要 background-attachment: fixed，滚动时每个单元格都要重绘纹理，长列表滚动会掉帧，
// 因此改为纯色背景类，交给合成层处理，滚动更顺滑。
const STALE_BOLL_CLS = 'bg-app-input hover:bg-app-input/70';

// 交易弹窗持仓概要卡片的「BOLL 行」（第三行）：与上方两行同风格的三列单元格。
// 展示口径与列表页 BOLL 单元格完全一致（SSOT）：轨道标签/箭头/连续天数来自 buildBollBandTextParts，
// 轨道判定来自 getBollPosition。三列等分，每列两行（轨道标签 / 轨道价），窄屏不溢出。
// 第三项「距轨道%」默认隐藏：鼠标悬停整行时临时展示；触屏端单击整行切换固定展示/隐藏。
const BollPeriodSummary: React.FC<{
  periods: { key: BollPeriod; data: BollData | null }[];
  price: number;
  stockName?: string;
}> = ({ periods, price, stockName }) => {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const pointerTypeRef = useRef<string>('');
  // 只有「悬停可用」的设备（鼠标）才走 hover 临时展示：触屏点击时浏览器会补发 mouseenter，
  // 若照常置 hovered=true，pinned 再切换也始终为「显示」，表现为单击只能展示、无法隐藏。
  const canHoverRef = useRef(typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  const showPercent = hovered || pinned;
  return (
    <div
      className="px-2.5 py-2 grid grid-cols-3 gap-1"
      onMouseEnter={() => { if (canHoverRef.current) setHovered(true); }}
      onMouseLeave={() => { if (canHoverRef.current) setHovered(false); }}
      onPointerDown={(e) => { pointerTypeRef.current = e.pointerType; }}
      onClick={() => { if (pointerTypeRef.current === 'touch') setPinned(v => !v); }}
    >
      {periods.map(({ key, data }) => {
        const pos = price > 0 ? getBollPosition(data, price) : null;
        const bandColor = pos?.band === 'upper' ? 'text-brand-red' : pos?.band === 'lower' ? 'text-brand-green' : 'text-blue-500';
        const display = pos ? classifyBollBandDisplay(pos.band, pos.percent) : null;
        // 连续天数仅日线统计（与列表单元格一致）：日中不参与计数
        const explain: BollStreakExplain | null = key === 'daily' && pos
          ? explainBollBandStreak(data?.klines, pos.band === 'mid' ? 'upper' : pos.band)
          : null;
        const streak = pos && pos.band !== 'mid' ? explain?.streak ?? 0 : 0;
        const parts = pos && display ? buildBollBandTextParts(key, pos.band, display, streak) : null;
        const bandValue = pos && data ? (pos.band === 'upper' ? data.upper : pos.band === 'lower' ? data.lower : data.mid) : undefined;
        const percentStr = pos ? `${pos.percent >= 0 ? '+' : ''}${pos.percent.toFixed(2)}%` : '-';
        return (
          <div key={key} className="flex flex-col items-center gap-0.5">
            {pos ? (
              <>
                <span className={`text-[11px] font-bold leading-none whitespace-nowrap ${bandColor}`}>
                  {parts?.streakText ? <span className="text-[10px] font-semibold mr-0.5">{parts.streakText}</span> : ''}
                  {parts?.arrowBefore}{parts?.label}{parts?.arrowAfter}
                </span>
                <span className="font-mono text-[10px] leading-none whitespace-nowrap">
                  <span className={`font-bold ${bandColor}`}>{bandValue != null ? formatPrice(bandValue, stockName) : '-'}</span>
                  {showPercent && <span className="text-app-subtext ml-1">{percentStr}</span>}
                </span>
              </>
            ) : (
              <span className="text-app-subtext text-[11px]">-</span>
            )}
          </div>
        );
      })}
    </div>
  );
};

// 播报静音面板里的「类型」文案：持仓条目按涨跌方向区分，其余按条目类型
const tickerMuteLabel = (kind: TickerKind, dir: 'up' | 'down'): string => {
  if (kind === 'position') return dir === 'up' ? '上涨' : '下跌';
  if (kind === 'nearFill') return '即将成交';
  if (kind === 'expiring') return '当日过期';
  return '买回提示';
};

// 股票分红明细卡：行情（现价/涨跌幅/最高最低）+ 连续分红 + 逐年「每股派息 / 现金分红总额 / 归母净利润 / 股利支付率」。
// 添加股票确认弹窗与列表「登记日」浮窗共用这一份实现，避免两处口径分叉。
interface StockDividendDetailCardProps {
  name: string;
  price: number;
  changePercent: number;
  high: number;
  low: number;
  dividendByYear?: Record<number, number>;
  dividendTotalByYear?: Record<number, number>;
  parentNetProfitByYear?: Record<number, number>;
  registerDate?: string;
  currentYear: number;
}

const StockDividendDetailCard: React.FC<StockDividendDetailCardProps> = ({
  name, price, changePercent, high, low, dividendByYear, dividendTotalByYear, parentNetProfitByYear, registerDate, currentYear,
}) => {
  const years = Object.keys(dividendByYear || {})
    .map(y => Number(y))
    .filter(y => Number.isFinite(y))
    .sort((a, b) => b - a);
  const rightDiv = dividendByYear?.[currentYear] ?? 0;
  const rate = price > 0 && rightDiv > 0 ? (rightDiv / price) * 100 : null;
  // 连续分红年数：从最近有分红的年份开始，逐年往前判断是否连号
  let streakCount = 0;
  let streakStart = 0;
  if (years.length > 0) {
    streakCount = 1;
    while (streakCount < years.length && years[streakCount] === years[0] - streakCount) {
      streakCount += 1;
    }
    streakStart = years[0] - streakCount + 1;
  }
  return (
    <div className="bg-app-input border border-app-border rounded-lg p-3 space-y-2.5">
      <div className="grid grid-cols-3 gap-2">
        <div>
          <div className="text-[9px] text-app-subtext tracking-wider">现价</div>
          <div className="font-mono text-sm font-bold text-app-rowtext">{price > 0 ? formatPrice(price, name) : '-'}</div>
        </div>
        <div>
          <div className="text-[9px] text-app-subtext tracking-wider">涨跌幅</div>
          <div className="font-mono text-sm font-bold text-app-rowtext">
            {changePercent >= 0 ? '+' : ''}{formatPercent(changePercent)}
          </div>
        </div>
        <div>
          <div className="text-[9px] text-app-subtext tracking-wider">最高 / 最低</div>
          <div className="font-mono text-[11px] leading-5 text-app-rowtext">
            {formatPrice(high, name)} / {formatPrice(low, name)}
          </div>
        </div>
      </div>

      <div className="border-t border-app-border pt-2">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          {years.length > 0 && (
            <span className="text-[10px] text-app-subtext">
              连续分红
              <span className="mx-1 font-mono text-[11px] font-bold text-indigo-400">{streakCount}</span>
              年
              <span className="ml-1 font-mono text-app-rowtext">
                （{streakCount > 1 ? `${streakStart}–${years[0]}` : String(years[0])}）
              </span>
            </span>
          )}
          {registerDate && (
            <span className="text-[9px] text-app-subtext whitespace-nowrap">
              最近股权登记日 <span className="font-mono text-app-rowtext">{registerDate}</span>
            </span>
          )}
        </div>
        {years.length > 0 ? (
          <div className="max-h-[190px] overflow-y-auto custom-scrollbar border border-app-border rounded-md">
            <table className="w-full text-[10px] border-separate border-spacing-0 font-mono">
              <thead className="sticky top-0 z-10">
                <tr className="bg-app-input text-app-subtext">
                  <th className="px-1.5 py-1 text-left font-medium border-b border-app-border border-r border-app-border whitespace-nowrap">年份</th>
                  <th className="px-1.5 py-1 text-right font-medium border-b border-app-border border-r border-app-border whitespace-nowrap">每股派息</th>
                  <th className="px-1.5 py-1 text-right font-medium border-b border-app-border border-r border-app-border whitespace-nowrap">现金分红总额</th>
                  <th className="px-1.5 py-1 text-right font-medium border-b border-app-border border-r border-app-border whitespace-nowrap">归母净利润</th>
                  <th className="px-1.5 py-1 text-right font-medium border-b border-app-border whitespace-nowrap">股利支付率</th>
                </tr>
              </thead>
              <tbody>
                {years.map(y => {
                  const total = dividendTotalByYear?.[y];
                  const profit = parentNetProfitByYear?.[y];
                  const isCurrent = y === currentYear;
                  return (
                    <tr key={y} className={isCurrent ? 'bg-indigo-500/10' : ''}>
                      <td className={`px-1.5 py-0.5 text-left border-b border-app-border border-r border-app-border ${isCurrent ? 'text-indigo-400 font-bold' : 'text-app-subtext'}`}>{y}</td>
                      <td className="px-1.5 py-0.5 text-right border-b border-app-border border-r border-app-border text-app-rowtext">¥{formatPrice(dividendByYear![y], name)}</td>
                      <td className="px-1.5 py-0.5 text-right border-b border-app-border border-r border-app-border text-app-rowtext">{formatYiAmount(total)}</td>
                      <td className="px-1.5 py-0.5 text-right border-b border-app-border border-r border-app-border text-app-rowtext">{formatYiAmount(profit)}</td>
                      <td className="px-1.5 py-0.5 text-right border-b border-app-border text-app-rowtext">{formatPayoutRatio(total, profit)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-[11px] leading-snug text-app-subtext">
            未查到分红数据，可重新拉取，或稍后用「自动获取分红」补全
          </div>
        )}
        <div className="mt-1.5 text-[10px] text-app-subtext">
          {currentYear} 年股息率：
          <span className="font-mono text-indigo-400">{rate !== null ? `${rate.toFixed(2)}%` : '-'}</span>
          {rate !== null && (
            <span className="ml-1">
              （¥{formatPrice(rightDiv, name)} / ¥{formatPrice(price, name)}）
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

export const StockDividendPage: React.FC<StockDividendPageProps> = ({ stocks, onStocksChange, isAdding, onCloseAdding, visibleColumns, dividendRateColumns, colorRanges, tagColors = {}, onTagColorsChange, maxWidth = 942, onMaxWidthChange, autoRefreshInterval = 60, bollRequestInterval = 1000, tickerUpThreshold = TICKER_DEFAULT_THRESHOLD, tickerDownThreshold = TICKER_DEFAULT_THRESHOLD, tickerMaxPerStock = TICKER_DEFAULT_MAX_PER_STOCK, pendingNearPct = PENDING_NEAR_MATCH_PCT, tickerMinProfit = TICKER_DEFAULT_MIN_PROFIT, divRateHoverEnabled = false, popupBackdropEnabled = false, actionButtons, uploadButton, cloudPopover, onOpenSettings, headerActionsCollapsed = false, onHeaderActionsCollapsedChange, memoButton, appVersion, onTogglePage, apiSource = 'tencent' as ApiSource, tagParams = DEFAULT_TAG_PARAMS, customTags = [], onResetStocks, resetSignal, dividendYearLeft = 2024, dividendYearRight = 2025, sortMode = 'default', onSortModeChange, memo, memoUpdatedAt, memoBaseline, memoOpen, onMemoClose, onMemoChange, onMemoUpload, buyOrderPlaceholder = '记录本次挂单的思路策略', sellOrderPlaceholder = '记录本次挂单的思路策略', showRequestStats = true, showAccountPage = false, onCloseAccountPage, ledgerMap, onLedgerMapChange, onExportFullBackup, onImportFullBackup, onBacktestPresetsDirty, stockTotalCapital = 0, onStockTotalCapitalChange }) => {
  // 注入月份滚动条隐藏样式
  useEffect(() => {
    const id = 'profit-month-scroller-style';
    if (document.getElementById(id)) return;
    const el = document.createElement('style');
    el.id = id;
    el.textContent = MONTH_SCROLLER_CSS;
    document.head.appendChild(el);
  }, []);
  // 全量备份导入用的隐藏文件选择（放入盈利统计面板）
  const fullBackupInputRef = useRef<HTMLInputElement>(null);
  const defaultVisibleColumns = ['code', 'name', 'price', 'changePercent', 'dividendLeft', 'dividendRight', 'position', 'dividendRate', 'dividendRates'];
  // 把某股票的全量逐笔写入本地流水账（IndexedDB 由 App 层持久化）
  const pushLedger = useCallback((stockId: string, trades: StockTrade[]) => {
    onLedgerMapChange?.(prev => ({
      ...prev,
      [stockId]: { trades },
    }));
  }, [onLedgerMapChange]);
  const cols = visibleColumns || defaultVisibleColumns;
  // 分红年份列（dividendLeft / dividendRight）：表头合并为一格，年份各自成列
  const dividendYearCols = cols.filter(c => c === 'dividendLeft' || c === 'dividendRight');
  // 获取某年的分红金额（若有则取，否则 0）
  const getDividendForYear = (stock: StockEntry, year: number): number => {
    return stock.dividendByYear?.[year] ?? 0;
  };

  // 获取该股票选中的分红年份（默认使用右年份）
  const getSelectedYear = (stock: StockEntry): number => {
    return stock.selectedDividendYear ?? dividendYearRight;
  };

  // 计算股息率（基于选中年份的分红）
  const getDividendRate = (stock: StockEntry): number => {
    const year = getSelectedYear(stock);
    const dividend = getDividendForYear(stock, year);
    return stock.price > 0 ? (dividend / stock.price) * 100 : 0;
  };
  const rateCols = dividendRateColumns || ['3%', '3.5%', '4%', '4.5%', '5%', '5.5%', '6%', '6.5%', '7%'];
  // 中文字符按2列宽计算，用于等宽字体对齐
  const visualPad = (s: string, len: number) => {
    let w = 0;
    for (const ch of s) w += ch.charCodeAt(0) > 127 ? 2 : 1;
    return s + ' '.repeat(Math.max(0, len - w));
  };
  const ranges = colorRanges || [
    { min: 3, max: 4, color: 'red' },
    { min: 4.5, max: 5.5, color: 'gray' },
    { min: 6, max: 7, color: 'green' }
  ];
  
  const latestUpdateTime = stocks.reduce((max, stock) => Math.max(max, stock.priceUpdatedAt || 0), 0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showRatesId, setShowRatesId] = useState<string | null>(null);
  const [ratesPopupPos, setRatesPopupPos] = useState<{ top: number, left: number }>({ top: 0, left: 0 });
  const ratesPopupRef = useRef<HTMLDivElement>(null);
  // BOLL 弹窗标题栏拖拽：与价格/股息率/支撑压力位弹窗共用同一套拖动实现
  const setRatesPopupTop = useCallback((n: number) => setRatesPopupPos(p => ({ ...p, top: n })), []);
  const setRatesPopupLeft = useCallback((n: number) => setRatesPopupPos(p => ({ ...p, left: n })), []);
  const ratesDrag = usePopoverDrag(ratesPopupRef, setRatesPopupTop, setRatesPopupLeft);
  const [newStock, setNewStock] = useState({
    code: '',
  });
  const [isRefreshing, setIsRefreshing] = useState<Set<string>>(new Set());
  const [refreshFailed, setRefreshFailed] = useState<Set<string>>(new Set());
  const [editTagState, setEditTagState] = useState<{ id: string, top: number, left: number } | null>(null);
  const [deletingStockId, setDeletingStockId] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  // 分红自动获取状态
  const [isFetchingDividends, setIsFetchingDividends] = useState(false);
  const [isFetchingSingleDividend, setIsFetchingSingleDividend] = useState<string | null>(null);
  // 年度分红图表的平移偏移（从最新年份往回数，0 = 显示最近 10 年）
  const [dividendDiff, setDividendDiff] = useState<DividendDiffEntry[] | null>(null);
  const [selectedDividendIds, setSelectedDividendIds] = useState<Set<string>>(new Set());
  // 股票名称/代号显示切换（默认显示股票名称）
  const [showNickname, setShowNickname] = useState(false);
  // 股息率曲线日线区间（本地记忆，供列表股息率列下方的历史比例计算使用）
  const [dailyChartRange, setDailyChartRange] = useState<number>(() => {
    try { return Number(localStorage.getItem('dividendChartRange_daily')) || 120; } catch { return 120; }
  });
  const [dailyChartOffset, setDailyChartOffset] = useState<number>(() => {
    try { return Number(localStorage.getItem('dividendChartOffset_daily')) || 0; } catch { return 0; }
  });
  // 列表股息率次级展示周期：日/周/月。点击 sub-表头循环切换，状态不持久化；range 保持不变，数据不够时自动截断到最大可用条数。
  const [divRatePeriod, setDivRatePeriod] = useState<BollPeriod>('daily');
  const handleDivRatePeriodClick = () => {
    setDivRatePeriod(prev => {
      const next: BollPeriod = prev === 'daily' ? 'weekly' : prev === 'weekly' ? 'monthly' : 'daily';
      setBollPeriod(next);
      return next;
    });
  };
  const handleDailyRangeChange = (v: number) => {
    setDailyChartRange(v);
    try { localStorage.setItem('dividendChartRange_daily', String(v)); } catch { /* ignore */ }
  };
  const handleDailyOffsetChange = (v: number) => {
    setDailyChartOffset(v);
    try { localStorage.setItem('dividendChartOffset_daily', String(v)); } catch { /* ignore */ }
  };
  // 股息率周期单元格长按：恢复默认周期 250（与股息率图表"重置周期为250"一致，offset 一并归零）
  const periodLongPressTimerRef = useRef<number | null>(null);
  const periodLongPressedRef = useRef(false);
  const startPeriodLongPress = () => {
    if (periodLongPressTimerRef.current !== null) return;
    periodLongPressedRef.current = false;
    periodLongPressTimerRef.current = window.setTimeout(() => {
      periodLongPressTimerRef.current = null;
      periodLongPressedRef.current = true;
      handleDailyRangeChange(DIVIDEND_CHART_DEFAULT_RANGE);
      handleDailyOffsetChange(0);
      setDivRatePeriod('daily');
      setBollPeriod('daily');
    }, 600);
  };
  const stopPeriodLongPress = () => {
    if (periodLongPressTimerRef.current !== null) {
      clearTimeout(periodLongPressTimerRef.current);
      periodLongPressTimerRef.current = null;
    }
  };
  const guardPeriodClick = () => {
    if (periodLongPressedRef.current) {
      periodLongPressedRef.current = false;
      return; // 长按已处理，拦截这次 click 触发的周期切换
    }
    handleDivRatePeriodClick();
  };
  // 周期单元格滚轮/触控板调节：与股息率曲线同一套步进机制（useStepWheel）
  const periodCellRef = useRef<HTMLTableCellElement | null>(null);
  const periodRangeRef = useRef(dailyChartRange);
  useEffect(() => { periodRangeRef.current = dailyChartRange; }, [dailyChartRange]);
  useStepWheel({
    ref: periodCellRef,
    valueRef: periodRangeRef,
    step: DIVIDEND_CHART_RANGE_STEP,
    min: 5,
    max: 500,
    onChange: (next) => handleDailyRangeChange(next),
  });
  // 股息率九宫格间隔（本地记忆，0.5 ↔ 0.25 切换）
  const [ratesGridStep, setRatesGridStep] = useState<number>(() => {
    try { return Number(localStorage.getItem('dividendRatesGridStep')) === 0.25 ? 0.25 : 0.5; } catch { return 0.5; }
  });
  const handleRatesGridStepToggle = () => {
    setRatesGridStep(prev => {
      const next = prev === 0.5 ? 0.25 : 0.5;
      try { localStorage.setItem('dividendRatesGridStep', String(next)); } catch { /* ignore */ }
      return next;
    });
  };
  // 九宫格中心格交互：悬停预览 + 点击钉住（点击状态优先于悬停）。无需本地记忆。
  const [ratesCenterToggle, setRatesCenterToggle] = useState<boolean>(false); // 点击钉住
  const [ratesCenterHover, setRatesCenterHover] = useState<boolean>(false);   // 悬停临时预览
  const handleRatesCenterToggle = () => {
    setRatesCenterHover(false); // 钉住后以点击状态为准，清除悬停预览
    setRatesCenterToggle(prev => !prev);
  };
  // 股票列表股息率区间内每日股息率：与 DividendRateCurve 的速率算法共用 dividendRateForDay（单一事实来源）
  const rateForKline = (stock: StockEntry, k: BollKline, fallback: number, klines: BollKline[]): number => {
    // 股息率按年份折算的"最新交易年份"取自全量末尾 K 线（klines 为全量，勿用单日窗口）
    const currentYear = klines.length ? parseInt(String((klines[klines.length - 1]?.date || '').slice(0, 4)), 10) : NaN;
    return dividendRateForDay(stock.dividendByYear, k.date, k.close, currentYear, fallback) ?? 0;
  };
  // 计算当前股息率相对区间内历史最高/次高股息率的比例（%）；无数据返回 null
  const calcDivRateHistoryRatio = (stock: StockEntry, klines: BollKline[] | undefined, currentRate: number): number | null => {
    if (!klines || klines.length === 0 || stock.bollHidden || currentRate <= 0) return null;
    const fallback = getDividendForYear(stock, getSelectedYear(stock));
    const sliceLen = Math.min(dailyChartRange, klines.length - dailyChartOffset);
    if (sliceLen <= 0) return null;
    const seg = klines.slice(-sliceLen - dailyChartOffset, klines.length - dailyChartOffset);
    if (seg.length === 0) return null;
    const rates = seg.map(k => rateForKline(stock, k, fallback, klines)).filter(r => r > 0);
    // 取去重后的最大与次大值
    const uniq = Array.from(new Set(rates)).sort((a, b) => b - a);
    const maxRate = uniq[0];
    const secondMaxRate = uniq[1];
    const denom = (maxRate !== undefined && currentRate >= maxRate) ? secondMaxRate : maxRate;
    if (denom === undefined || denom <= 0) return null;
    return (currentRate / denom) * 100;
  };
  // 周期内最低股息率 / 最高股息率的百分比（%），反映股息率的可能波动区间；无数据返回 null
  const calcDivRateRangeRatio = (stock: StockEntry, klines: BollKline[] | undefined): number | null => {
    if (!klines || klines.length === 0 || stock.bollHidden) return null;
    const fallback = getDividendForYear(stock, getSelectedYear(stock));
    const sliceLen = Math.min(dailyChartRange, klines.length - dailyChartOffset);
    if (sliceLen <= 0) return null;
    const seg = klines.slice(-sliceLen - dailyChartOffset, klines.length - dailyChartOffset);
    if (seg.length === 0) return null;
    const rates = seg.map(k => rateForKline(stock, k, fallback, klines)).filter(r => r > 0);
    if (rates.length === 0) return null;
    const maxRate = Math.max(...rates);
    const minRate = Math.min(...rates);
    if (maxRate <= 0) return null;
    return (minRate / maxRate) * 100;
  };
  // segment 内实际收盘价格的最高/最低值。
  // 与 percent 模式共用同一段 segment（dailyChartRange 窗口），口径一致；
  // 两个值直接取收盘价极值，永远不同（除非 segment 所有收盘价相同），
  // 调周期时两边同步变化，不会再出现两个价格撞一起的问题。
  const calcDivRateSubPrices = (
    stock: StockEntry, klines: BollKline[] | undefined
  ): { maxPrice: number | null; minPrice: number | null } => {
    if (!klines || klines.length === 0 || stock.bollHidden) return { maxPrice: null, minPrice: null };
    const sliceLen = Math.min(dailyChartRange, klines.length - dailyChartOffset);
    if (sliceLen <= 0) return { maxPrice: null, minPrice: null };
    const seg = klines.slice(-sliceLen - dailyChartOffset, klines.length - dailyChartOffset);
    if (seg.length === 0) return { maxPrice: null, minPrice: null };
    const closes = seg.map(k => k.close).filter(c => c > 0);
    if (closes.length === 0) return { maxPrice: null, minPrice: null };
    return {
      maxPrice: Math.max(...closes),
      minPrice: Math.min(...closes),
    };
  };
  // 备忘录上传状态与错误提示
  const [memoUploading, setMemoUploading] = useState(false);
  const [memoToast, setMemoToast] = useState<string | null>(null);
  const memoToastTimer = useRef<number | null>(null);

  // 备忘录高度：底部拖拽调整，仅保存在本机
  const memoBoxRef = useRef<HTMLTextAreaElement>(null);
  const memoResizeStartRef = useRef<{ y: number; height: number; maxDelta: number } | null>(null);
  const [memoHeight, setMemoHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('stockDividendMemoHeight'));
      return Number.isFinite(saved) && saved >= 80 ? saved : 96;
    } catch {
      return 96;
    }
  });
  const [resizingMemoHeight, setResizingMemoHeight] = useState<number | null>(null);
  const effectiveMemoHeight = resizingMemoHeight ?? memoHeight;

  // 弹窗垂直居中：拖拽下边缘时下半部分向外扩张，因此高度按指针位移的 2 倍变化，
  // 才能让下边缘始终贴着指针（上限由距视口底部的剩余空间决定）
  const MEMO_MIN_HEIGHT = 80;

  const handleMemoResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = memoBoxRef.current;
    if (!el) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    memoResizeStartRef.current = {
      y: e.clientY,
      height: rect.height,
      maxDelta: Math.max(0, Math.min(window.innerHeight - 24 - rect.bottom, rect.top - 40)),
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleMemoResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = memoResizeStartRef.current;
    if (!start) return;
    const delta = Math.min(e.clientY - start.y, start.maxDelta);
    setResizingMemoHeight(Math.max(MEMO_MIN_HEIGHT, Math.round(start.height + delta * 2)));
  };

  const handleMemoResizeEnd = () => {
    const height = resizingMemoHeight;
    memoResizeStartRef.current = null;
    setResizingMemoHeight(null);
    if (height != null) {
      setMemoHeight(height);
      try { localStorage.setItem('stockDividendMemoHeight', String(height)); } catch { /* ignore */ }
    }
  };

  // 添加股票的进度提示与错误状态
  const [addStep, setAddStep] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  // 添加股票第二步：拉取结束后的确认信息（为 null 时展示代码/名称输入阶段）
  const [pendingAdd, setPendingAdd] = useState<PendingAddStock | null>(null);

  // 备忘录是否有未同步的改动（与最近一次上传/下载的文字不同）
  const memoDirty = (memo || '') !== (memoBaseline || '');

  const handleMemoUploadClick = async () => {
    if (memoUploading || !onMemoUpload) return;
    setMemoUploading(true);
    try {
      const ok = await onMemoUpload();
      if (!ok) {
        setMemoToast('备忘录上传失败，请检查网络或 Token 设置');
        if (memoToastTimer.current) window.clearTimeout(memoToastTimer.current);
        memoToastTimer.current = window.setTimeout(() => setMemoToast(null), 3000);
      }
    } finally {
      setMemoUploading(false);
    }
  };

  useEffect(() => {
    if (resetSignal !== undefined && resetSignal > 0) {
      setShowResetConfirm(true);
    }
  }, [resetSignal]);
  const handleSortModeChange = (mode: 'default' | 'dividendRate' | 'tag' | 'daily' | 'weekly' | 'monthly' | 'changePercent' | 'costPct' | 'tradePct') => {
    if (onSortModeChange) onSortModeChange(mode);
  };
  // 布林线列排序方向：false=下→中→上，true=上→中→下
  const [bollSortReverse, setBollSortReverse] = useState(false);
  const handleBollSortClick = (period: 'daily' | 'weekly' | 'monthly') => {
    if (sortMode !== period) {
      // 切换到此列，初始正向（下→中→上）
      if (onSortModeChange) onSortModeChange(period);
      setBollSortReverse(false);
    } else {
      // 再次点击：正向与反向两档切换
      setBollSortReverse(prev => !prev);
    }
  };
  // 涨跌幅列排序方向：false=从大到小，true=从小到大，两档切换
  const [changePctSortReverse, setChangePctSortReverse] = useState(false);
  const handleChangePctSortClick = () => {
    if (sortMode !== 'changePercent') {
      if (onSortModeChange) onSortModeChange('changePercent');
      setChangePctSortReverse(false);
    } else {
      setChangePctSortReverse(prev => !prev);
    }
  };
  // 股息率列排序两档切换：'rate'=按股息率从高到低；'ratio'=按下方高百分比(区间当前位置股息率比例)从高到低
  const [divRateSortMode, setDivRateSortMode] = useState<'rate' | 'ratio'>('rate');
  const handleDivRateSortClick = () => {
    if (sortMode !== 'dividendRate') {
      if (onSortModeChange) onSortModeChange('dividendRate');
      setDivRateSortMode('rate');
    } else {
      setDivRateSortMode(prev => (prev === 'rate' ? 'ratio' : 'rate'));
    }
  };
  // 成本列展示口径：'cost'=持仓成本（移动加权），'breakeven'=回本价（扣除已实现盈亏后的盈亏平衡价）；点击表头切换
  const [costDisplayMode, setCostDisplayMode] = useState<'cost' | 'breakeven'>(() => {
    try { return localStorage.getItem('stock_cost_display_mode') === 'breakeven' ? 'breakeven' : 'cost'; } catch { return 'cost'; }
  });
  const toggleCostDisplayMode = () => {
    setCostDisplayMode(prev => {
      const next = prev === 'breakeven' ? 'cost' : 'breakeven';
      try { localStorage.setItem('stock_cost_display_mode', next); } catch { /* 忽略 */ }
      return next;
    });
  };
  // 「持仓」与「BOLL」两个大列的顺序：点击持仓表头右侧的交换图标切换，本地记忆
  const [swapPositionBoll, setSwapPositionBoll] = useState<boolean>(() => {
    try { return localStorage.getItem('stock_position_boll_swapped') === '1'; } catch { return false; }
  });
  const togglePositionBollOrder = () => {
    setSwapPositionBoll(prev => {
      const next = !prev;
      try { localStorage.setItem('stock_position_boll_swapped', next ? '1' : '0'); } catch { /* 忽略 */ }
      return next;
    });
  };
  const bollPositionOrder: ('position' | 'boll')[] = swapPositionBoll ? ['boll', 'position'] : ['position', 'boll'];
  // 交易列排序：三档循环 —— 1=挂卖/挂买在前（按离成交的远近），2=买单在前（红色幅度大在前），3=卖单在前（绿色盈利幅度大在前）
  const [tradePctSortState, setTradePctSortState] = useState<1 | 2 | 3>(1);
  const handleTradePctSortClick = () => {
    if (sortMode !== 'tradePct') {
      if (onSortModeChange) onSortModeChange('tradePct');
      setTradePctSortState(1);
    } else {
      setTradePctSortState(prev => (prev === 3 ? 1 : (prev + 1) as 1 | 2 | 3));
    }
  };
  // 仓位列排序方向：false=持仓总金额从大到小，true=从小到大，两档切换
  const [positionAmountSortReverse, setPositionAmountSortReverse] = useState(false);
  const handlePositionAmountSortClick = () => {
    if (sortMode !== 'positionAmount') {
      if (onSortModeChange) onSortModeChange('positionAmount');
      setPositionAmountSortReverse(false);
    } else {
      setPositionAmountSortReverse(prev => !prev);
    }
  };

  // 支撑/压力位内容单一事实来源：拉取日/周/月数据并生成带彩虹着色的行 + 文本 + 尺寸
  // 所有入口（列表页涨跌幅列悬停、MA & BOLL 图标、后续交易弹窗挂单价格入口）都调用此函数
  const buildSupportResistanceRows = async (
    stock: StockEntry,
    adjust: BollAdjust,
    batchLabel: string,
  ): Promise<{ rows: SrRow[]; text: string; w: number; h: number; date: string }> => {
    const popupLogCtx = requestLogService.beginBatch(batchLabel);
    const [dailyR] = await Promise.all([
      priceBureau.fetchAndAbsorb(stock.code, 'daily', apiSource, adjust, popupLogCtx),
      priceBureau.fetchAndAbsorb(stock.code, 'weekly', apiSource, adjust, popupLogCtx),
      priceBureau.fetchAndAbsorb(stock.code, 'monthly', apiSource, adjust, popupLogCtx),
    ]);
    // 三轨/均线一律只读数据中心 store 里的形态（写入侧已保证日线并入今日实时价），
    // 弹窗不再自行用 klines 重算一遍——两处各算一次必然出现末位差异（如 22.50 vs 22.51）。
    const dailyData = priceBureau.getTodayBoll(stock.code, 'daily') ?? dailyR.data;
    const periodLabels: { period: string; data: BollData | null }[] = [
      { period: '日', data: dailyData },
      { period: '周', data: priceBureau.getTodayBoll(stock.code, 'weekly') },
      { period: '月', data: priceBureau.getTodayBoll(stock.code, 'monthly') },
    ];
    const trackKeys: { key: keyof BollData; label: string }[] = [
      { key: 'upper', label: '上' },
      { key: 'mid', label: '中' },
      { key: 'lower', label: '下' },
    ];
    const maKeys: { key: 'ma5' | 'ma10' | 'ma20' | 'ma30' | 'ma60' | 'ma120' | 'ma200' | 'ma250' | 'ma500'; label: string }[] = [
      { key: 'ma5', label: '5' },
      { key: 'ma10', label: '10' },
      { key: 'ma20', label: '20' },
      { key: 'ma30', label: '30' },
      { key: 'ma60', label: '60' },
      { key: 'ma120', label: '120' },
      { key: 'ma200', label: '200' },
      { key: 'ma250', label: '250' },
      { key: 'ma500', label: '500' },
    ];
    const all: { price: number; name: string }[] = [];
    // 多周期绝对最高最低价，不额外发请求：日线(500条≈2年)覆盖短窗口，周线(500条≈9.6年)覆盖中长期，月线(500条≈41年)覆盖长期
    // 统一按周期长度从长到短收集，同价位只保留周期最长的（参考价值更高）
    {
      // 区间高低同样基于权威形态的 K 线（日线含今日实时价），与列表/三轨口径保持一致
      const srcs: Record<string, BollKline[] | undefined> = {
        daily: periodLabels[0].data?.klines,
        weekly: periodLabels[1].data?.klines,
        monthly: periodLabels[2].data?.klines,
      };
      const windows: { label: string; bars: number; source: 'daily' | 'weekly' | 'monthly' }[] = [
        { label: '一月', bars: 20, source: 'daily' },
        { label: '二月', bars: 40, source: 'daily' },
        { label: '三月', bars: 60, source: 'daily' },
        { label: '半年', bars: 120, source: 'daily' },
        { label: '一年', bars: 250, source: 'daily' },
        { label: '二年', bars: 104, source: 'weekly' },
        { label: '三年', bars: 156, source: 'weekly' },
        { label: '五年', bars: 260, source: 'weekly' },
        { label: '十年', bars: 120, source: 'monthly' },
      ];
      const seenHigh = new Set<number>();
      const seenLow = new Set<number>();
      for (const w of [...windows].reverse()) {
        const klines = srcs[w.source];
        if (!klines || klines.length === 0) continue;
        // 过滤掉 low/high <= 0 的脏数据（腾讯接口偶发返回负值）
        const seg = klines.slice(-w.bars).filter(k => k.low > 0 && k.high > 0);
        if (seg.length === 0) continue;
        const segHigh = Math.max(...seg.map(k => k.high));
        const segLow = Math.min(...seg.map(k => k.low));
        if (!seenHigh.has(segHigh)) { seenHigh.add(segHigh); all.push({ price: segHigh, name: `${w.label}顶` }); }
        if (!seenLow.has(segLow)) { seenLow.add(segLow); all.push({ price: segLow, name: `${w.label}底` }); }
      }
    }
    for (const { period, data } of periodLabels) {
      if (!data) continue;
      for (const t of trackKeys) {
        const v = data[t.key] as number | null | undefined;
        if (v != null) all.push({ price: v, name: `${period}${t.label}` });
      }
      if (data.ma) {
        for (const m of maKeys) {
          // ma200 是后加字段：旧缓存没有时用该周期的 K 线现算一次，避免刚升级后这一档缺失
          const v = data.ma[m.key] ?? (m.key === 'ma200' ? maFromKlines(data.klines, 200) : null);
          if (v != null) all.push({ price: v, name: `${period}${m.label}` });
        }
      }
    }
    const sorted = all.sort((a, b) => b.price - a.price);
    // 缓存该股票的全部点位（未截断），供交易弹窗备注实时推导最近点位
    setSrLevelsMap(prev => (prev[stock.id] ? prev : { ...prev, [stock.id]: all }));
    const resistances = sorted.filter(l => l.price > (stock.price || 0)).sort((a, b) => a.price - b.price).slice(0, 15).reverse();
    const supports = sorted.filter(l => l.price < (stock.price || 0)).sort((a, b) => b.price - a.price).slice(0, 15);
    const fmt = (v: number | null | undefined) => (v != null ? formatPrice(v, stock.name) : '-');
    // 彩虹色（红橙黄绿青蓝紫）用于「日5」~「日250」标题；日500 不着色（保持默认灰）
    const maRainbow: Record<string, string> = {
      '5': '#ef4444', '10': '#f97316', '20': '#facc15',
      '30': '#22c55e', '60': '#06b6d4', '120': '#3b82f6', '200': '#6366f1', '250': '#8b5cf6',
    };
    // 透明度按周期统一：凡是周均线 → 0.8，凡是月均线 → 0.6；日200/日250/日500 → 0.6；BOLL 三轨不加透明度
    const opacityForName = (name: string) => {
      if (/^(日|周|月)(上|中|下)$/.test(name)) return undefined;
      if (name.startsWith('周')) return 0.8;
      if (name.startsWith('月')) return 0.6;
      if (/^日(200|250|500)$/.test(name)) return 0.6;
      return undefined;
    };
    const colorForName = (name: string) => {
      const m = /^日(\d+)$/.exec(name);
      if (m) return maRainbow[m[1]];
      // BOLL 三轨：色相固定表达轨道（上红/中蓝/下绿），三轨不随周期淡出
      const b = /^(日|周|月)(上|中|下)$/.exec(name);
      if (b) {
        const bandRgb: Record<string, string> = { '上': '239, 68, 68', '中': '59, 130, 246', '下': '34, 197, 94' };
        return `rgb(${bandRgb[b[2]]})`;
      }
      return undefined;
    };
    const rows: SrRow[] = [];
    for (const r of resistances) {
      const diff = r.price - (stock.price || 0);
      const pct = (diff / (stock.price || 1)) * 100;
      const diffStr = (diff >= 0 ? '+' : '') + formatPrice(diff, stock.name);
      rows.push({ kind: 'cell', name: r.name, color: colorForName(r.name), opacity: opacityForName(r.name), price: r.price, rest: `\t${formatPrice(r.price, stock.name)}\t${diffStr}\t${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` });
    }
    rows.push({ kind: 'cell', name: '现价', color: undefined, price: stock.price, rest: `\t${fmt(stock.price)}\t------\t------` });
    for (const s of supports) {
      const diff = s.price - (stock.price || 0);
      const pct = (diff / (stock.price || 1)) * 100;
      const diffStr = (diff >= 0 ? '+' : '') + formatPrice(diff, stock.name);
      rows.push({ kind: 'cell', name: s.name, color: colorForName(s.name), opacity: opacityForName(s.name), price: s.price, rest: `\t${formatPrice(s.price, stock.name)}\t${diffStr}\t${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` });
    }
    rows.push({ kind: 'plain', text: '───────────────────────────────' });
    const text = rows.map(r => (r.kind === 'plain' ? r.text : r.name + r.rest)).join('\n');
    const measureEl = document.createElement('div');
    measureEl.style.cssText = 'position:fixed;visibility:hidden;white-space:pre;font-family:monospace;font-size:12px;padding:6px 10px;border:1px solid;line-height:1.75';
    measureEl.textContent = text;
    document.body.appendChild(measureEl);
    const w = measureEl.offsetWidth;
    const h = measureEl.offsetHeight;
    document.body.removeChild(measureEl);
    return { rows, text, w, h, date: dailyData?.date ?? '' };
  };

  // MA & BOLL (20, 2) 图标：展示支撑/压力位（复用共享内容，定位跟随主弹窗）
  const handleSrIconTrigger = (e: React.MouseEvent, stock: StockEntry, pin: boolean) => {
    if (!pin && srTooltipPinned) return;
    srHoveredRef.current = true;
    srBtnRef.current = e.currentTarget as HTMLButtonElement;
    if (pin) setSrTooltipPinned(true);
    buildSupportResistanceRows(stock, bollAdjust, '支撑/压力位预览：1 只股票 · 3 条请求').then(({ rows, text, w, h, date }) => {
      if (!srHoveredRef.current || !srBtnRef.current) return;
      if (!pin && srTooltipPinned) return;
      srTooltipMeasuredSize.current = { w, h };
      const gap = 24;
      const popupLeft = ratesPopupPos.left;
      let calcLeft = popupLeft - w - gap;
      // 超出左边界时回退到弹窗右侧
      if (calcLeft < 10) {
        calcLeft = popupLeft + 340 + gap;
        if (calcLeft + w > window.innerWidth - 10) {
          calcLeft = (window.innerWidth - w) / 2;
        }
      }
      // 垂直优先居中，再 clamp 到上下 10px 安全区
      let calcTop = (window.innerHeight - h) / 2;
      if (calcTop < 10) calcTop = 10;
      if (calcTop + h > window.innerHeight - 10) calcTop = window.innerHeight - h - 10;
      setSrTooltipOffset(calcLeft);
      setSrTooltipAbove(calcTop);
      setSrPreviewText(text);
      setSrPreviewRows(rows);
      setSrPreviewDate(date);
    });
  };

  // 列表页股票名称支撑/压力位弹窗（hover 或 click）
  const handleListSrClick = (e: React.MouseEvent, stock: StockEntry, pin = false, pricePickTo: 'trade' | 'openTrade' | null = null) => {
    e.stopPropagation();
    // 取消可能待执行的延时关闭，避免刚落定的弹窗被上一轮的定时器收掉
    if (listSrHideTimerRef.current !== undefined) {
      clearTimeout(listSrHideTimerRef.current);
      listSrHideTimerRef.current = undefined;
    }
    // 点击固定且当前正是同一股票的固定弹窗 → 再次点击收起
    if (pin && listSrTooltipPinned && listSrStock?.id === stock.id) {
      listSrHoveredRef.current = false;
      listSrActiveIdRef.current = undefined;
      setListSrTooltipPinned(false);
      setListSrPreviewText(null);
      setListSrPreviewRows(null);
      setListSrStock(null);
      setListSrPricePickTo(null);
      return;
    }
    const btn = e.currentTarget as HTMLElement;
    const rect = btn.getBoundingClientRect();
    listSrHoveredRef.current = true;
    listSrBtnRef.current = btn as unknown as HTMLButtonElement;
    listSrActiveIdRef.current = stock.id;
    setListSrTooltipPinned(pin);
    setListSrStock(stock);
    setListSrPricePickTo(pricePickTo);
    buildSupportResistanceRows(stock, 'qfq', '支撑/压力位预览：1 只股票 · 3 条请求').then(({ rows, text, w, h, date }) => {
      if (!listSrActiveIdRef.current || listSrActiveIdRef.current !== stock.id) return;
      listSrTooltipMeasuredSize.current = { w, h };
      const gap = 8;
      let calcLeft = rect.left + rect.width + gap;
      // 垂直对齐所在行中心（与股息率/价格/持仓列弹窗同一套定位口径），先按测量高度粗定位；
      // 渲染后再由 useLayoutEffect 按真实尺寸精确钳制（测量值不含标题栏，直接用于钳制会导致下沿超出窗口）
      let calcTop = rect.top + rect.height / 2 - h / 2;
      if (calcLeft + w > window.innerWidth - 10) {
        calcLeft = rect.left - w - gap;
      }
      if (calcLeft < 10) {
        calcLeft = (window.innerWidth - w) / 2;
      }
      if (calcTop + h > window.innerHeight - 10) calcTop = window.innerHeight - h - 10;
      if (calcTop < 10) calcTop = 10;
      setListSrTooltipOffset(calcLeft);
      setListSrTooltipAbove(calcTop);
      setListSrPreviewText(text);
      setListSrPreviewRows(rows);
      setListSrPreviewDate(date);
    });
  };

  // 备注联动：按选中价格写入自动备注（规则见模块级 buildGridNoteText，与备注输入框 onFocus 共用同一实现）
  const applyGridNoteForPickedPrice = (stock: StockEntry, price: number, pickedName: string) => {
    const note = buildGridNoteText(getDividendForYear(stock, getSelectedYear(stock)) || 0, price, pickedName);
    if (!note) return;
    // 竖线之后是用户手写内容：保留；没有竖线则整段覆盖
    setAddTradeNote(prev => (isAutoGridNote(prev) || prev.includes('｜') ? mergeAutoGridNote(prev, note) : prev));
  };

  // 支撑/压力位价格行点击：
  // - 'trade'：交易弹窗「挂单价格」图标呼出时，把点到的价格回填挂单价格输入框，
  //   同时根据选中价格自动填充备注「网格{股息率} {支撑压力位名称}」，口径与备注 onFocus 自动填充一致。
  //   备注为空或以"网格"开头时才自动覆盖，避免丢失用户手写的额外备注（如"网格5.72 日上 大涨 急卖"）。
  // - 'openTrade'：列表页「涨跌幅」列呼出时，关闭支撑/压力位弹窗并打开交易弹窗，把该行价格填入买入价格，
  //   备注联动与 'trade' 完全同一套（按选中价格算股息率）。
  const handleSrPricePick = (price: number, pickedName: string) => {
    if (!(price > 0) || !listSrPricePickTo) return;
    const stock = listSrStock;
    const btn = listSrBtnRef.current;
    // 清空弹窗状态
    listSrHoveredRef.current = false;
    listSrActiveIdRef.current = undefined;
    setListSrTooltipPinned(false);
    setListSrPreviewText(null);
    setListSrPreviewRows(null);
    setListSrStock(null);
    setListSrPricePickTo(null);
    if (listSrPricePickTo === 'trade') {
      setAddTradePrice(formatPrice(price, stock?.name));
      if (stock) applyGridNoteForPickedPrice(stock, price, pickedName);
      return;
    }
    // 'openTrade'：打开交易弹窗（以被点击的「涨跌幅」单元格为定位锚点），方向固定买入，价格用选中的那行
    if (!stock || !btn) return;
    setTradeSimpleStock(null); // 交易弹窗优先级更高，打开时关闭简易浮窗
    setEditingTradeId(null);
    setAddTradeSide('buy');
    openTradeInfo(btn, stock);
    // openTradeInfo 默认填现价，这里覆盖为选中的支撑/压力位价格
    setAddTradePrice(formatPrice(price, stock.name));
    applyGridNoteForPickedPrice(stock, price, pickedName);
    setTradeInfoPinned(true);
  };

  // 悬停名称显示支撑/压力位（临时，不固定）
  const handleListSrHoverEnter = (e: React.MouseEvent, stock: StockEntry, pricePickTo: 'trade' | 'openTrade' | null = null) => {
    // 已有任一弹窗被点击固定：悬停其他项目不触发新弹窗，保持固定弹窗
    if (listSrTooltipPinned || priceInfoPinned || positionInfoPinned || divRateInfoPinned || mktInfoPinned) return;
    cancelListSrHoverLeave();
    handleListSrClick(e, stock, false, pricePickTo);
  };

  // 移开触发点（名称/图标）后延时关闭：留出一小段时间让鼠标从触发点移进浮窗。
  // 期间移到浮窗上（或移回触发点）会取消关闭；真正离开浮窗后同样延时关闭，方便来回切换。
  // 移动端"点按闪现"由触摸保护(listSrTouchGuardRef)处理；需要操作浮窗内容请点击固定。
  const handleListSrHoverLeave = () => {
    if (listSrTooltipPinned) return;
    if (listSrTouchGuardRef.current) return;
    if (listSrHideTimerRef.current !== undefined) clearTimeout(listSrHideTimerRef.current);
    listSrHideTimerRef.current = window.setTimeout(() => {
      listSrHideTimerRef.current = undefined;
      listSrHoveredRef.current = false; // 宽限期结束才标记移出，避免异步构建结果晚到又把浮窗打出来
      listSrActiveIdRef.current = undefined;
      setListSrPreviewText(null);
      setListSrPreviewRows(null);
    }, LIST_SR_HIDE_DELAY_MS);
  };

  // 移入浮窗/触发点：取消待执行的关闭
  const cancelListSrHoverLeave = () => {
    if (listSrHideTimerRef.current !== undefined) {
      clearTimeout(listSrHideTimerRef.current);
      listSrHideTimerRef.current = undefined;
    }
    listSrHoveredRef.current = true;
  };

  // 触摸开始：短时间内跳过合成 mouseleave，放大最后的 click 固定
  const handleListSrTouchStart = () => {
    listSrTouchGuardRef.current = true;
    if (listSrTouchTimerRef.current !== undefined) clearTimeout(listSrTouchTimerRef.current);
    listSrTouchTimerRef.current = window.setTimeout(() => {
      listSrTouchGuardRef.current = false;
      listSrTouchTimerRef.current = undefined;
    }, 400);
  };

  const [bollData, setBollData] = useState<BollData | null>(null);
  const [bollError, setBollError] = useState<string | null>(null);
  const [bollUnsupported, setBollUnsupported] = useState<boolean>(false);
  const [bollPeriod, setBollPeriod] = useState<BollPeriod>('daily');
  // 复权方式已移除切换入口，固定使用前复权
  const bollAdjust: BollAdjust = 'qfq';

  const [srPreviewText, setSrPreviewText] = useState<string | null>(null);
  const [srPreviewRows, setSrPreviewRows] = useState<SrRow[] | null>(null);
  // 支撑/压力位原始点位缓存（按股票）：供备注「最近点位 + 偏上/偏下」实时推导使用
  const [srLevelsMap, setSrLevelsMap] = useState<Record<string, { price: number; name: string }[]>>({});
  const srLevelsLoadingRef = useRef<Set<string>>(new Set());
  const [srPreviewDate, setSrPreviewDate] = useState('');
  const [srTooltipOffset, setSrTooltipOffset] = useState(0);
  const [srTooltipAbove, setSrTooltipAbove] = useState<number>(0);
  const srBtnRef = useRef<HTMLButtonElement | null>(null);
  const srHoveredRef = useRef(false);
  const [srCopied, setSrCopied] = useState(false);
  const [srTooltipPinned, setSrTooltipPinned] = useState(false);
  const srTooltipRef = useRef<HTMLDivElement | null>(null);
  const maBollLabelRef = useRef<HTMLSpanElement | null>(null);
  const srTooltipMeasuredSize = useRef({ w: 0, h: 0 });
  const [copyPreviewText, setCopyPreviewText] = useState<string | null>(null);
  const popupContentRef = useRef<HTMLDivElement>(null);
  const popupScrollPosRef = useRef(0);
  const [dividendRateChartRange, setDividendRateChartRange] = useState(120);
  const [dividendRateChartOffset, setDividendRateChartOffset] = useState(0);
  
  const sliderRAFRef = useRef<number | null>(null);
  const copyHoveredRef = useRef(false);
  const [copyPreviewPos, setCopyPreviewPos] = useState({ left: 0, top: 0 });

  // 列表页支撑/压力位弹窗状态
  const [listSrPreviewText, setListSrPreviewText] = useState<string | null>(null);
  const [listSrPreviewRows, setListSrPreviewRows] = useState<SrRow[] | null>(null);
  const [listSrPreviewDate, setListSrPreviewDate] = useState('');
  const [listSrTooltipOffset, setListSrTooltipOffset] = useState(0);
  const [listSrTooltipAbove, setListSrTooltipAbove] = useState(0);
  const listSrBtnRef = useRef<HTMLButtonElement | null>(null);
  const listSrHoveredRef = useRef(false);
  const listSrActiveIdRef = useRef<string | undefined>(undefined);
  const [listSrCopied, setListSrCopied] = useState(false);
  const [listSrTooltipPinned, setListSrTooltipPinned] = useState(false);
  const listSrTooltipRef = useRef<HTMLDivElement | null>(null);
  const listSrTooltipMeasuredSize = useRef({ w: 0, h: 0 });
  const listSrTouchGuardRef = useRef(false); // 触摸点按中保护：避免合成mouseleave在点击固定前关闭浮窗
  const listSrTouchTimerRef = useRef<number | undefined>(undefined);
  const listSrHideTimerRef = useRef<number | undefined>(undefined); // 支撑/压力位浮窗延时关闭
  const [listSrTooltipHidden, setListSrTooltipHidden] = useState(false);
  const listCopyHoveredRef = useRef(false);
  const [listCopyPreviewText, setListCopyPreviewText] = useState<string | null>(null);
  const [listCopyPreviewPos, setListCopyPreviewPos] = useState({ left: 0, top: 0 });
  // 当前点击的股票（用于列表页弹窗内的复制操作）
  const [listSrStock, setListSrStock] = useState<StockEntry | null>(null);
  // 支撑/压力位弹窗价格行点击的消费方：
  // 'trade' = 由交易弹窗「挂单价格」图标呼出，点击价格回填挂单价格输入框
  // 'openTrade' = 由列表页「涨跌幅」列呼出，点击价格打开交易弹窗并填入买入价格
  const [listSrPricePickTo, setListSrPricePickTo] = useState<'trade' | 'openTrade' | null>(null);
  // 支撑/压力位弹窗标题栏拖拽：与价格弹窗共用同一套实现
  const srDrag = usePopoverDrag(srTooltipRef, setSrTooltipAbove, setSrTooltipOffset);
  const listSrDrag = usePopoverDrag(listSrTooltipRef, setListSrTooltipAbove, setListSrTooltipOffset);

  // 列表页支撑/压力位弹窗：渲染后按真实尺寸再做一次视口钳制（与行情浮窗 openMktInfo 同一套处理口径）。
  // 真实尺寸含标题栏，比预先测量的内容高度大，用它钳制才能保证下沿不超出窗口；
  // 真实高度超过可用视口时，容器 maxHeight（calc(100vh - 20px)）+ 内容区 overflow-y-auto 负责高度上限与内部滚动。
  useLayoutEffect(() => {
    if (!listSrStock || !listSrTooltipRef.current) return;
    const el = listSrTooltipRef.current;
    const pad = 10;
    const r = el.getBoundingClientRect();
    let top = r.top;
    let left = r.left;
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - r.height - pad);
    if (top < pad) top = pad;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - r.width - pad);
    if (left < pad) left = pad;
    if (top !== r.top || left !== r.left) {
      setListSrTooltipAbove(top);
      setListSrTooltipOffset(left);
    }
  }, [listSrStock, listSrPreviewText, listSrTooltipAbove, listSrTooltipOffset]);

  // 价格技术指标浮窗（复用现有K线数据，不额外请求）
  const [priceInfoData, setPriceInfoData] = useState<IndicatorResult | null>(null);
  const [priceInfoStock, setPriceInfoStock] = useState<StockEntry | null>(null);
  const [priceInfoPos, setPriceInfoPos] = useState({ left: 0, top: 0 });
  const [priceInfoLoading, setPriceInfoLoading] = useState(false);
  const [priceInfoPinned, setPriceInfoPinned] = useState(false);
  const priceInfoBtnRef = useRef<HTMLTableCellElement | null>(null);
  const priceInfoRef = useRef<HTMLDivElement | null>(null);
  const priceInfoHoveredRef = useRef(false);
  const priceInfoActiveIdRef = useRef<string | undefined>(undefined);
  const priceInfoTouchGuardRef = useRef(false); // 触摸点按中保护：避免合成mouseleave在点击固定前关闭浮窗
  const priceInfoTouchTimerRef = useRef<number | undefined>(undefined);
  // 判断鼠标是否停留在价格浮窗内部（用 relatedTarget 配平，避免计数器泄漏）
  const isInsidePriceInfo = (node: Node | null) => !!node && !!priceInfoRef.current?.contains(node);

  // 股息率曲线浮窗（复用 DividendRateCurve 共享组件，hover 临时显示 / 点击固定，逻辑与价格浮窗一致）
  const [divRateInfoStock, setDivRateInfoStock] = useState<StockEntry | null>(null);
  const [divRateInfoKlines, setDivRateInfoKlines] = useState<BollKline[] | null>(null);
  // top 是弹窗的「垂直中心线」（配合 style 里的 translateY(-50%)），maxHeight 只由屏幕几何决定，
  // 两者都与弹窗内容高度无关，因此内容从骨架切到图表、高度变化时位置不会发生任何跳动
  const [divRateInfoPos, setDivRateInfoPos] = useState({ left: 0, top: 0, maxHeight: 600 });
  const [divRateInfoLoading, setDivRateInfoLoading] = useState(false);
  const [divRateInfoPinned, setDivRateInfoPinned] = useState(false);
  const divRateInfoBtnRef = useRef<HTMLTableCellElement | null>(null);
  const divRateInfoRef = useRef<HTMLDivElement | null>(null);
  // 打开时单元格的垂直中心线，用于「实测高度后重新贴合单元格」的前置/后置校正
  const divRateInfoCenterRef = useRef(0);
  // 标题长按切换页面（隐藏入口替代底部小字开关）：统一走 useLongPress
  const titleLongPress = useLongPress(() => onTogglePage?.(), { enabled: () => !!onTogglePage });
  const divRateInfoActiveIdRef = useRef<string | undefined>(undefined);
  // 悬浮开启时：初次移入单元格的 100ms 宽限（避免鼠标路过误触发）
  const divRateHoverOpenTimerRef = useRef<number | undefined>(undefined);
  // 关闭股息率曲线浮窗：点击切换 / 点击外部 / 右上角关闭按钮 共用同一套重置
  const closeDivRateInfo = useCallback(() => {
    divRateInfoActiveIdRef.current = undefined;
    setDivRateInfoPinned(false);
    setDivRateInfoStock(null);
    setDivRateInfoKlines(null);
    setDivRateInfoLoading(false);
  }, []);

  // 股息率浮窗定位：点击时同步算好，首帧即为终态。
  // 垂直方向 top 取单元格中心线 + translateY(-50%)，与弹窗内容高度完全解耦。
  // 可用高度不再「上下对称收缩」（那样底部单元格只能得到一个很矮、内部滚动的弹窗），
  // 而是允许用满屏幕高度，再让 top 向可容纳的方向偏移：靠近底部时整体上移（前置），
  // 靠近顶部时整体下移，保证弹窗完整可见。
  const computeDivRatePos = (btn: HTMLElement) => {
    const popupW = 360;
    const gap = 8;
    const margin = 10;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const rect = btn.getBoundingClientRect();
    const center = rect.top + rect.height / 2;
    const maxHeight = Math.min(640, Math.max(200, vh - margin * 2));
    let top = center;
    if (top - maxHeight / 2 < margin) top = margin + maxHeight / 2;
    else if (top + maxHeight / 2 > vh - margin) top = vh - margin - maxHeight / 2;
    let left = rect.right + gap;
    if (left + popupW > vw - margin) left = rect.left - popupW - gap;
    if (left < margin) left = Math.max(margin, (vw - popupW) / 2);
    return { left, top, maxHeight };
  };

  // 浮窗实际渲染后再按「实测高度」贴合单元格：内容比 maxHeight 矮时不必按 maxHeight 偏移，
  // 底部单元格的弹窗才会刚好贴住窗口下边缘，而不是被整体推得过高或探出屏幕。
  useLayoutEffect(() => {
    if (!divRateInfoStock) return;
    const el = divRateInfoRef.current;
    if (!el) return;
    const margin = 10;
    const vh = window.innerHeight;
    const h = Math.min(el.offsetHeight, vh - margin * 2);
    const center = divRateInfoCenterRef.current;
    let top = center;
    if (top - h / 2 < margin) top = margin + h / 2;
    if (top + h / 2 > vh - margin) top = vh - margin - h / 2;
    setDivRateInfoPos((p) => (Math.abs(p.top - top) > 0.5 ? { ...p, top } : p));
  }, [divRateInfoStock, divRateInfoKlines, divRateInfoLoading]);

  // 行情状态浮窗（近5交易日“破位”事件分析，数据复用 stockBollMap 日线，无需额外请求）
  const [mktInfoStock, setMktInfoStock] = useState<StockEntry | null>(null);
  const [backtestStock, setBacktestStock] = useState<StockEntry | null>(null);
  // 回测弹窗始终取 stocks 中的最新对象：在图表上长按新增挂单后，虚线可立即刷新
  useEffect(() => {
    setBacktestStock(prev => (prev ? (stocks.find(s => s.id === prev.id) ?? prev) : prev));
  }, [stocks]);
  const [mktInfoPos, setMktInfoPos] = useState({ left: 0, top: 0 });
  const [mktInfoPinned, setMktInfoPinned] = useState(false);
  const mktInfoBtnRef = useRef<HTMLTableCellElement | null>(null);
  const mktInfoRef = useRef<HTMLDivElement | null>(null);
  const mktInfoHoveredRef = useRef(false);
  const mktInfoActiveIdRef = useRef<string | undefined>(undefined);
  const mktInfoTouchGuardRef = useRef(false); // 触摸点按中保护：避免合成mouseleave在点击固定前关闭浮窗
  const mktInfoTouchTimerRef = useRef<number | undefined>(undefined);
  // 底部判定依据区：当前选中的标签（hover 展示 / 点击固定）
  // event/status = 破位类标签；pattern = K线形态标签；env = 环境标签
  // status = 观测末尾状态徽标（真/假/修）；repair = 中间观测日的“修复观察”徽标
  type MktSel = { date: string; kind: 'event' | 'status' | 'repair' }
    | { date: string; kind: 'daytag'; tagKey: string }
    | { date: string; kind: 'pattern'; ptype: KlinePattern['type'] }
    | { date: string; kind: 'env'; ekey: string }
    | { date: string; kind: 'pricestate' }
    | { date: string; kind: 'volday' }
    | { date: string; kind: 'daily'; dkey: DailySignal['kind'] }
    | { date: string; kind: 'feng'; dir: 'add' | 'reduce' };
  const [mktSel, setMktSel] = useState<MktSel | null>(null);
  const [mktSelPinned, setMktSelPinned] = useState(false);
  const [mktBodyMaxH, setMktBodyMaxH] = useState<number | null>(null);
  const resetMktSel = () => { setMktSel(null); setMktSelPinned(false); };

  // 显示行情状态浮窗（位置参考价格浮窗：右侧垂直居中）
  const openMktInfo = (btn: HTMLElement, stock: StockEntry) => {
    mktInfoBtnRef.current = btn as unknown as HTMLTableCellElement;
    mktInfoActiveIdRef.current = stock.id;
    setMktInfoStock(stock);
    resetMktSel();
    setMktBodyMaxH(null);
    const rect = btn.getBoundingClientRect();
    const popupW = 260;
    const estH = 420;
    const gap = 8;
    let left = rect.right + gap;
    let top = rect.top + rect.height / 2 - estH / 2;
    if (left + popupW > window.innerWidth - 10) left = rect.left - popupW - gap;
    if (left < 10) left = (window.innerWidth - popupW) / 2;
    if (top + estH > window.innerHeight - 10) top = window.innerHeight - estH - 10;
    if (top < 10) top = 10;
    setMktInfoPos({ left, top });
    // 与价格弹窗一致，主动补齐该股票日线：mktInfo 读 priceBureau store，
    // 若日线未加载会显示"暂无K线数据"且拿不到 8/3 组指标；补齐后经 subscribe → sync → 重渲染自动更新。
    const popupLogCtx = requestLogService.beginBatch(`行情标签 ${stock.name}(${getDisplayCode(stock.code)})：日线数据补齐`);
    priceBureau.fetchAndAbsorb(stock.code, 'daily', apiSource, bollAdjust, popupLogCtx);
  };

  // 悬停名称显示行情状态（临时，不固定）
  const handleMktInfoEnter = (e: React.MouseEvent, stock: StockEntry) => {
    // 编辑该行或处于拖拽中：不触发浮窗（热区已改为整格，需避免误触）
    if (editingId === stock.id) return;
    // 触屏没有悬停：合成 mouseenter 会在 click 前开窗，遮罩随即盖住手指，
    // 同一序列里的 mouseleave 又把它关掉，出现"闪现/消失再出现"。触屏一律走 click 开窗并固定。
    if (isCoarsePointer) return;
    // 已有任一弹窗被点击固定：悬停其他项目不触发新弹窗，保持固定弹窗
    if (listSrTooltipPinned || priceInfoPinned || positionInfoPinned || divRateInfoPinned || mktInfoPinned) return;
    mktInfoHoveredRef.current = true;
    openMktInfo(e.currentTarget as HTMLElement, stock);
  };

  // 移开名称：非固定模式下直接关闭；触摸点按中跳过关闭，交由 click 固定
  const handleMktInfoLeave = () => {
    mktInfoHoveredRef.current = false;
    if (mktInfoPinned) return;
    if (mktInfoTouchGuardRef.current) return;
    mktInfoActiveIdRef.current = undefined;
    setMktInfoStock(null);
    resetMktSel();
  };

  // 触摸开始：短时间内跳过合成 mouseleave，放大最后的 click 固定
  const handleMktInfoTouchStart = () => {
    mktInfoTouchGuardRef.current = true;
    if (mktInfoTouchTimerRef.current !== undefined) clearTimeout(mktInfoTouchTimerRef.current);
    mktInfoTouchTimerRef.current = window.setTimeout(() => {
      mktInfoTouchGuardRef.current = false;
      mktInfoTouchTimerRef.current = undefined;
    }, 400);
  };

  // 点击名称：切换固定/取消固定
  const handleMktInfoClick = (e: React.MouseEvent, stock: StockEntry) => {
    // 编辑该行时点击（输入框）不触发浮窗，保持编辑交互
    if (editingId === stock.id) return;
    e.stopPropagation();
    if (mktInfoPinned && mktInfoStock?.id === stock.id) {
      mktInfoHoveredRef.current = false;
      mktInfoActiveIdRef.current = undefined;
      setMktInfoPinned(false);
      setMktInfoStock(null);
      resetMktSel();
      return;
    }
    openMktInfo(e.currentTarget as HTMLElement, stock);
    setMktInfoPinned(true);
  };

  // 悬停标签：展示判定依据（固定状态时不切换）
  const mktSelEq = (a: MktSel, b: MktSel): boolean => {
    if (a.kind !== b.kind || a.date !== b.date) return false;
    if (a.kind === 'pattern') return a.ptype === (b as { ptype: KlinePattern['type'] }).ptype;
    if (a.kind === 'env') return a.ekey === (b as { ekey: string }).ekey;
    if (a.kind === 'daily') return a.dkey === (b as { dkey: DailySignal['kind'] }).dkey;
    if (a.kind === 'feng') return a.dir === (b as { dir: 'add' | 'reduce' }).dir;
    return true;
  };
  const handleMktTagEnter = (sel: MktSel) => {
    if (mktSelPinned) return;
    setMktSel(sel);
  };

  // 点击标签：固定/取消固定判定依据
  const handleMktTagClick = (sel: MktSel) => {
    // 悬停（未固定）模式下点击浮窗内标签：先把浮窗 host 固定，避免随后被 mouseleave 关闭整个浮窗
    if (!mktInfoPinned) setMktInfoPinned(true);
    if (mktSelPinned && mktSel && mktSelEq(mktSel, sel)) {
      resetMktSel();
    } else {
      setMktSel(sel);
      setMktSelPinned(true);
    }
  };
  // 关闭行情状态浮窗
  const closeMktInfo = () => {
    mktInfoHoveredRef.current = false;
    mktInfoActiveIdRef.current = undefined;
    setMktInfoPinned(false);
    setMktInfoStock(null);
    resetMktSel();
  };

  // 操作列小眼睛：长按 600ms 把"被按这只的目标状态"套用到全部股票（点一下仍只切当前行）

  // 行编辑（名称/链接）快照：进入编辑态时记录原始值，ESC 取消时还原，做到"不做任何修改"
  const editSnapshotRef = useRef<{ id: string; name: string; nickname?: string; link?: string } | null>(null);

  const beginRowEdit = (stock: StockEntry) => {
    editSnapshotRef.current = { id: stock.id, name: stock.name, nickname: stock.nickname, link: stock.link };
    setEditingId(stock.id);
  };

  const cancelRowEdit = () => {
    const snap = editSnapshotRef.current;
    if (snap && editingId === snap.id) {
      onStocksChange(stocks.map(s => (s.id === snap!.id ? { ...s, name: snap!.name, nickname: snap!.nickname, link: snap!.link } : s)));
    }
    editSnapshotRef.current = null;
    setEditingId(null);
  };
  const cancelRowEditRef = useRef(cancelRowEdit);
  cancelRowEditRef.current = cancelRowEdit;

  // 名称列长按：有链接→跳公告；无链接→进入该行编辑态。统一走 useLongPress（不依赖 pointerleave/touchcancel）
  const nameLongPress = useLongPress<StockEntry>((stock) => {
    const cur = stocks.find(s => s.id === stock.id) || stock;
    if (cur.link) {
      const finalUrl = buildAmihexinUrl(cur.link);
      if (finalUrl) openScheme(finalUrl);
    } else {
      // 没有链接：长按进入该行编辑态（可补链接/改名称）；抬手补跳可能再次回调，已进入则跳过
      if (editingId !== cur.id) beginRowEdit(cur);
    }
  }, {
    // 到点即跳（桌面与旧行为一致）；移动端非手势跳转会被静默拦截，抬手时补一次
    retryOnRelease: true,
  });

  // 小眼睛长按：把被按这只的目标状态套用到全部股票（点一下仍只切当前行）。统一走 useLongPress
  const eyeLongPress = useLongPress<StockEntry>((stock) => {
    const nextHidden = !stock.bollHidden;
    onStocksChange(stocks.map(s => ({ ...s, bollHidden: nextHidden })));
  });
  const handleEyeClick = (stock: StockEntry) => {
    if (eyeLongPress.swallowClick()) return;
    onStocksChange(stocks.map(s => (s.id === stock.id ? { ...s, bollHidden: !s.bollHidden } : s)));
  };

  // 精确单击股票名称文字 → 直接打开回测页面（不触发标签弹窗）
  const handleStockNameClick = (e: React.MouseEvent, stock: StockEntry) => {
    if (editingId === stock.id) return;
    e.stopPropagation();
    e.preventDefault();
    // 关闭当前 hover 暂留的行情浮窗，避免与回测整页叠加
    mktInfoHoveredRef.current = false;
    mktInfoActiveIdRef.current = undefined;
    setMktInfoPinned(false);
    setMktInfoStock(null);
    resetMktSel();
    setBacktestStock(stock);
  };

  // 行情状态浮窗可拖拽（拖拽头部）——与交易弹窗一致的 window 级指针实现
  const mktDragOffset = useRef({ x: 0, y: 0 });
  const isMktDragging = useRef(false);
  const mktDragMove = (e: PointerEvent) => {
    if (!isMktDragging.current || !mktInfoRef.current) return;
    const el = mktInfoRef.current;
    el.style.left = `${e.clientX - mktDragOffset.current.x}px`;
    el.style.top = `${e.clientY - mktDragOffset.current.y}px`;
  };
  const mktDragEnd = () => {
    if (!isMktDragging.current) return;
    isMktDragging.current = false;
    window.removeEventListener('pointermove', mktDragMove);
    window.removeEventListener('pointerup', mktDragEnd);
    window.removeEventListener('pointercancel', mktDragEnd);
    document.body.style.cursor = '';
    const el = mktInfoRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      setMktInfoPos({ left: rect.left, top: rect.top });
      el.style.transition = '';
    }
  };
  const handleMktDragStart = (e: React.PointerEvent) => {
    const el = mktInfoRef.current;
    if (!el || e.button !== 0) return;
    isMktDragging.current = true;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    mktDragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    el.style.transition = 'none';
    document.body.style.cursor = 'grabbing';
    window.addEventListener('pointermove', mktDragMove);
    window.addEventListener('pointerup', mktDragEnd);
    window.addEventListener('pointercancel', mktDragEnd);
  };


  // 判定依据变高导致浮窗超出视口时自动纠正位置；上下都超出则内容区内部滚动（与交易弹窗一致）
  useLayoutEffect(() => {
    if (!mktInfoStock || !mktInfoRef.current) return;
    const el = mktInfoRef.current;
    const pad = 8;
    const availableH = window.innerHeight - pad * 2;
    const r = el.getBoundingClientRect();
    // 头部约 40px；总高超出可用视口时压缩内容区，让它内部滚动
    if (r.height > availableH) {
      setMktBodyMaxH(Math.max(80, availableH - 40));
    }
    let top = r.top;
    let left = r.left;
    if (top < pad) top = pad;
    if (top + r.height > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - r.height - pad);
    if (left < pad) left = pad;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - r.width - pad);
    if (top !== r.top || left !== r.left) setMktInfoPos({ left, top });
  }, [mktInfoStock, mktInfoPos, mktBodyMaxH, mktSel, mktSelPinned]);


  // 持仓详情浮窗（hover 临时显示 / 点击固定，逻辑与价格浮窗一致，浮窗朝左侧展示）
  const [positionInfoStock, setPositionInfoStock] = useState<StockEntry | null>(null);
  const [positionInfoPos, setPositionInfoPos] = useState({ left: 0, top: 0 });
  const [positionInfoPinned, setPositionInfoPinned] = useState(false);
  const positionInfoBtnRef = useRef<HTMLTableCellElement | null>(null);
  const positionInfoRef = useRef<HTMLDivElement | null>(null);
  const positionInfoHoveredRef = useRef(false);
  const positionInfoActiveIdRef = useRef<string | undefined>(undefined);
  const positionInfoTouchGuardRef = useRef(false); // 触摸点按中保护：避免合成mouseleave在点击固定前关闭浮窗
  const positionInfoTouchTimerRef = useRef<number | undefined>(undefined);
  const isInsidePositionInfo = (node: Node | null) => !!node && !!positionInfoRef.current?.contains(node);

  // 显示价格技术指标浮窗（位置逻辑参考股票名称弹窗：右侧垂直居中）
  const openPriceInfo = (btn: HTMLElement, stock: StockEntry) => {
    const rect = btn.getBoundingClientRect();
    priceInfoBtnRef.current = btn as unknown as HTMLTableCellElement;
    priceInfoActiveIdRef.current = stock.id;
    setPriceInfoStock(stock);
    setPriceInfoLoading(true);
    setPriceInfoData(null);
    // 定位：参考名称弹窗，出现在价格右侧并垂直居中
    const popupW = 195;
    const estH = 330;
    const gap = 8;
    let left = rect.right + gap;
    let top = rect.top + rect.height / 2 - estH / 2;
    if (left + popupW > window.innerWidth - 10) left = rect.left - popupW - gap;
    if (left < 10) left = (window.innerWidth - popupW) / 2;
    if (top + estH > window.innerHeight - 10) top = window.innerHeight - estH - 10;
    if (top < 10) top = 10;
    setPriceInfoPos({ left, top });

    const popupLogCtx = requestLogService.beginBatch(`技术指标预览 ${stock.name}(${getDisplayCode(stock.code)})：1 只股票 · 1 条请求`);
    priceBureau.fetchAndAbsorb(stock.code, 'daily', apiSource, bollAdjust, popupLogCtx).then(result => {
      // 仅在仍是当前目标股票时应用结果（避免悬停切换/移开后残留旧数据）
      if (priceInfoActiveIdRef.current !== stock.id) return;
      // 用价格数据部的"今日合并日K线"（最新一根统一收敛为现价/收盘价），与股息率曲线同源，不再各自 merge
      const merged = priceBureau.getTodayDailyKlines(stock.code, stock);
      const ind = calcIndicators(merged);
      setPriceInfoData(ind);
      setPriceInfoLoading(false);
      // 自适应高度：数据渲染后用浮窗实际高度重算垂直居中
      requestAnimationFrame(() => {
        if (priceInfoActiveIdRef.current !== stock.id || !priceInfoBtnRef.current) return;
        const pRef = priceInfoRef.current;
        const popupH = pRef?.offsetHeight || 0;
        if (!popupH) return;
        const popupW = 195;
        const gap = 8;
        const btnRect = (priceInfoBtnRef.current as HTMLElement).getBoundingClientRect();
        let left = btnRect.right + gap;
        let top = btnRect.top + btnRect.height / 2 - popupH / 2;
        if (left + popupW > window.innerWidth - 10) left = btnRect.left - popupW - gap;
        if (left < 10) left = (window.innerWidth - popupW) / 2;
        if (top + popupH > window.innerHeight - 10) top = window.innerHeight - popupH - 10;
        if (top < 10) top = 10;
        setPriceInfoPos({ left, top });
      });
    });
  };

  // 悬停价格显示
  const handlePriceInfoEnter = (e: React.MouseEvent, stock: StockEntry) => {
    // 已有任一弹窗被点击固定：悬停其他项目不触发新弹窗，保持固定弹窗
    if (listSrTooltipPinned || priceInfoPinned || positionInfoPinned || divRateInfoPinned || mktInfoPinned) return;
    priceInfoHoveredRef.current = true;
    openPriceInfo(e.currentTarget as HTMLElement, stock);
  };

  // 价格悬停离开：非固定模式下直接关闭；不判断 isInside，桌面 hover 从单元格移进浮窗也应关闭。
  // 移动端"点按闪现"由触摸保护(priceInfoTouchGuardRef)处理。
  const handlePriceInfoLeave = (e?: React.MouseEvent) => {
    priceInfoHoveredRef.current = false;
    if (priceInfoPinned) return;
    if (priceInfoTouchGuardRef.current) return; // 触摸点按中：跳过合成 mouseleave，等待 click 固定
    priceInfoActiveIdRef.current = undefined;
    setPriceInfoStock(null);
    setPriceInfoData(null);
    setPriceInfoLoading(false);
  };

  // 触摸开始：短时间内跳过合成 mouseleave，放大最后的 click 固定
  const handlePriceInfoTouchStart = () => {
    priceInfoTouchGuardRef.current = true;
    if (priceInfoTouchTimerRef.current !== undefined) clearTimeout(priceInfoTouchTimerRef.current);
    priceInfoTouchTimerRef.current = window.setTimeout(() => {
      priceInfoTouchGuardRef.current = false;
      priceInfoTouchTimerRef.current = undefined;
    }, 400);
  };

  // 浮窗悬停离开：仍在浮窗内部（子元素间移动）则保留，真正离开且未固定时关闭
  const handlePriceInfoFloatLeave = (e: React.MouseEvent) => {
    if (priceInfoPinned) return;
    if (isInsidePriceInfo(e.relatedTarget as Node | null)) return;
    priceInfoHoveredRef.current = false;
    priceInfoActiveIdRef.current = undefined;
    setPriceInfoStock(null);
    setPriceInfoData(null);
    setPriceInfoLoading(false);
  };

  // 点击价格：切换固定/取消固定
  const handlePriceInfoClick = (e: React.MouseEvent, stock: StockEntry) => {
    e.stopPropagation();
    if (priceInfoPinned && priceInfoStock?.id === stock.id) {
      // 取消固定并关闭
      priceInfoHoveredRef.current = false;
      priceInfoActiveIdRef.current = undefined;
      setPriceInfoPinned(false);
      setPriceInfoStock(null);
      setPriceInfoData(null);
      setPriceInfoLoading(false);
      return;
    }
    openPriceInfo(e.currentTarget as HTMLElement, stock);
    setPriceInfoPinned(true);
  };

  // 显示股息率曲线浮窗（位置参考价格浮窗：右侧垂直居中）
  // period 可选：浮窗内切换日/周/月时传入新周期，避免 setState 闭包未更新导致仍按旧周期请求
  const openDivRateInfo = (btn: HTMLElement, stock: StockEntry, period: BollPeriod = divRatePeriod) => {
    divRateInfoBtnRef.current = btn as unknown as HTMLTableCellElement;
    divRateInfoActiveIdRef.current = stock.id;
    // 位置在点击时同步算好（与内容高度无关），弹窗首次渲染即处于最终位置
    const rect = btn.getBoundingClientRect();
    divRateInfoCenterRef.current = rect.top + rect.height / 2;
    setDivRateInfoPos(computeDivRatePos(btn));
    setDivRateInfoStock(stock);
    setDivRateInfoLoading(true);
    // 已打开的弹窗在切换股票时保留旧曲线，等新数据到达后就地替换；
    // 仅在首次打开（弹窗尚未挂载）时清空，走固定高度占位
    if (!divRateInfoRef.current) setDivRateInfoKlines(null);

    const applyKlines = (klines: BollKline[]) => {
      if (divRateInfoActiveIdRef.current !== stock.id) return;
      setDivRateInfoKlines(klines);
      setDivRateInfoLoading(false);
    };
    // 根据 period 选对应的价格数据部接口
    const pd = priceBureau;
    const getCached = () => {
      if (period === 'weekly') return pd.getWeekly(stock.code);
      if (period === 'monthly') return pd.getMonthly(stock.code);
      return pd.getDaily(stock.code);
    };
    const cached = getCached();
    if (cached?.klines && cached.klines.length > 0) {
      if (period === 'daily') {
        applyKlines(pd.getTodayDailyKlines(stock.code, stock));
      } else {
        applyKlines(cached.klines);
      }
      return;
    }
    pd.ensure(stock.code, period, apiSource, bollAdjust).then(() => {
      const fresh = getCached();
      if (fresh?.klines && fresh.klines.length > 0) {
        if (period === 'daily') {
          applyKlines(pd.getTodayDailyKlines(stock.code, stock));
        } else {
          applyKlines(fresh.klines);
        }
      } else {
        // 拉取失败或无数据：结束加载态，走「暂无数据」分支，避免弹窗一直隐藏
        setDivRateInfoLoading(false);
      }
    });
  };

  // 浮窗内切换日/周/月：与列表页次级表头的周期状态联动（列表股息率列同步按新周期计算）
  const changeDivRatePeriodFromPopup = (p: BollPeriod) => {
    if (p === divRatePeriod) return;
    setDivRatePeriod(p);
    setBollPeriod(p);
    const stock = divRateInfoStock;
    if (stock && divRateInfoBtnRef.current) openDivRateInfo(divRateInfoBtnRef.current, stock, p);
  };

  // 股息率弹窗：默认仅点击打开；设备设置开启「悬浮显示」后，鼠标移入单元格即临时展示，
  // 点击仍可固定。进入需 100ms 宽限防路过；同一列单元格间移动则立即切换、不设宽限；
  // 离开单元格立即关闭（不设离开宽限）。
  const cancelDivRateHoverOpen = () => {
    if (divRateHoverOpenTimerRef.current !== undefined) {
      clearTimeout(divRateHoverOpenTimerRef.current);
      divRateHoverOpenTimerRef.current = undefined;
    }
  };

  const handleDivRateInfoEnter = (e: React.MouseEvent, stock: StockEntry) => {
    if (!divRateHoverEnabled || divRateInfoPinned) return;
    // 已有任一浮窗被点击固定：悬浮不抢占
    if (listSrTooltipPinned || priceInfoPinned || positionInfoPinned || mktInfoPinned) return;
    cancelDivRateHoverOpen();
    if (divRateInfoStock?.id === stock.id) return;
    // 浮窗已开（正沿同一列移动）：立即切换，不做宽限
    if (divRateInfoStock) {
      openDivRateInfo(e.currentTarget as HTMLElement, stock);
      return;
    }
    const btn = e.currentTarget as HTMLElement;
    divRateHoverOpenTimerRef.current = window.setTimeout(() => {
      divRateHoverOpenTimerRef.current = undefined;
      openDivRateInfo(btn, stock);
    }, 100);
  };

  const handleDivRateInfoLeave = (e?: React.MouseEvent) => {
    if (!divRateHoverEnabled || divRateInfoPinned) return;
    cancelDivRateHoverOpen();
    // 在同一列单元格之间移动：不关闭，交给目标单元格立即切换
    const to = e?.relatedTarget as HTMLElement | null;
    if (to?.closest?.('[data-divrate-cell]')) return;
    closeDivRateInfo();
  };

  // 点击股息率：切换固定/取消固定
  const handleDivRateInfoClick = (e: React.MouseEvent, stock: StockEntry) => {
    e.stopPropagation();
    cancelDivRateHoverOpen();
    if (divRateInfoStock?.id === stock.id) {
      // 已展示（悬浮或已固定）：点击只切换固定状态，不重复请求
      if (divRateInfoPinned) closeDivRateInfo();
      else setDivRateInfoPinned(true);
      return;
    }
    openDivRateInfo(e.currentTarget as HTMLElement, stock);
    setDivRateInfoPinned(true);
  };

  // 显示持仓详情浮窗（朝右侧展示，垂直居中；数据全部来自本地持仓，无需请求）
  const openPositionInfo = (btn: HTMLElement, stock: StockEntry) => {
    const rect = btn.getBoundingClientRect();
    positionInfoBtnRef.current = btn as unknown as HTMLTableCellElement;
    positionInfoActiveIdRef.current = stock.id;
    setPositionInfoStock(stock);
    const popupW = 220;
    const estH = 170;
    const gap = 8;
    let left = rect.right + gap;
    let top = rect.top + rect.height / 2 - estH / 2;
    // 右侧空间不足时翻转到左侧；两者都不足时居中
    if (left + popupW > window.innerWidth - 10) left = rect.left - popupW - gap;
    if (left < 10) left = (window.innerWidth - popupW) / 2;
    if (top + estH > window.innerHeight - 10) top = window.innerHeight - estH - 10;
    if (top < 10) top = 10;
    setPositionInfoPos({ left, top });
  };

  // 悬停持仓显示（临时，不固定）
  const handlePositionInfoEnter = (e: React.MouseEvent, stock: StockEntry) => {
    // 触屏没有真正的悬停：点按时浏览器会在 click 之前合成 mouseenter，
    // 浮窗一出现，遮罩立刻挂载并盖在手指下方，随后合成的 mouseleave 就把浮窗关掉，
    // 表现为“弹出来就消失”（触摸保护只有 400ms，稍慢的点按必然过期）。
    // 因此触屏只在 click 里打开并固定，彻底绕开这条悬停链路。
    if (isCoarsePointer) return;
    // 已有任一弹窗被点击固定：悬停其他项目不触发新弹窗，保持固定弹窗
    if (listSrTooltipPinned || priceInfoPinned || positionInfoPinned || divRateInfoPinned || mktInfoPinned) return;
    positionInfoHoveredRef.current = true;
    openPositionInfo(e.currentTarget as HTMLElement, stock);
  };

  // 持仓悬停离开：非固定模式下直接关闭；不判断 isInside，桌面 hover 移进浮窗也应关闭。
  // 移动端"点按闪现"由触摸保护(positionInfoTouchGuardRef)处理。
  const handlePositionInfoLeave = (e?: React.MouseEvent) => {
    positionInfoHoveredRef.current = false;
    // 触屏没有悬停，合成的 mouseleave 不可信（遮罩挂载/手指抬起都会触发），一律不据此关闭
    if (isCoarsePointer) return;
    if (positionInfoPinned) return;
    if (positionInfoTouchGuardRef.current) return; // 触摸点按中：跳过合成 mouseleave，等待 click 固定
    positionInfoActiveIdRef.current = undefined;
    setPositionInfoStock(null);
  };

  // 触摸开始：短时间内跳过合成 mouseleave，放大最后的 click 固定
  const handlePositionInfoTouchStart = () => {
    positionInfoTouchGuardRef.current = true;
    if (positionInfoTouchTimerRef.current !== undefined) clearTimeout(positionInfoTouchTimerRef.current);
    positionInfoTouchTimerRef.current = window.setTimeout(() => {
      positionInfoTouchGuardRef.current = false;
      positionInfoTouchTimerRef.current = undefined;
    }, 400);
  };

  // 浮窗悬停离开：仍在浮窗内部（子元素间移动）则保留，真正离开且未固定时关闭
  const handlePositionInfoFloatLeave = (e: React.MouseEvent) => {
    if (isCoarsePointer) return; // 触屏：合成 mouseleave 不可信，关闭交给遮罩/再次点按
    if (positionInfoPinned) return;
    if (isInsidePositionInfo(e.relatedTarget as Node | null)) return;
    positionInfoHoveredRef.current = false;
    positionInfoActiveIdRef.current = undefined;
    setPositionInfoStock(null);
  };

  // 点击持仓：切换固定/取消固定
  const handlePositionInfoClick = (e: React.MouseEvent, stock: StockEntry) => {
    e.stopPropagation();
    if (positionInfoPinned && positionInfoStock?.id === stock.id) {
      // 取消固定并关闭
      positionInfoHoveredRef.current = false;
      positionInfoActiveIdRef.current = undefined;
      setPositionInfoPinned(false);
      setPositionInfoStock(null);
      return;
    }
    openPositionInfo(e.currentTarget as HTMLElement, stock);
    setPositionInfoPinned(true);
  };

  const [stockBollMap, setStockBollMap] = useState<Map<string, { daily: BollData | null; weekly: BollData | null; monthly: BollData | null }>>(new Map());
  // BOLL 过期基准：数据拉取时间早于最近一次收盘落定时点 → 展示的是过期缓存（单元格加深色底标记）
  const bollStaleBeforeMs = getLastTradingClose().getTime();
  const hasStaleBoll = useMemo(() => {
    if (priceBureau.getAsOfDate()) return false; // 历史模式不做过期标记
    for (const s of stocks) {
      if (s.bollHidden) continue;
      const d = stockBollMap.get(s.id)?.daily;
      if (d && d.fetchedAt > 0 && d.fetchedAt < bollStaleBeforeMs) return true;
    }
    return false;
  }, [stocks, stockBollMap, bollStaleBeforeMs]);
  const [isRefreshingBoll, setIsRefreshingBoll] = useState(false);
  // 手动刷新时判定"本交易日收盘后已拉取过、无需重复请求"的提示弹窗
  const [bollRefreshNoop, setBollRefreshNoop] = useState<
    | { kind: 'noop'; lastFetchAt: number; nextAt: number }
    | { kind: 'divergence'; code: string; stockName: string; cachedPrevClose: number; quotePrevClose: number }
    | null
  >(null);

  // 价格数据部订阅：权威数据只存于 priceBureau，本状态仅为渲染镜像。
  // 任何写入（缓存命中/逐只落地/清场）都会 notify，这里重建镜像触发重渲。
  useEffect(() => {
    const sync = () => {
      const m = new Map<string, { daily: BollData | null; weekly: BollData | null; monthly: BollData | null }>();
      for (const s of stocks) {
        const e = priceBureau.getEntry(s.code);
        if (e) m.set(s.id, e);
      }
      setStockBollMap(m);
    };
    sync();
    return priceBureau.subscribe(sync);
  }, [stocks]);

  // ── 历史数据展示模式 ──
  // 通过数据中心（priceBureau）的"截止日"开关实现：价格与布林数据都由数据中心按该日截断/重算，
  // 本模块不关心内部实现，只负责"选日期 → 交给数据中心 → 展示拿到的数据"。
  // histDate 非空 = 历史模式；null = 正常实时模式。
  const [histDate, setHistDate] = useState<string | null>(null);
  const [histPickerPos, setHistPickerPos] = useState<{ top: number; left: number } | null>(null);
  const [histPickerDates, setHistPickerDates] = useState<string[]>([]);

  // 下拉弹出后自动滚动到当前选中行（实时模式 → 滚到顶部「最新」按钮；历史模式 → 滚到对应日期）
  useEffect(() => {
    if (!histPickerPos) return;
    requestAnimationFrame(() => {
      const picker = document.querySelector('[data-hist-picker="1"]');
      if (!picker) return;
      const target = histDate
        ? picker.querySelector(`button[data-date="${histDate}"]`)
        : picker.querySelector('button[data-date="__latest__"]');
      (target as HTMLElement | null)?.scrollIntoView({ block: 'center' });
    });
  }, [histPickerPos, histDate]);

  useEffect(() => {
    priceBureau.setAsOfDate(histDate);
  }, [histDate]);
  // 离开页面时恢复实时模式，避免数据中心残留截止日影响其他页面
  useEffect(() => () => { priceBureau.setAsOfDate(null); }, []);

  // 点击表头时间戳（价格列 / 布林线列）弹出日期选择控件
  const openHistPicker = (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    // 先按估算尺寸定位，portal 渲染完后自适应修正
    const panelW = 128;
    const panelH = 240;
    let left = rect.left + rect.width / 2 - panelW / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - panelW - 8));
    let top = rect.bottom + 6;
    if (top + panelH > window.innerHeight - 8) top = Math.max(8, rect.top - panelH - 6);
    setHistPickerDates(priceBureau.getAvailableDates());
    setHistPickerPos({ top, left });
  };

  // portal 渲染完后，量实际尺寸修正定位（避免自适应宽度/高度后出屏）
  useEffect(() => {
    if (!histPickerPos) return;
    requestAnimationFrame(() => {
      const picker = document.querySelector('[data-hist-picker="1"]') as HTMLElement | null;
      if (!picker) return;
      const r = picker.getBoundingClientRect();
      let left = histPickerPos.left;
      let top = histPickerPos.top;
      if (left + r.width + 8 > window.innerWidth) left = Math.max(8, window.innerWidth - r.width - 8);
      if (top + r.height + 8 > window.innerHeight) top = Math.max(8, window.innerHeight - r.height - 8);
      if (left !== histPickerPos.left || top !== histPickerPos.top) setHistPickerPos({ top, left });
    });
  }, [histPickerPos]);
  const pickHistDate = (date: string | null) => {
    setHistDate(date);
    setHistPickerPos(null);
  };

  // 历史模式下的展示用股票：价格/涨跌幅/高低量由数据中心按截止日投影（收盘价即"限价数据"），
  // 其余字段保持原值。注意：一切写回（交易/编辑/刷新）仍使用原始 stocks，
  // 绝不把历史价写进实时缓存。
  const displayStocks = useMemo(() => {
    if (!histDate) return stocks;
    return stocks.map(s => {
      const q = priceBureau.getAsOfQuote(s.code);
      // 该股在截止日无缓存数据时，价格类字段置 NaN（formatPrice 渲染为 '-'），
      // 而不是回落到实时价——避免在历史视图里冒充当日数据。
      return q
        ? { ...s, price: q.price, changePercent: q.changePercent, high: q.high, low: q.low, open: q.open, volume: q.volume }
        : { ...s, price: NaN, changePercent: NaN, high: NaN, low: NaN, open: NaN, volume: 0 };
    });
  }, [stocks, histDate, stockBollMap]);

  // 名称列第二行展示模式：默认"状态标签"，点击"代码"表头切换为展示代码
  const [nameSubMode, setNameSubMode] = useState<'tags' | 'code'>('tags');
  // 价格列第二行展示模式：默认"最低-最高"区间，点击"价格"表头切换为相对现价/收盘价的差值（低多少-高多少）
  const [priceSubMode, setPriceSubMode] = useState<'range' | 'diff'>('range');
  // 首次判定的统一数据源：对"同一组（实时价覆盖后的）K 线"只计算一遍 破位/形态/环境，
  // 列表缩略标签（buildLatestShrinkTags）与行情浮窗详细展示共用这份结果，杜绝两套判定喂不同数据。
  const LATEST_TAG_VERSION = 19; // 判定/展示逻辑变更时 +1，避免 HMR 保留旧缓存导致缩略与弹窗不一致
  const analyzedCache = useRef(new Map<string, { v: number; key: string; data: { klines: BollKline[] | null; events: MarketEvent[] | null; standEvents: StandEvent[] | null; allowVol: boolean; patterns: KlinePattern[] | null; combos: PatternCombo[]; env: EnvResult | null; latestVol: KlineVolume5 | null } }>());
  const computeAnalyzed = (stock: StockEntry): { klines: BollKline[] | null; events: MarketEvent[] | null; standEvents: StandEvent[] | null; allowVol: boolean; patterns: KlinePattern[] | null; combos: PatternCombo[]; env: EnvResult | null; latestVol: KlineVolume5 | null } => {
    // 与行情浮窗同一基准：走价格数据部"今日合并日K线"（最新一根统一为现价/实时最高最低），
    // 名称列缩略与价格浮窗天然同源，消除只看 close 导致的当日最高价漂移。
    const base = stockBollMap.get(stock.id)?.daily?.klines;
    const klines = priceBureau.getTodayDailyKlines(stock.code);
    if (!klines || klines.length === 0) return { klines: null, events: null, standEvents: null, allowVol: false, patterns: null, combos: [], env: null, latestVol: null };
    const price = stock.price;
    // 缓存键必须包含实时价与"今日/live bar 的内容指纹"——盘中价格原地更新时数组引用不变，
    // 仅用数组引用会导致判定结果（如来去匆匆的十字星）缓存过期、与实时价不一致。
    // base 用稳定镜像引用，指纹用合并后的最新根，二者兼得缓存命中与实时正确。
    const key = `${base}::${price}::${latestBarFingerprint(klines)}::${JSON.stringify(tagParams)}`;
    const cached = analyzedCache.current.get(stock.id);
    if (cached && cached.key === key && cached.v === LATEST_TAG_VERSION) return cached.data;
    const allowVol = isTodayVolumeEligible(klines, true); // 实时视图：盘中一律拦截（今日 bar 未合并/停牌时也生效）
    const patterns = analyzeKlinePatterns(klines, v => formatPrice(v, stock.name), tagParams);
    const data = {
      klines,
      events: analyzeMarketConditions(klines, 10),
      standEvents: analyzeStandEvents(klines, 10),
      allowVol,
      patterns,
      combos: analyzeKlineCombo(klines, patterns, tagParams),
      env: analyzeEnvironment(klines, v => formatPrice(v, stock.name), allowVol, tagParams),
      
      latestVol: classifyVolumeAt(klines, klines.length - 1, tagParams),
    };
    analyzedCache.current.set(stock.id, { v: LATEST_TAG_VERSION, key, data });
    return data;
  };

  // 列表名称列缩略标签：只声明本模块身份，由标签分发部门统一裁决下发哪些标签（数据中央集权），本模块不自行过滤。
  const getLatestDayTags = (stock: StockEntry): { key: string; text: string; cls: string }[] => {
    const a = computeAnalyzed(stock);
    if (!a.klines) return [];
    const last = a.klines[a.klines.length - 1];
    const prevClose = a.klines.length >= 2 ? a.klines[a.klines.length - 2].close : last.close;
    const volUp = last.close >= prevClose;
    return buildShrinkTagsForModule('list', a.events, a.patterns, a.env, last.date, a.latestVol, volUp, a.standEvents, a.allowVol, a.klines);
  };

  // 按当前排序规则算出的"应然顺序"
  const computedSortedStocks = useMemo(() => {
    if (sortMode === 'dividendRate') {
      if (divRateSortMode === 'ratio') {
        // 两档切换第2档：按股息率列下方"右侧高百分比"(区间内当前位置股息率相对最高/次高的比例)从高到低
        const ratioVal = (s: StockEntry): number => {
          const cur = getDividendRate(s);
          if (cur <= 0) return -Infinity;
          const boll = stockBollMap.get(s.id);
          const klines = divRatePeriod === 'daily' ? boll?.daily?.klines : divRatePeriod === 'weekly' ? boll?.weekly?.klines : boll?.monthly?.klines;
          const v = calcDivRateHistoryRatio(s, klines, cur);
          return v ?? -Infinity;
        };
        return [...displayStocks].sort((a, b) => ratioVal(b) - ratioVal(a));
      }
      // 第1档：按股息率从高到低
      return [...displayStocks].sort((a, b) => getDividendRate(b) - getDividendRate(a));
    } else if (sortMode === 'changePercent') {
      // 两档切换：false=从大到小，true=从小到大
      return [...displayStocks].sort((a, b) => changePctSortReverse
        ? (a.changePercent || 0) - (b.changePercent || 0)
        : (b.changePercent || 0) - (a.changePercent || 0));
    } else if (sortMode === 'tradePct') {
      // 交易列三档排序：1=挂卖在前、挂买其次（涨跌幅绝对值越小越接近成交，越靠前）；
      // 2=已成交买单在前（红色正向幅度越大越靠前）；3=已成交卖单在前（负得越多越靠前）
      // 非主组也不再保持原顺序：按各组的固有规则（挂单看接近成交、买单看红色幅度、卖单看负数幅度）排在主组之后
      const tradeInfo = (s: StockEntry): { group: 'pendingSell' | 'pendingBuy' | 'filledBuy' | 'filledSell' | 'none'; diff: number | null } => {
        const trades = s.stockTrades || [];
        const latest = latestTradeForDisplay(trades);
        if (!latest) return { group: 'none', diff: null };
        const diff = latest.price > 0 && (s.price || 0) > 0
          ? ((s.price - latest.price) / latest.price) * 100
          : null;
        const group = latest.status === 'pending'
          ? (latest.side === 'sell' ? 'pendingSell' : 'pendingBuy')
          : latest.status === 'filled'
            ? (latest.side === 'buy' ? 'filledBuy' : 'filledSell')
            : 'none';
        return { group, diff };
      };
      // 每组固有的组内比较：挂单看离成交的远近（绝对值升序）、买单看红色幅度（降序）、卖单看负数幅度（升序）
      const cmpInGroup = (group: string, da: number | null, db: number | null): number => {
        if (da == null && db == null) return 0;
        if (da == null) return 1; // 无价格数据组内排最后
        if (db == null) return -1;
        if (group === 'pendingSell' || group === 'pendingBuy') return Math.abs(da) - Math.abs(db);
        if (group === 'filledBuy') return db - da;
        if (group === 'filledSell') return da - db; // 负得越多越靠前
        return 0;
      };
      // 三档分别决定主组顺序，其余组按固有规则接力排在其后
      const groupOrder: Record<string, number> = {
        pendingSell: tradePctSortState === 1 ? 0 : tradePctSortState === 2 ? 1 : 2,
        pendingBuy: tradePctSortState === 1 ? 1 : tradePctSortState === 2 ? 2 : 3,
        filledBuy: tradePctSortState === 1 ? 2 : tradePctSortState === 2 ? 0 : 4,
        filledSell: tradePctSortState === 1 ? 3 : tradePctSortState === 2 ? 4 : 0,
        none: 5,
      };
      return [...displayStocks].sort((a, b) => {
        const ia = tradeInfo(a), ib = tradeInfo(b);
        const ga = groupOrder[ia.group] ?? 5, gb = groupOrder[ib.group] ?? 5;
        if (ga !== gb) return ga - gb;
        return cmpInGroup(ia.group, ia.diff, ib.diff);
      });
    } else if (sortMode === 'positionAmount') {
      // 仓位列排序：按持仓总金额(份额×成本)高低，两档切换；无持仓股票始终排在最后
      const amt = (s: StockEntry): number | null =>
        s.positionShares > 0 && s.positionCost > 0 ? s.positionShares * s.positionCost : null;
      return [...displayStocks].sort((a, b) => {
        const pa = amt(a), pb = amt(b);
        if (pa == null && pb == null) return 0;
        if (pa == null) return 1; // 空数据排最后
        if (pb == null) return -1;
        return positionAmountSortReverse ? pa - pb : pb - pa;
      });
    } else if (sortMode === 'tag') {
      return sortStocksByTag(displayStocks);
    } else if (sortMode === 'daily' || sortMode === 'weekly' || sortMode === 'monthly') {
      // 轨道分组排序：升序=下→中→上，降序=上→中→下；同一轨道内按偏离度百分比
      // （负数代表向下偏离最远的“下中的下”），升序时负数靠前、正数靠后，降序时相反，
      // 无数据排最后
      const bandRank = bollSortReverse
        ? { upper: 0, mid: 1, lower: 2, default: 3 }
        : { lower: 0, mid: 1, upper: 2, default: 3 };
      const rank = (stock: typeof stocks[number]) =>
        stock.bollHidden ? null : getBollPosition(stockBollMap.get(stock.id)?.[sortMode] ?? null, stock.price || 0);
      return [...displayStocks].sort((a, b) => {
        const pa = rank(a), pb = rank(b);
        if (!pa || !pb) return !pa && !pb ? 0 : pa ? -1 : 1;
        const ba = bandRank[pa.band] ?? 3, bb = bandRank[pb.band] ?? 3;
        if (ba !== bb) return ba - bb;
        return bollSortReverse ? pb.percent - pa.percent : pa.percent - pb.percent;
      });
    }
    return displayStocks;
  }, [displayStocks, sortMode, stockBollMap, bollSortReverse, changePctSortReverse, divRateSortMode, divRatePeriod, dailyChartRange, tradePctSortState, positionAmountSortReverse]);

  // 列表显示顺序：只在"用户改变排序 / 列表成员变化"时重排；
  // 单价、涨跌幅、BOLL、交易等数据刷新不改变既有顺序（否则点一下刷新股价列表就跳序）。
  // 标签值也纳入签名：按标签排序时改标签要重新排；sortNonce 用于「已在标签排序下再次长按」强制重排。
  const [sortNonce, setSortNonce] = useState(0);
  const sortSignature = useMemo(
    () => [
      sortMode, bollSortReverse, changePctSortReverse, divRateSortMode, divRatePeriod,
      dailyChartRange, tradePctSortState, positionAmountSortReverse, sortNonce,
      displayStocks.map(s => `${s.id}:${s.tag ?? ''}`).sort().join(','),
    ].join('|'),
    [displayStocks, sortMode, bollSortReverse, changePctSortReverse, divRateSortMode, divRatePeriod, dailyChartRange, tradePctSortState, positionAmountSortReverse, sortNonce],
  );
  const frozenOrderRef = useRef<{ signature: string; ids: string[] }>({ signature: '', ids: [] });
  const sortedStocks = useMemo(() => {
    if (frozenOrderRef.current.signature !== sortSignature) {
      frozenOrderRef.current = { signature: sortSignature, ids: computedSortedStocks.map(s => s.id) };
      return computedSortedStocks;
    }
    const pos = new Map<string, number>(frozenOrderRef.current.ids.map((id, i) => [id, i] as [string, number]));
    return [...computedSortedStocks].sort(
      (a, b) => (pos.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (pos.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [computedSortedStocks, sortSignature]);

  // 供批量拉取实时读取"当前列表顺序"（避免闭包拿到旧顺序）
  const sortedStocksRef = useRef<StockEntry[]>([]);
  sortedStocksRef.current = sortedStocks;

  // 请求日志：直接订阅服务快照（useSyncExternalStore）。
  // 不用「订阅回调里 setState」的双份状态：那样一旦订阅与组件实例错位，
  // 面板就会停止更新且点重置也没反应，只能关掉面板再打开（重新渲染）才恢复。
  const subscribeRequestLogs = useCallback(
    (onStoreChange: () => void) => requestLogService.subscribe(onStoreChange),
    []
  );
  const requestLogSnapshot = useSyncExternalStore(subscribeRequestLogs, getRequestLogSnapshot);
  const requestLogs = requestLogSnapshot.logs;
  const requestStats = requestLogSnapshot.stats;
  // 页面底部轻提示（自动消失）
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = (msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 3000);
  };
  // 日志面板中已展开的触发原因分组
  const [expandedLogReasons, setExpandedLogReasons] = useState<Set<string>>(new Set());

  // 底部栏视图：请求统计 / 盈利统计（存 localStorage）
  // 底栏固定为「盈利统计」视图：请求统计已转为隐藏功能，不再从底栏切换进入
  const [bottomBarView, setBottomBarView] = useState<'request' | 'profit'>('profit');
  // 盈利统计：周期选择 + 面板展开 + 逐日明细展开（周期/展开 存 localStorage）
  const getSavedProfitRangeMode = (): ProfitRangeMode => {
    try {
      const v = localStorage.getItem('stock_profit_range_mode');
      return (v as ProfitRangeMode) || 'm1';
    } catch { return 'm1'; }
  };
  const getSavedShowProfitPanel = (): boolean => {
    try {
      return localStorage.getItem('stock_profit_panel_open') === '1';
    } catch { return false; }
  };
  const [profitRangeMode, setProfitRangeMode] = useState<ProfitRangeMode>(getSavedProfitRangeMode);
  const [profitCustomStart, setProfitCustomStart] = useState(() => {
    try {
      return localStorage.getItem('stock_profit_custom_start') || '';
    } catch { return ''; }
  });
  const [profitCustomEnd, setProfitCustomEnd] = useState(() => {
    try {
      return localStorage.getItem('stock_profit_custom_end') || '';
    } catch { return ''; }
  });
  const [showProfitPanel, setShowProfitPanel] = useState(getSavedShowProfitPanel);
  // 盈利统计顶部资金概况是否展示（点击仓位数圆环按钮切换，存 localStorage）
  const [showCapitalStats, setShowCapitalStats] = useState(() => {
    try { return localStorage.getItem('stock_capital_stats_visible') !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('stock_capital_stats_visible', showCapitalStats ? '1' : '0'); } catch { /* ignore */ }
  }, [showCapitalStats]);
  // 滚动播报显隐（与资金概况互斥：同一块空间，二者只能显示其一），存 localStorage
  const [showTicker, setShowTicker] = useState(() => {
    try { return localStorage.getItem('stock_ticker_visible') === '1'; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem('stock_ticker_visible', showTicker ? '1' : '0'); } catch { /* ignore */ }
  }, [showTicker]);
  // 资金概况的展示档位：按标题行剩余空间动态决定，优先级「仓位 → 剩余 → 已投入 → 总资金」
  // 0=只有仓位，1=+剩余，2=+已投入，3=全部
  const [capitalStatsTier, setCapitalStatsTier] = useState(0);
  // 顶部操作按钮排：向右滑动收起成单个设置按钮，向左滑动重新展开（设备本地记忆由 App 负责持久化）
  const headerSwipeRef = useRef<{ x: number; y: number; fired: boolean } | null>(null);
  // 长按「设置」按钮：切换这一排按钮的展开/收起（点按仍是打开设置弹窗）
  const headerActionsLongPress = useLongPress(() => onHeaderActionsCollapsedChange?.(!headerActionsCollapsed));
  const onHeaderActionsPointerDown = (e: React.PointerEvent) => {
    headerSwipeRef.current = { x: e.clientX, y: e.clientY, fired: false };
  };
  // 手势判定：水平位移 ≥40px 且明显大于垂直位移才生效，避免与滚动/点击冲突。
  // 在 move 阶段就判定并执行：移动端一旦开始滑动，浏览器可能把 pointerup 变成 pointercancel，
  // 只在 up 判定会丢事件（表现为「滑了没反应」）。
  const evalHeaderSwipe = (e: React.PointerEvent, isEnd: boolean) => {
    const start = headerSwipeRef.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (start.fired) {
      if (isEnd) headerSwipeRef.current = null;
      return;
    }
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) {
      if (isEnd) headerSwipeRef.current = null;
      return;
    }
    start.fired = true;
    if (!headerActionsCollapsed && dx > 0) onHeaderActionsCollapsedChange?.(true); // 右滑：收起
    else if (headerActionsCollapsed && dx < 0) onHeaderActionsCollapsedChange?.(false); // 左滑：展开
    if (isEnd) headerSwipeRef.current = null;
  };
  const onHeaderActionsPointerMove = (e: React.PointerEvent) => evalHeaderSwipe(e, false);
  const onHeaderActionsPointerUp = (e: React.PointerEvent) => evalHeaderSwipe(e, true);
  const capitalHeaderRowRef = useRef<HTMLDivElement>(null);
  const capitalHeaderTitleRef = useRef<HTMLHeadingElement>(null);
  const capitalHeaderButtonsRef = useRef<HTMLDivElement>(null);
  const capitalMeasureRef = useRef<HTMLDivElement>(null);
  const [expandedProfitDays, setExpandedProfitDays] = useState<Set<string>>(new Set());
  // 盈利计算模式：均价盈亏 / 做T（全局，两处共用，默认做T，存 localStorage）
  const getSavedPnlCalcMode = (): PnlCalcMode => {
    try {
      const v = localStorage.getItem('stock_pnl_calc_mode');
      return v === 'avg' || v === 'dt' ? v : 'dt';
    } catch { return 'dt'; }
  };
  const [pnlCalcMode, setPnlCalcMode] = useState<PnlCalcMode>(getSavedPnlCalcMode);

  const getSavedTaxEnabled = (): boolean => {
    try {
      const v = localStorage.getItem('stock_tax_enabled');
      return v !== '0'; // 默认含税，只有显式存 '0' 才关掉
    } catch { return true; }
  };
  const [taxEnabled, setTaxEnabled] = useState<boolean>(getSavedTaxEnabled);

  useEffect(() => {
    try { localStorage.setItem('stock_profit_range_mode', profitRangeMode); } catch {}
  }, [profitRangeMode]);
  useEffect(() => {
    try { localStorage.setItem('stock_profit_custom_start', profitCustomStart); } catch {}
  }, [profitCustomStart]);
  useEffect(() => {
    try { localStorage.setItem('stock_profit_custom_end', profitCustomEnd); } catch {}
  }, [profitCustomEnd]);
  useEffect(() => {
    try { localStorage.setItem('stock_profit_panel_open', showProfitPanel ? '1' : '0'); } catch {}
  }, [showProfitPanel]);
  useEffect(() => {
    try { localStorage.setItem('stock_pnl_calc_mode', pnlCalcMode); } catch {}
  }, [pnlCalcMode]);
  useEffect(() => {
    try { localStorage.setItem('stock_tax_enabled', taxEnabled ? '1' : '0'); } catch {}
  }, [taxEnabled]);

  // 滚动播报条目：持仓买入单相对现价的涨跌提醒。
  // 口径固定为做T配对（avg 口径没有单笔概念），「可领取」跟随页面含税开关；
  // 价格取自 displayStocks（与「价格」列完全同源，历史模式下也随列一致）。
  // 小眼睛（bollHidden）关掉的股票视为"不关注"，不进入播报。
  // 播报静音：key = `${stockId}::${kind}::${dir}`，value = 截止时间戳（ms）。
  // 长按某条播报可设置「几日内该股票不展示该类型播报」（设备本地记忆，不上传云端）。
  const [tickerMute, setTickerMute] = useState<Record<string, number>>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('stock_ticker_mute') || '{}');
      return raw && typeof raw === 'object' ? raw as Record<string, number> : {};
    } catch { return {}; }
  });
  useEffect(() => {
    try { localStorage.setItem('stock_ticker_mute', JSON.stringify(tickerMute)); } catch { /* ignore */ }
  }, [tickerMute]);
  const tickerMuteKey = (stockId: string, kind: TickerKind, dir: 'up' | 'down') => `${stockId}::${kind}::${dir}`;

  const tickerItems = useMemo(
    () => buildTickerItems(displayStocks.filter(s => !s.bollHidden), {
      upThreshold: tickerUpThreshold,
      downThreshold: tickerDownThreshold,
      maxPerStock: tickerMaxPerStock,
      nearMatchPct: pendingNearPct,
      minProfit: tickerMinProfit,
      withTax: taxEnabled,
      // 股息率网格差距的分子：与该股列表/交易弹窗同一口径（选中年份的分红金额）
      dividendOf: (s) => getDividendForYear(s, getSelectedYear(s)) || 0,
    // 长按静音：按「股票 + 类型 + 涨跌方向」过滤（持仓上涨与下跌是两条独立播报）
    }).filter(it => !((tickerMute[tickerMuteKey(it.stockId, it.kind, it.dir)] ?? 0) > Date.now())),
    [displayStocks, tickerUpThreshold, tickerDownThreshold, tickerMaxPerStock, pendingNearPct, tickerMinProfit, taxEnabled, dividendYearRight, tickerMute],
  );

  // 点击「登记日」的日期：浮动展示该股分红明细（与添加股票确认弹窗同一张卡）
  const [regDatePanel, setRegDatePanel] = useState<{ stockId: string; top: number; left: number } | null>(null);
  const regDatePanelRef = useRef<HTMLDivElement | null>(null);
  const regDateOpenedAtRef = useRef(0);
  const openRegDatePanel = (stock: StockEntry, anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    const w = Math.min(420, window.innerWidth - 24);
    const left = Math.min(Math.max(4, rect.right - w), Math.max(4, window.innerWidth - w - 4));
    const top = Math.min(rect.bottom + 6, Math.max(4, window.innerHeight - 300));
    setRegDatePanel({ stockId: stock.id, top, left });
    regDateOpenedAtRef.current = Date.now();
  };
  useEffect(() => {
    if (!regDatePanel) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (Date.now() - regDateOpenedAtRef.current < 300) return;
      const t = e.target as Node;
      if (regDatePanelRef.current?.contains(t)) return;
      setRegDatePanel(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
    };
  }, [regDatePanel]);

  // 长按播报弹出的小面板：选几日内不再展示「该股该类型」的播报（交互参考挂单天数修改弹窗）
  const [tickerMuteMenu, setTickerMuteMenu] = useState<{
    stockId: string; kind: TickerKind; dir: 'up' | 'down'; name: string; top: number; left: number;
  } | null>(null);
  const tickerMutePanelRef = useRef<HTMLDivElement | null>(null);
  const tickerMuteOpenedAtRef = useRef(0);
  const openTickerMuteMenu = (stockId: string, kind: TickerKind, dir: 'up' | 'down', anchor: HTMLElement) => {
    const rect = anchor.getBoundingClientRect();
    const panelW = 196;
    const left = Math.min(Math.max(4, rect.left + rect.width / 2 - panelW / 2), window.innerWidth - panelW - 4);
    const top = Math.min(rect.bottom + 6, Math.max(4, window.innerHeight - 160));
    setTickerMuteMenu({ stockId, kind, dir, name: stocks.find(s => s.id === stockId)?.name || '', top, left });
    tickerMuteOpenedAtRef.current = Date.now();
  };
  const setTickerMuteDays = (days: number) => {
    if (!tickerMuteMenu) return;
    const key = tickerMuteKey(tickerMuteMenu.stockId, tickerMuteMenu.kind, tickerMuteMenu.dir);
    setTickerMute(prev => ({ ...prev, [key]: Date.now() + days * 86_400_000 }));
    setTickerMuteMenu(null);
  };
  const clearTickerMuteForMenu = () => {
    if (!tickerMuteMenu) return;
    const key = tickerMuteKey(tickerMuteMenu.stockId, tickerMuteMenu.kind, tickerMuteMenu.dir);
    setTickerMute(prev => { const next = { ...prev }; delete next[key]; return next; });
    setTickerMuteMenu(null);
  };
  // 点面板外部关闭（触屏用 touchstart，鼠标用 mousedown）
  useEffect(() => {
    if (!tickerMuteMenu) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      // 面板是「按住到点」时打开的，松手时浏览器补发的兼容性 mousedown 会紧随其后，
      // 若不忽略就会把刚打开的面板立刻关掉（表现成"长按没反应"）
      if (Date.now() - tickerMuteOpenedAtRef.current < 400) return;
      const t = e.target as Node;
      if (tickerMutePanelRef.current?.contains(t)) return;
      setTickerMuteMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('touchstart', onDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('touchstart', onDown);
    };
  }, [tickerMuteMenu]);

  // 盈利统计面板 wheel 接管：阻止滚轮在面板内滚动时串扰带动背后的股票大列表/页面。
  // 不用 React onWheel（被动监听 preventDefault 不可靠），改用原生 passive:false 监听，
  // 滚轮落在面板上一律 preventDefault + stopPropagation，并手动滚动面板内部承接滚动的容器。
  const profitBodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = profitBodyRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.target as HTMLElement;
      // 优先滚动"确实可滚动"的面板内容器（如逐日明细，scrollHeight>clientHeight 才算能滚），否则滚动整个面板
      const inner = target.closest('.overflow-y-auto') as HTMLElement | null;
      const scroller = inner && inner !== el && inner.scrollHeight > inner.clientHeight ? inner : el;
      scroller.scrollTop += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [showProfitPanel, bottomBarView]);

  // 请求日志面板展开也一起存（既然用户说请求统计也要记住）
  const getSavedShowLogPanel = (): boolean => {
    try {
      return localStorage.getItem('stock_request_log_panel_open') === '1';
    } catch { return false; }
  };
  const [showLogPanel, setShowLogPanel] = useState(getSavedShowLogPanel);
  useEffect(() => {
    try { localStorage.setItem('stock_request_log_panel_open', showLogPanel ? '1' : '0'); } catch {}
  }, [showLogPanel]);

  // 移动端判定：触屏设备（pointer: coarse）或窄屏（<768px）均视为移动端
  const isMobileLike = () => {
    try {
      return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(max-width: 767px)').matches;
    } catch { return false; }
  };
  const isCoarsePointerNow = () => {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; }
  };
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(isMobileLike);
  const [isCoarsePointer, setIsCoarsePointer] = useState<boolean>(isCoarsePointerNow);
  useEffect(() => {
    const mqCoarse = window.matchMedia('(pointer: coarse)');
    const mqNarrow = window.matchMedia('(max-width: 767px)');
    const onChange = () => {
      setIsMobileViewport(isMobileLike());
      setIsCoarsePointer(isCoarsePointerNow());
    };
    mqCoarse.addEventListener?.('change', onChange);
    mqNarrow.addEventListener?.('change', onChange);
    return () => {
      mqCoarse.removeEventListener?.('change', onChange);
      mqNarrow.removeEventListener?.('change', onChange);
    };
  }, []);

  // 底部栏是 fixed 覆盖层：实时量取它的实际高度，回写到页面底部留白，
  // 这样收起/展开（请求日志面板）时列表区高度都会跟着变化，页面本身始终不滚动。
  const bottomBarRef = useRef<HTMLDivElement | null>(null);
  const [bottomBarH, setBottomBarH] = useState(0);
  useEffect(() => {
    const el = bottomBarRef.current;
    if (!showRequestStats || !el) {
      setBottomBarH(0);
      return;
    }
    const update = () => setBottomBarH(el.getBoundingClientRect().height);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showRequestStats, bottomBarView]);

  // 底栏「盈利统计」按钮的长按：直接打开全屏盈利统计面板（单击仍为展开/收起）。
  // 判定统一走 useLongPress（按钮在手机上同样存在 pointercancel/手势抢占问题）
  const barBtnLongPress = useLongPress(() => { setBottomBarView('profit'); setShowProfitPanel(true); });

  // 底部栏点击空白区域切换展开/收起（交互控件点击不触发）
  const toggleBottomBar = useCallback((e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('button, input, select, a, label')) return;
    if (bottomBarView === 'request') setShowLogPanel(v => !v);
    else setShowProfitPanel(v => !v);
  }, [bottomBarView]);

  // 盈利统计数据源：优先全量流水账；无流水账时回退到页面主 state 的 stockTrades（兼容首次使用未建 IndexedDB）
  const effectiveLedger = useMemo<StockLedgerMap>(() => {
    if (ledgerMap && Object.keys(ledgerMap).length > 0) return ledgerMap;
    const m: StockLedgerMap = {};
    stocks.forEach(s => { m[s.id] = { trades: s.stockTrades || [] }; });
    return m;
  }, [ledgerMap, stocks]);
  const profitStockNames = useMemo(() => Object.fromEntries(stocks.map(s => [s.id, s.name])), [stocks]);
  // 计算所选时间窗口 [startTs, endTs)
  const profitRange = useMemo(() => {
    const now = new Date();
    let end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    let start: Date;
    switch (profitRangeMode) {
      case 'w1': start = new Date(now.getTime() - 7 * 86400000); break;
      case 'w2': start = new Date(now.getTime() - 14 * 86400000); break;
      case 'm1': start = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate()); break;
      case 'm3': start = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate()); break;
      case 'm6': start = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate()); break;
      case 'y1': start = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate()); break;
      case 'custom':
        start = profitCustomStart ? new Date(`${profitCustomStart}T00:00:00`) : new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
        if (profitCustomEnd) end = new Date(`${profitCustomEnd}T23:59:59.999`);
        break;
    }
    return { startTs: start.getTime(), endTs: end.getTime() };
  }, [profitRangeMode, profitCustomStart, profitCustomEnd]);
  const profitResult = useMemo(
    () => calcRealizedPnlForRange(effectiveLedger, profitStockNames, profitRange.startTs, profitRange.endTs, pnlCalcMode, taxEnabled),
    [effectiveLedger, profitStockNames, profitRange, pnlCalcMode, taxEnabled]
  );
  const fmtSignedAmount = (v: number) => `${v >= 0 ? '+' : ''}${v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
  const fmtShortDate = (ts: number) => {
    const d = new Date(ts);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${m}-${day}`;
  };
  const profitRangeLabel = `${fmtShortDate(profitRange.startTs)} ~ ${fmtShortDate(profitRange.endTs)}`;
  // 底栏展示的周期名：预设周期直接显示名字（近一月/近三月…）；
  // 自定义时若正好是某个自然月（本月初 → 本月末），只显示「12月」（跨年时带年份），其余才给完整起止
  const profitRangeTitle = (() => {
    if (profitRangeMode !== 'custom') {
      return PROFIT_RANGE_SEGS.find(seg => seg.key === profitRangeMode)?.label ?? '自定义';
    }
    if (profitCustomStart && profitCustomEnd) {
      const [sy, sm, sd] = profitCustomStart.split('-').map(Number);
      const [ey, em, ed] = profitCustomEnd.split('-').map(Number);
      const lastDay = new Date(ey, em, 0).getDate();
      if (sy === ey && sm === em && sd === 1 && ed === lastDay) {
        return ey === new Date().getFullYear() ? `${em}月` : `${ey}年${em}月`;
      }
    }
    return profitRangeLabel;
  })();

  // 账户汇总：已投入（持仓成本） / 总资金 / 剩余 / 仓位占比（不关联现价）
  const [editingCapital, setEditingCapital] = useState(false);
  const accountSummary = useMemo(() => {
    const nameById = new Map<string, string>(stocks.map(s => [s.id, s.name] as [string, string]));
    let invested = 0;
    for (const key of Object.keys(effectiveLedger)) {
      const entry = effectiveLedger[key];
      if (!entry || !entry.trades) continue;
      // 与列表持仓列同口径（calcPositionView），避免汇总值与逐行加总不一致
      const { shares, cost } = calcPositionView(entry.trades, {
        mode: pnlCalcMode,
        withTax: taxEnabled,
        stockName: nameById.get(key),
      });
      invested += shares * cost;
    }
    const total = stockTotalCapital || 0;
    const remaining = Math.max(0, total - invested);
    const ratio = total > 0 ? (invested / total) * 100 : 0;
    return { invested, total, remaining, ratio };
  }, [effectiveLedger, stockTotalCapital, stocks, pnlCalcMode, taxEnabled]);
  const fmtCapital = (v: number) => v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // 按标题行的真实剩余宽度决定资金概况展示几项（避免用视口断点判断导致有空间却少显示）
  useLayoutEffect(() => {
    const recompute = () => {
      const row = capitalHeaderRowRef.current;
      const measure = capitalMeasureRef.current;
      if (!row || !measure) return;
      const titleW = capitalHeaderTitleRef.current?.offsetWidth ?? 0;
      // 用 scrollWidth：按钮组在被挤压时 offsetWidth 会变小，导致可用宽度被高估（宽→窄时冻结在旧档位）
      const buttonsEl = capitalHeaderButtonsRef.current;
      const buttonsW = buttonsEl ? Math.max(buttonsEl.offsetWidth, buttonsEl.scrollWidth) : 0;
      const rowGap = window.innerWidth >= 768 ? 12 : 8;   // gap-2 md:gap-3
      const titleGap = 12;                                 // 与标题之间的 gap-3
      const available = row.clientWidth - titleW - buttonsW - rowGap * 2 - titleGap;
      const items = Array.from(measure.children) as HTMLElement[];
      // measure 子元素顺序：总资金 / 已投入 / 剩余 / 仓位
      const widths = [items[3], items[2], items[1], items[0]].map(el => el?.offsetWidth ?? 0);
      const gap = 12;
      let used = widths[0];
      let tier = 0;
      for (let i = 1; i < widths.length; i++) {
        const next = used + gap + widths[i];
        if (next > available) break;
        used = next;
        tier = i;
      }
      setCapitalStatsTier(tier);
    };
    recompute();
    const ro = new ResizeObserver(recompute);
    if (capitalHeaderRowRef.current) ro.observe(capitalHeaderRowRef.current);
    window.addEventListener('resize', recompute);
    return () => { ro.disconnect(); window.removeEventListener('resize', recompute); };
  }, [showCapitalStats, stockTotalCapital, accountSummary.invested, accountSummary.remaining, accountSummary.ratio, capitalStatsTier]);

  const toggleProfitDay = (date: string) => {
    setExpandedProfitDays(prev => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date); else next.add(date);
      return next;
    });
  };

  // 逐日明细：一键全部展开/收起
  const allProfitDaysExpanded = profitResult.byDay.length > 0 && profitResult.byDay.every(d => expandedProfitDays.has(d.date));
  const toggleAllProfitDays = () => {
    setExpandedProfitDays(prev => {
      const next = new Set(prev);
      if (allProfitDaysExpanded) {
        profitResult.byDay.forEach(d => next.delete(d.date));
      } else {
        profitResult.byDay.forEach(d => next.add(d.date));
      }
      return next;
    });
  };

  const toggleLogReason = (reason: string) => {
    setExpandedLogReasons(prev => {
      const next = new Set(prev);
      if (next.has(reason)) next.delete(reason); else next.add(reason);
      return next;
    });
  };

  // 请求版本号：每次切换数据源递增，用于取消旧请求
  const fetchVersionRef = useRef(0);

  // BOLL 自动刷新锁：用户主动「取消刷新」后上锁（本地记忆），
  // 之后无论是刷新页面、价格刷新联动还是打开页面自动触发，都不再自动拉 BOLL；
  // 只有用户再次手动点击刷新按钮才解锁并立即刷新。
  const [bollAutoFetchLocked, setBollAutoFetchLocked] = useState<boolean>(() => {
    try { return localStorage.getItem('stock_boll_autofetch_locked') === '1'; } catch { return false; }
  });
  const updateBollLock = useCallback((next: boolean) => {
    setBollAutoFetchLocked(next);
    try { localStorage.setItem('stock_boll_autofetch_locked', next ? '1' : '0'); } catch { /* ignore */ }
  }, []);

  const fetchAllBoll = useCallback(async (
    trigger = '打开股息页自动刷新布林线',
    opts: { manual?: boolean; force?: boolean } = {},
  ) => {
    if (histDate) { showNotice('历史展示模式下不刷新布林线数据'); return; }
    // 手动刷新 = 解锁；自动触发在锁定状态下静默跳过（不打扰用户）
    // 手动刷新 = 解锁；自动触发在锁定状态下降级为「只读缓存」：
    // 仍然把本地缓存（含过期旧数据）铺到列表上，只是不发任何网络请求。
    const cacheOnly = !opts.manual && bollAutoFetchLocked;
    if (opts.manual) {
      if (bollAutoFetchLocked) updateBollLock(false);
    }
    // 价格数据部持权威数据与订阅；这里只做：源切换清场 + 委托批量加载 + 维护刷新态信号。
    // 请求取消/缓存判定/逐个落地/250ms 节流/日志全在 priceBureau.ensureBatch 内完成。
    const currentVersion = ++fetchVersionRef.current;

    if (!cacheOnly) setIsRefreshingBoll(true);

    // 请求顺序严格跟随列表当前顺序（不再强制切「标签」排序）：
    // 顺序由 getOrder 每轮实时读取，用户在拉取过程中改了排序，
    // 剩余待拉取的股票会立即按新顺序从最前面开始补拉。
    // 不在当前列表（被筛选/隐藏页签过滤掉）的股票排在已显示股票之后，保证不漏拉。

    // 不清空旧数据：过期缓存继续展示（单元格用深色底标记），
    // 每只股票拉到新数据后自然覆盖为正常样式，避免"刷新过程中整列空白"

    const { madeRequest, completed } = await priceBureau.ensureBatch(stocks, apiSource, bollAdjust, {
      trigger,
      getOrder: () => {
        const visible = sortedStocksRef.current;
        const seen = new Set(visible.map(s => s.id));
        return [...visible, ...stocks.filter(s => !seen.has(s.id))];
      },
      cancelCheck: () => fetchVersionRef.current !== currentVersion,
      intervalMs: bollRequestInterval,
      force: opts.force,
      cacheOnly,
      onFailureAbort: ({ failures, remaining }) => {
        showNotice(
          remaining > 0
            ? `连续 ${failures} 次请求失败，已停止后续 ${remaining} 只股票的 BOLL 请求`
            : `连续 ${failures} 次请求失败，本轮 BOLL 请求已中止`,
        );
      },
    });

    // 被取消（或已被更新的批次接管）：直接退出，刷新态由取消动作/新批次负责，避免误清
    if (fetchVersionRef.current !== currentVersion) return;

    // 手动刷新但全部命中缓存（本交易日收盘后已拉取过）：不重复请求，弹窗告知并允许强制刷新
    if (!madeRequest && opts.manual && !opts.force) {
      const timestamps = getBollCacheTimestamps(stocks, bollAdjust, apiSource);
      const lastFetchAt = timestamps.length > 0 ? Math.max(...timestamps) : getBollFullFetchTime(apiSource);
      if (lastFetchAt) {
        setBollRefreshNoop({ kind: 'noop', lastFetchAt, nextAt: getCacheExpiryPoint(lastFetchAt).getTime() });
      }
      setIsRefreshingBoll(false);
      return;
    }

    // 全量（批量）刷新完成：仅在"整批完整成功"（未取消、未熔断、无失败）时更新"全量刷新时间戳"。
    // 之前只要发过请求就落时间，导致中途被限流/取消时也显示"全量刷新成功"，与缓存实际情况不符。
    if (madeRequest && completed) {
      setBollFullFetchTime(apiSource);
    }

    setIsRefreshingBoll(false);
  }, [stocks, bollAdjust, apiSource, sortMode, onSortModeChange, histDate, bollRequestInterval, showNotice, bollAutoFetchLocked, updateBollLock]);

  // 取消当前批量刷新：递增版本号后，ensureBatch 在下一个检查点起不再发出任何后续请求
  // 同时上「自动刷新锁」，此后自动/联动触发的 BOLL 拉取都会被跳过，直到手动再点刷新
  const cancelBollRefresh = useCallback(() => {
    fetchVersionRef.current += 1;
    setIsRefreshingBoll(false);
    updateBollLock(true);
    showNotice('已取消后续 BOLL 请求，自动刷新已锁定；再次点击刷新按钮可解锁');
  }, [showNotice, updateBollLock]);

  // 防止 StrictMode 双重调用：标志在 effect 层设置，与 fetchAllBoll 内部守卫无关
  const didAutoRefreshBollRef = useRef(false);
  useEffect(() => {
    if (didAutoRefreshBollRef.current) return;
    didAutoRefreshBollRef.current = true;
    fetchAllBoll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 除权除息检测：缓存"昨收"与行情昨收不一致时弹窗询问是否强制刷新（复用「无需刷新」弹窗）
  useEffect(() => {
    setBollDivergenceHandler(info => {
      const s = stocks.find(x => x.code === info.code);
      setBollRefreshNoop({
        kind: 'divergence',
        code: info.code,
        stockName: s?.name ?? info.code,
        cachedPrevClose: info.cachedPrevClose,
        quotePrevClose: info.quotePrevClose,
      });
    });
    return () => setBollDivergenceHandler(null);
  }, [stocks]);

  // 打开股息页时，自动刷新一次所有股价（组件每次挂载只执行一次）
  const didAutoRefreshPricesRef = useRef(false);
  useEffect(() => {
    if (didAutoRefreshPricesRef.current) return;
    didAutoRefreshPricesRef.current = true;
    handleRefreshAll(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 每30秒触发一次重渲染，让"刚刚/x分钟前"等相对时间自动更新（不发网络请求）
  const [, setNowTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setNowTick(t => t + 1), 30000);
    return () => clearInterval(timer);
  }, []);

  // 列表页价格弹窗：点击外部关闭
  useEffect(() => {
    if (!priceInfoPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      if (priceInfoRef.current && !priceInfoRef.current.contains(e.target as Node) &&
          priceInfoBtnRef.current && !priceInfoBtnRef.current.contains(e.target as Node)) {
        priceInfoHoveredRef.current = false;
        priceInfoActiveIdRef.current = undefined;
        setPriceInfoPinned(false);
        setPriceInfoStock(null);
        setPriceInfoData(null);
        setPriceInfoLoading(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [priceInfoPinned]);

  // 列表页持仓浮窗：点击外部关闭
  useEffect(() => {
    if (!positionInfoPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      if (positionInfoRef.current && !positionInfoRef.current.contains(e.target as Node) &&
          positionInfoBtnRef.current && !positionInfoBtnRef.current.contains(e.target as Node)) {
        positionInfoHoveredRef.current = false;
        positionInfoActiveIdRef.current = undefined;
        setPositionInfoPinned(false);
        setPositionInfoStock(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [positionInfoPinned]);

  // 列表页股息率浮窗：点击外部关闭。
  // 点击其他「股息率」单元格不算外部——由单元格 click 处理器直接复用弹窗切换数据，
  // 否则 mousedown 会先关闭、click 再重新打开，视觉上就成了「消失再出现」。
  useEffect(() => {
    if (!divRateInfoPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-divrate-cell]')) return;
      if (divRateInfoRef.current && !divRateInfoRef.current.contains(e.target as Node) &&
          divRateInfoBtnRef.current && !divRateInfoBtnRef.current.contains(e.target as Node)) {
        closeDivRateInfo();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [divRateInfoPinned]);

  // 列表页行情状态浮窗：点击外部关闭
  useEffect(() => {
    if (!mktInfoPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      if (mktInfoRef.current && !mktInfoRef.current.contains(e.target as Node) &&
          mktInfoBtnRef.current && !mktInfoBtnRef.current.contains(e.target as Node)) {
        mktInfoHoveredRef.current = false;
        mktInfoActiveIdRef.current = undefined;
        setMktInfoPinned(false);
        setMktInfoStock(null);
        resetMktSel();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [mktInfoPinned]);

  // 支撑/压力位弹窗固定模式：点击弹窗外部关闭
  useEffect(() => {
    if (!srTooltipPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      if (srTooltipRef.current && !srTooltipRef.current.contains(e.target as Node) &&
          srBtnRef.current && !srBtnRef.current.contains(e.target as Node)) {
        setSrTooltipPinned(false);
        setSrPreviewText(null);
        setSrPreviewRows(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [srTooltipPinned]);

  // 列表页支撑/压力位弹窗：点击外部关闭
  useEffect(() => {
    if (!listSrTooltipPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      if (listSrTooltipRef.current && !listSrTooltipRef.current.contains(e.target as Node) &&
          listSrBtnRef.current && !listSrBtnRef.current.contains(e.target as Node)) {
        setListSrTooltipPinned(false);
        setListSrPreviewText(null);
        setListSrPreviewRows(null);
        setListSrStock(null);
        setListSrPricePickTo(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [listSrTooltipPinned]);

  // 支撑/压力位弹窗跟随主弹窗移动
  useEffect(() => {
    if (!srPreviewText) return;
    const { w, h } = srTooltipMeasuredSize.current;
    if (!w || !h) return;
    const gap = 24;
    const popupLeft = ratesPopupPos.left;
    const popupTop = ratesPopupPos.top;
    let calcLeft = popupLeft - w - gap;
    const mainPopupHeight = ratesPopupRef.current?.offsetHeight || 0;
    let calcTop = popupTop + (mainPopupHeight - h) / 2;
    if (calcLeft < 10) {
      calcLeft = popupLeft + 340 + gap;
      // 浏览器宽度不足以同时展示时，居中显示
      if (calcLeft + w > window.innerWidth - 10) {
        calcLeft = (window.innerWidth - w) / 2;
      }
    }
    if (calcTop + h > window.innerHeight - 10) {
      calcTop = window.innerHeight - h - 10;
    }
    if (calcTop < 10) {
      calcTop = 10;
    }
    setSrTooltipOffset(calcLeft);
    setSrTooltipAbove(calcTop);
  }, [ratesPopupPos, srPreviewText]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // 列表最大宽度拖拽：拖动表格卡片右边缘实时调整宽度，松手后写回"列表最大宽度"设置
  const tableCardRef = useRef<HTMLDivElement>(null);
  const resizeStartRef = useRef<{ x: number; width: number } | null>(null);
  const [resizingWidth, setResizingWidth] = useState<number | null>(null);
  const effectiveMaxWidth = resizingWidth ?? maxWidth;

  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = tableCardRef.current;
    if (!el) return;
    e.preventDefault();
    resizeStartRef.current = { x: e.clientX, width: el.getBoundingClientRect().width };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = resizeStartRef.current;
    if (!start) return;
    // 列表居中：右边缘移动 1px 对应宽度变化 2px，保证边缘始终跟随光标
    const next = start.width + (e.clientX - start.x) * 2;
    const maxW = Math.max(320, window.innerWidth - 24);
    setResizingWidth(Math.round(Math.min(Math.max(next, 320), maxW)));
  };

  const handleResizeEnd = () => {
    const width = resizingWidth;
    resizeStartRef.current = null;
    setResizingWidth(null);
    if (width != null) onMaxWidthChange?.(width);
  };

  const availableTags = useMemo(() => {
    const tags = new Set<string>();
    stocks.forEach(s => { if (s.tag && s.tag.trim()) tags.add(s.tag.trim()); });
    return Array.from(tags).sort();
  }, [stocks]);

  // 标签列长按：切到标签排序并定位到该股所在标签组。统一走 useLongPress（延长等待，避开单击编辑）
  const tagLongPress = useLongPress<StockEntry>((stock) => {
    if (sortMode !== 'tag') onSortModeChange?.('tag');
    // 无论是否已在标签排序，都强制刷新冻结签名，确保真的按标签重排一次
    setSortNonce(n => n + 1);
    // 排序切换后等列表重排完成，再把「该标签组的第一只股票」贴到内容区首行
    window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>(`[data-stock-row="${stock.id}"]`);
      if (!row) return;
      const tagKey = stock.tag || '';
      // 同标签分组的第一行：长按组内任意一只都定位到组首
      const groupHead = Array.from(row.parentElement?.children ?? []).find(
        el => (el as HTMLElement).dataset?.stockTag === tagKey,
      ) as HTMLElement | undefined;
      const target = groupHead ?? row;
      // 找到最近的可滚动容器，按容器顶部对齐计算目标 scrollTop
      let scroller = target.parentElement;
      while (scroller && scroller !== document.body) {
        const oy = getComputedStyle(scroller).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && scroller.scrollHeight > scroller.clientHeight) break;
        scroller = scroller.parentElement;
      }
      if (scroller && scroller !== document.body) {
        const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
        // 顶部有 sticky 表头，对齐时要让出表头高度，否则组首会被表头盖住
        const headH = scroller.querySelector<HTMLElement>('thead')?.offsetHeight ?? 0;
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        // 优先把组首顶到内容区首行；下方剩余空间不足时会被 clamp 到最底部（即例外情形）
        scroller.scrollTo({ top: Math.min(Math.max(0, top - headH), maxScroll), behavior: 'smooth' });
      } else {
        target.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
    }, 80);
  }, { delay: 350 });

  // 长按触发后吞掉随后的 click，避免同时弹出标签编辑浮窗
  const handleTagClick = (e: React.MouseEvent, id: string) => {
    if (tagLongPress.swallowClick()) {
      e.stopPropagation();
      return;
    }
    handleEditTagClick(e, id);
  };

  const handleEditTagClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const width = 288;
    let left = rect.left;
    let top = rect.bottom + 8;
    
    if (left < 10) left = 10;
    if (left + width > window.innerWidth) left = window.innerWidth - width - 10;
    
    const bubbleHeight = 280;
    if (top + bubbleHeight > window.innerHeight) {
      top = rect.top - bubbleHeight - 8;
    }
    setEditTagState({ id, top, left });
  };

  const handleTagColorChange = (tag: string, colorKey: string) => {
    const newColors = { ...tagColors, [tag]: colorKey };
    onTagColorsChange?.(newColors);
  };

  useEffect(() => {
    safeSetItem('stock_dividend_stocks', JSON.stringify(stocks));
  }, [stocks]);

  const getFullCode = (inputCode: string): string => {
    const code = inputCode.trim().toUpperCase();
    if (code.includes('.SH') || code.includes('.SZ')) {
      return code;
    }
    const numCode = parseInt(code, 10);
    if (isNaN(numCode)) return code;
    if (numCode >= 600000) return `${code}.SH`;
    if (numCode >= 1 && numCode <= 4999) return `${code}.SZ`;
    if (numCode >= 300000 && numCode <= 399999) return `${code}.SZ`;
    if (numCode >= 688000 && numCode <= 699999) return `${code}.SH`;
    if (numCode >= 430000 && numCode <= 439999) return `${code}.SZ`;
    return `${code}.SH`;
  };

  const getDisplayCode = (fullCode: string): string => {
    return fullCode.replace('.SH', '').replace('.SZ', '');
  };

  const handleRefreshPrice = useCallback(async (id: string) => {
    if (histDate) { showNotice('历史展示模式下不刷新实时股价'); return; }
    const stock = stocks.find(s => s.id === id);
    if (!stock) return;

    setIsRefreshing(prev => new Set(prev).add(id));
    setRefreshFailed(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    try {
      const ok = await priceBureau.refreshRealtimeSingle(stock.code, '点击行内重试');
      const q = priceBureau.getRealtime(stock.code);
      if (ok && q && q.price > 0) {
        const year = getSelectedYear(stock);
        const dividend = getDividendForYear(stock, year);
        const dividendRate = q.price > 0 ? (dividend / q.price) * 100 : 0;
        onStocksChange(stocks.map(s =>
          s.id === id ? {
            ...s,
            price: q.price,
            changePercent: q.changePercent,
            high: q.high,
            low: q.low,
            open: q.open,
            volume: q.volume,
            priceUpdatedAt: Date.now(),
            dividendRate2025: dividendRate,
          } : s
        ));
      } else {
        setRefreshFailed(prev => new Set(prev).add(id));
      }
    } catch {
      setRefreshFailed(prev => new Set(prev).add(id));
    } finally {
      setIsRefreshing(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, [stocks, onStocksChange, histDate]);

  const handleRefreshAll = useCallback(async (skipFresh = false) => {
    if (histDate) { showNotice('历史展示模式下不刷新实时股价'); return; }
    const marketClosed = !isTradingHours();
    // 休市时股价已是当日/最近收盘价，手动刷新也视为无需请求（除非缓存已过期）
    const effectiveSkip = skipFresh || marketClosed;
    const staleCount = effectiveSkip
      ? stocks.filter(s => !isStockPriceFresh(s.priceUpdatedAt)).length
      : stocks.length;
    // 计算缓存时间信息用于日志
    const priceTimestamps = stocks.map(s => s.priceUpdatedAt).filter((t): t is number => t !== null && t !== undefined);
    let cacheInfoStr = '';
    const now = Date.now();
    if (priceTimestamps.length > 0) {
      const minTs = Math.min(...priceTimestamps);
      const isTrading = isTradingHours();
      const expiryTime = isTrading ? minTs + getDynamicCacheTTL() : now + getDynamicCacheTTL();
      cacheInfoStr = `（缓存时间：${formatCacheTime(minTs)}，有效期至：${formatCacheTime(expiryTime)}）`;
    }
    let refreshReason: string;
    if (skipFresh) {
      refreshReason = staleCount === 0
        ? `打开股息页自动刷新股价：${stocks.length} 只股票缓存均未过期，无需请求${cacheInfoStr}`
        : `打开股息页自动刷新股价：${staleCount}/${stocks.length} 只已过期，1 条批量请求（${staleCount} 只）${cacheInfoStr}`;
    } else if (marketClosed) {
      refreshReason = staleCount === 0
        ? `点击「价格」列头刷新（休市）：${stocks.length} 只股票缓存均未过期，无需请求${cacheInfoStr}`
        : `点击「价格」列头刷新（休市）：${staleCount}/${stocks.length} 只已过期，1 条批量请求（${staleCount} 只）${cacheInfoStr}`;
    } else {
      refreshReason = `点击「价格」列头刷新：${stocks.length} 只股票 · 1 条批量请求`;
    }
    const batchTime = Date.now(); // 同批次共用的触发时间，作为本批所有股票的过期起点
    setIsRefreshing(new Set(stocks.map(s => s.id)));
    setRefreshFailed(new Set());
    try {
      const updatedStocks = [...stocks];
      const failedIds = new Set<string>();
      let changed = false;
      let skippedCount = 0;
      // 第一遍：过滤出确实需要刷新的股票（其余命中新鲜缓存，保留原拉取时间）
      const toRefresh: { idx: number; stock: StockEntry }[] = [];
      for (let i = 0; i < updatedStocks.length; i++) {
        const stock = updatedStocks[i];
        if (effectiveSkip && isStockPriceFresh(stock.priceUpdatedAt)) {
          skippedCount++;
          continue;
        }
        toRefresh.push({ idx: i, stock });
      }
      if (toRefresh.length > 0) {
        const applyResult = (idx: number, r: { price: number; changePercent: number; high: number; low: number; open: number; volume: number }): void => {
          const year = getSelectedYear(updatedStocks[idx]);
          const dividend = getDividendForYear(updatedStocks[idx], year);
          const dividendRate = r.price > 0 ? (dividend / r.price) * 100 : 0;
          updatedStocks[idx] = {
            ...updatedStocks[idx],
            price: r.price,
            changePercent: r.changePercent,
            high: r.high,
            low: r.low,
            open: r.open,
            volume: r.volume,
            priceUpdatedAt: batchTime,
            dividendRate2025: dividendRate,
          };
        };
        // 主路径：N 只 → 1 条批量请求（统一走价格数据部，实时行情由 priceBureau 自持）
        await priceBureau.refreshRealtime(
          toRefresh.map(t => ({ id: t.stock.id, code: t.stock.code })),
          refreshReason,
        );
        const missing: { idx: number; stock: StockEntry }[] = [];
        for (const { idx, stock } of toRefresh) {
          const q = priceBureau.getRealtime(stock.code);
          if (q && q.price > 0) {
            applyResult(idx, q);
            changed = true;
          } else {
            missing.push({ idx, stock });
          }
        }
        // 兜底：批量响应中缺失的少量个股，逐只单点重试
        for (const { idx, stock } of missing) {
          const ok = await priceBureau.refreshRealtimeSingle(stock.code);
          const q = priceBureau.getRealtime(stock.code);
          if (ok && q && q.price > 0) {
            applyResult(idx, q);
            changed = true;
          } else {
            failedIds.add(stock.id);
          }
        }
      }
      if (skippedCount > 0) {
        showNotice(skippedCount >= stocks.length
          ? (marketClosed
              ? '休市期间，行情已是最新，无需刷新'
              : '全部股价已是最新，无需刷新')
          : `已跳过 ${skippedCount} 只仍新鲜的股票，刷新其余 ${stocks.length - skippedCount} 只`);
      }
      if (changed) {
        onStocksChange(updatedStocks);
      }
      if (failedIds.size > 0) {
        setRefreshFailed(failedIds);
      }
    } catch {
      setRefreshFailed(new Set(stocks.map(s => s.id)));
    } finally {
      setIsRefreshing(new Set());
    }
  }, [stocks, onStocksChange, histDate]);

  // ---- 长按刷新按钮进入"自动刷新" ----
  // 自动刷新：仅盘中（isTradingHours 命中交易时段）每 interval 秒刷新一次；
  // 收盘/未开盘/午休时段直接停止。自动模式下按钮图标持续旋转并显示主题色，区别于手动加载。
  const [autoRefreshOn, setAutoRefreshOn] = useState(false);
  const autoTimer = useRef<number | null>(null);     // 自动刷新 interval
  const autoInFlight = useRef(false);                // 防止自动刷新 tick 之间/与手动并发
  const refreshAllRef = useRef(handleRefreshAll);    // 始终持有最新的 handleRefreshAll
  refreshAllRef.current = handleRefreshAll;

  // 自动刷新主循环：autoRefreshOn 时启动，非盘中停止；
  // 页面不在前台（后台标签页/浏览器切走）时跳过刷新，切回前台立即补一次。
  // 依赖 autoRefreshInterval：运行中修改间隔会重建定时器以新节奏计时。
  const autoWasOn = useRef(false);
  useEffect(() => {
    const justEnabled = autoRefreshOn && !autoWasOn.current;
    autoWasOn.current = autoRefreshOn;
    if (!autoRefreshOn) return;
    const tick = () => {
      // 页面不处于前台则不自动刷新（浏览器后台的 setInterval 仅被限流、不会停）
      if (document.visibilityState !== 'visible') return;
      if (!isTradingHours()) {
        setAutoRefreshOn(false); // 收盘 / 未开盘 / 午休 → 自动刷新直接停止
        return;
      }
      if (autoInFlight.current) return; // 上一轮还没结束，跳过本次
      autoInFlight.current = true;
      refreshAllRef.current(false).finally(() => { autoInFlight.current = false; });
    };
    if (justEnabled) tick(); // 仅进入自动模式时立即刷新一次；改间隔只重置计时，不额外补刷
    const intervalMs = Math.max(autoRefreshInterval || 60, 5) * 1000;
    autoTimer.current = window.setInterval(tick, intervalMs);
    // 从后台切回前台时，立即刷新一次（追平后台欠下的刷新）
    const onVisibility = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (autoTimer.current) { clearInterval(autoTimer.current); autoTimer.current = null; }
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [autoRefreshOn, autoRefreshInterval]);

  // 进入历史展示模式时停止自动刷新（历史模式下不请求实时数据）
  useEffect(() => {
    if (histDate) setAutoRefreshOn(false);
  }, [histDate]);

  // 长按进入自动刷新：热区是整个「价格/涨跌幅」表头单元格（含时间文字与刷新按钮）
  // 判定统一走 useLongPress（不依赖 pointerleave/pointercancel，移动端更稳）
  const autoHold = useLongPress(() => setAutoRefreshOn(true), {
    enabled: () => !autoRefreshOn, // 自动模式下左键为取消，不进长按
  });
  // 长按已触发时，吞掉松手后的这次 click，避免误触发单元格内的点击（切历史日/取消自动刷新）
  const guardAutoHoldClick = (e: React.MouseEvent) => {
    if (!autoHold.swallowClick()) return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  // 批量获取所有股票的年度分红（逐只走同花顺 F10，含中期分红，数据完整）
  // 说明：同花顺无「一条请求拉全部」的可用批量接口（数据中心 ajax 有反爬），
  // 但允许小并发；这里用 4 路并发 + 120ms 启动间隔，50 只约 3~5 秒完成。
  // 东财批量接口（fetchBatchYearlyDividends）已停用：个别股票会漏中期分红，见 dividendService 文件头。
  const handleFetchAllDividends = useCallback(async () => {
    if (isFetchingDividends || stocks.length === 0) return;
    const logCtx = requestLogService.beginBatch(
      `点击「分红」列头刷新：${stocks.length} 只股票 · ${stocks.length} 条分红请求 + 1 条净利润请求 + 1 条股本请求`
    );
    setIsFetchingDividends(true);

    // 小并发池：固定 4 路，按原顺序回填结果
    // 熔断：连续 3 次请求失败（同花顺+东财均失败）即停止，避免被反爬/限流后仍把剩余股票逐只撞一遍
    const CONCURRENCY = 4;
    const MAX_CONSECUTIVE_FAILURES = 3;
    const results: YearlyDividends[] = new Array(stocks.length);
    let cursor = 0;
    let consecutiveFailures = 0;
    let aborted = false;
    const worker = async () => {
      for (;;) {
        if (aborted) return;
        const index = cursor++;
        if (index >= stocks.length) return;
        const result = await fetchYearlyDividends(stocks[index].code, logCtx);
        results[index] = result;
        if (result?.error) {
          consecutiveFailures++;
          if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) aborted = true;
        } else {
          consecutiveFailures = 0;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, stocks.length) }, () => worker())
    );

    // 触发熔断：不再继续后续流程（避免把未拉到的股票以"无数据"混入差异弹窗）
    if (aborted) {
      const remaining = results.filter(r => !r).length;
      showNotice(
        remaining > 0
          ? `连续 ${MAX_CONSECUTIVE_FAILURES} 次分红请求失败，已停止后续 ${remaining} 只股票的请求`
          : `连续 ${MAX_CONSECUTIVE_FAILURES} 次分红请求失败，本轮分红请求已中止`,
      );
      setIsFetchingDividends(false);
      return;
    }

    // 全部失败才提示网络异常；个别失败仍在差异弹窗里按股票展示
    if (results.every(r => r?.error)) {
      showNotice('分红数据查询失败，请检查网络环境。');
      setIsFetchingDividends(false);
      return;
    }

    // 归母净利润：全部股票 × 全部已拉到的分红年份，合并为 1 条东财业绩报表批量请求
    let netProfitByCode: Record<string, Record<number, number>> = {};
    if (results.some(r => r?.found)) {
      const years = new Set<number>();
      for (const r of results) {
        if (!r?.found) continue;
        for (const y of Object.keys(r.dividendByYear)) years.add(Number(y));
      }
      if (years.size > 0) {
        try {
          netProfitByCode = await fetchParentNetProfitBatch(stocks.map(s => s.code), Array.from(years), logCtx);
        } catch {
          // 净利润获取失败不影响分红主流程，该项留空
        }
      }
    }

    // 历年总股本：全部股票 1 条东财批量请求（按当期股本算分红总额，避免早年股本变化导致支付率虚高）
    let sharesByCode: Record<string, Record<string, number>> = {};
    if (results.some(r => r?.found)) {
      try {
        sharesByCode = await fetchTotalSharesByPeriod(stocks.map(s => s.code), logCtx);
      } catch {
        // 股本获取失败时回退用页面当前总股本
      }
    }

    const entries: DividendDiffEntry[] = [];
    const selected = new Set<string>();
    stocks.forEach((stock, i) => {
      const result = results[i];
      // 提取最近一次股权登记日
      const futureRegDate = result?.records
        ?.filter(r => r.registerDate)
        .map(r => r.registerDate!)
        .sort()
        .reverse()[0];
      entries.push({
        stockId: stock.id,
        code: getDisplayCode(stock.code),
        name: stock.name,
        current2024: getDividendForYear(stock, dividendYearLeft),
        current2025: getDividendForYear(stock, dividendYearRight),
        fetched2024: result?.found ? (result.dividendByYear[2024] ?? null) : null,
        fetched2025: result?.found ? (result.dividendByYear[2025] ?? null) : null,
        fetchedDividendByYear: result?.found ? result.dividendByYear : stock.dividendByYear || {},
        dividendTotalByYear: result?.found
          ? calcDividendTotalByYear(result.records, sharesByCode[bareCode(stock.code)], result.totalShares)
          : undefined,
        parentNetProfitByYear: netProfitByCode[bareCode(stock.code)],
        hasData: !!result?.found,
        error: result?.error,
        records: result?.records || [],
        registerDate: futureRegDate,
      });
      // 默认全部勾选所有有数据的股票
      if (result?.found && !result.error) selected.add(stock.id);
    });
    setDividendDiff(entries);
    setSelectedDividendIds(selected);
    setIsFetchingDividends(false);
  }, [stocks, isFetchingDividends]);

  // 单只股票拉取年度分红（同花顺 F10 单只查询，含中期分红）
  const handleFetchSingleDividend = useCallback(async (stock: StockEntry) => {
    if (isFetchingSingleDividend) return;
    const logCtx = requestLogService.beginBatch(
      `小眼睛详情页刷新 ${stock.name}(${getDisplayCode(stock.code)})：1 只股票 · 1 条分红请求 + 1 条净利润请求 + 1 条股本请求`
    );
    setIsFetchingSingleDividend(stock.id);
    const result = await fetchYearlyDividends(stock.code, logCtx);
    const fetchedByYear = result.found ? result.dividendByYear : {};
    // 归母净利润：同样走东财批量接口（这里只有 1 只 → 1 条请求）
    let parentNetProfitByYear: Record<number, number> | undefined;
    if (result.found && Object.keys(fetchedByYear).length > 0) {
      try {
        parentNetProfitByYear = (await fetchParentNetProfitBatch(
          [stock.code], Object.keys(fetchedByYear).map(Number), logCtx
        ))[bareCode(stock.code)];
      } catch {
        // 净利润获取失败不影响分红主流程
      }
    }
    // 历年总股本（按当期股本算分红总额），失败则回退到页面当前总股本
    let sharesByDate: Record<string, number> | undefined;
    if (result.found) {
      try {
        sharesByDate = (await fetchTotalSharesByPeriod([stock.code], logCtx))[bareCode(stock.code)];
      } catch {
        // 股本获取失败不影响分红主流程
      }
    }
    // 提取最近一次股权登记日
    const futureRegDate = result.records
      ?.filter(r => r.registerDate)
      .map(r => r.registerDate!)
      .sort()
      .reverse()[0];
    const entry: DividendDiffEntry = {
      stockId: stock.id,
      code: getDisplayCode(stock.code),
      name: stock.name,
      current2024: getDividendForYear(stock, dividendYearLeft),
      current2025: getDividendForYear(stock, dividendYearRight),
      fetched2024: result.found ? (result.dividendByYear[2024] ?? null) : null,
      fetched2025: result.found ? (result.dividendByYear[2025] ?? null) : null,
      fetchedDividendByYear: result.found ? result.dividendByYear : stock.dividendByYear || {},
      dividendTotalByYear: result.found
        ? calcDividendTotalByYear(result.records, sharesByDate, result.totalShares)
        : undefined,
      parentNetProfitByYear,
      hasData: result.found,
      error: result.error,
      records: result.records || [],
      registerDate: futureRegDate,
    };
    setDividendDiff([entry]);
    setSelectedDividendIds(result.found && !result.error ? new Set([stock.id]) : new Set());
    setIsFetchingSingleDividend(null);
  }, [isFetchingSingleDividend, dividendYearLeft, dividendYearRight]);

  // 导出内置分红数据（临时功能，用于填充 createDefaultStocks）
  const handleExportDefaultData = useCallback(() => {
    const lines = stocks.map(s => {
      const years = Object.entries(s.dividendByYear || {})
        .sort(([a], [b]) => Number(b) - Number(a))
        .map(([y, v]) => `${y}: ${Number(v).toFixed(4)}`)
        .join(', ');
      return `  { code: '${s.code}', name: '${s.name}', dividendByYear: { ${years} } }`;
    });
    const code = `const stockData = [\n${lines.join(',\n')}\n];`;
    navigator.clipboard.writeText(code).then(() => {
      showNotice('内置分红数据已复制到剪贴板，请粘贴给开发者');
    });
  }, [stocks]);

  const toggleDividendRow = (id: string) => {
    setSelectedDividendIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAllDividends = () => {
    if (!dividendDiff) return;
    const selectable = dividendDiff.filter(e => e.hasData && !e.error);
    const allSelected = selectable.length > 0 && selectable.every(e => selectedDividendIds.has(e.stockId));
    setSelectedDividendIds(allSelected ? new Set() : new Set(selectable.map(e => e.stockId)));
  };

  const handleApplyDividends = () => {
    if (!dividendDiff) return;
    const updatedStocks = stocks.map(stock => {
      const entry = dividendDiff.find(e => e.stockId === stock.id);
      if (!entry || !selectedDividendIds.has(stock.id) || !entry.hasData) return stock;
      const dividendByYear = Object.keys(entry.fetchedDividendByYear).length > 0
        ? entry.fetchedDividendByYear
        : (stock.dividendByYear || {});
      const selectedYear = getSelectedYear(stock);
      const selectedDividend = dividendByYear[selectedYear] ?? 0;
      const dividendRate2025 = stock.price > 0 ? (selectedDividend / stock.price) * 100 : 0;
      // 从 records 中提取最近一次股权登记日
      const futureRegDate = entry.records
        ?.filter(r => r.registerDate)
        .map(r => r.registerDate!)
        .sort()
        .reverse()[0];
      return {
        ...stock,
        dividendByYear,
        // 三项派生数据随分红一起落库（可随云端同步）：
        // 现金分红总额（每股派息 × 总股本估算）、归母净利润（东财年报，元）；
        // 股利支付率 = 现金分红总额 / 归母净利润，使用时由这两项算出，不单独存。
        dividendTotalByYear: entry.dividendTotalByYear ?? stock.dividendTotalByYear,
        parentNetProfitByYear: entry.parentNetProfitByYear ?? stock.parentNetProfitByYear,
        dividendRate2025,
        registerDate: futureRegDate || stock.registerDate,
      };
    });
    onStocksChange(updatedStocks);
    setDividendDiff(null);
    setSelectedDividendIds(new Set());
  };

  // ============ 交易记录列（持仓大列内子列4） ============
  // 每只股票最多保留的已成交记录条数，控制 Gist 上传/下载负载；挂单不设上限
  const MAX_FILLED_TRADES = 20;
  // 超出上限的已成交记录压缩为两条只读合并汇总（买入最底、卖出倒数第二），不计入上限；用金额精确延续成本链
  const compactFilledTrades = (trades: StockTrade[]): StockTrade[] => {
    const ordinary = trades.filter(t => t.status === 'filled' && !t.isMerged);
    const excess = ordinary.length - MAX_FILLED_TRADES;
    if (excess <= 0) return trades;
    const sorted = [...ordinary].sort((a, b) => (a.filledAt || a.createdAt) - (b.filledAt || b.createdAt));
    const fold = sorted.slice(0, excess);
    const keepIds = new Set(sorted.slice(excess).map(t => t.id));
    // 汇总被折叠段：按方向累加总股数/总金额
    let buyShares = 0, buyAmt = 0, sellShares = 0, sellAmt = 0;
    for (const t of fold) {
      if (t.side === 'buy') { buyShares += t.shares; buyAmt += t.price * t.shares; }
      else { sellShares += t.shares; sellAmt += t.price * t.shares; }
    }
    const kept = trades.filter(t => t.status !== 'filled' || t.isMerged || keepIds.has(t.id));
    const existingBuy = kept.find(t => t.isMerged && t.side === 'buy');
    const existingSell = kept.find(t => t.isMerged && t.side === 'sell');
    const globalMin = trades.length ? Math.min(...trades.map(t => t.createdAt)) : Date.now();
    const res = kept.filter(t => !t.isMerged); // 撤销旧合并，下方按当前汇总重建
    // 买入合并：最底（createdAt 最小）
    const newBuyShares = (existingBuy ? existingBuy.shares : 0) + buyShares;
    const newBuyAmt = (existingBuy ? existingBuy.amount || 0 : 0) + buyAmt;
    if (newBuyShares > 0) {
      res.push({
        id: existingBuy?.id || `merged-buy-${globalMin}`, side: 'buy', price: newBuyAmt / newBuyShares,
        shares: newBuyShares, status: 'filled', createdAt: globalMin - 2,
        filledAt: existingBuy?.filledAt ?? fold[0]?.filledAt, isMerged: true,
        amount: newBuyAmt, note: existingBuy?.note ?? '合并买入',
      });
    }
    // 卖出合并：倒数第二（createdAt 略大于买入合并）
    const newSellShares = (existingSell ? existingSell.shares : 0) + sellShares;
    const newSellAmt = (existingSell ? existingSell.amount || 0 : 0) + sellAmt;
    if (newSellShares > 0) {
      res.push({
        id: existingSell?.id || `merged-sell-${globalMin}`, side: 'sell', price: newSellAmt / newSellShares,
        shares: newSellShares, status: 'filled', createdAt: globalMin - 1,
        filledAt: existingSell?.filledAt ?? fold[fold.length - 1]?.filledAt, isMerged: true,
        amount: newSellAmt, note: existingSell?.note ?? '合并卖出',
      });
    }
    return res;
  };
  const getTrades = (stock: StockEntry): StockTrade[] => stock.stockTrades || [];

  // 持仓视图 SSOT：列表持仓列、持仓详情浮窗、交易弹窗都从这里取值，避免同一概念多套算法
  const getPositionView = (stock: StockEntry) =>
    calcPositionView(getTrades(stock), { mode: pnlCalcMode, withTax: taxEnabled, stockName: stock.name });

  // 交易浮窗状态
  const [tradeInfoStock, setTradeInfoStock] = useState<StockEntry | null>(null);
  const [tradeInfoPos, setTradeInfoPos] = useState<{ top: number, left: number }>({ top: 0, left: 0 });
  const [tradeInfoPinned, setTradeInfoPinned] = useState(false);
  const [tradeInfoSettled, setTradeInfoSettled] = useState(false);
  const tradeSettledOnceRef = useRef(false);
  const tradeInfoBtnRef = useRef<HTMLTableCellElement | null>(null);
  const tradeInfoRef = useRef<HTMLDivElement | null>(null);

  // 交易列简易浮窗（仅鼠标移入展示最新一笔成交/挂单；点击由交易弹窗接管，两者只能同时展示一个）
  const [tradeSimpleStock, setTradeSimpleStock] = useState<StockEntry | null>(null);
  const [tradeSimplePos, setTradeSimplePos] = useState<{ top: number, left: number }>({ top: 0, left: 0 });
  const tradeSimpleBtnRef = useRef<HTMLElement | null>(null);
  const tradeSimpleRef = useRef<HTMLDivElement | null>(null);
  const tradeSimpleCloseTimerRef = useRef<number | undefined>(undefined); // 悬停宽限关闭计时
  const tradeSimpleShowTimerRef = useRef<number | undefined>(undefined); // 悬停宽限出现计时
  const tradeSimpleHoldRef = useRef(false); // 挂单有效期面板打开中：暂不关闭浮窗
  const tradeTouchGuardRef = useRef(false); // 触摸点按中不展示简易浮窗（只有鼠标 hover 触发）
  const tradeTouchTimerRef = useRef<number | undefined>(undefined);

  // 新增挂单表单状态（提交成功后清空）
  const [addTradeSide, setAddTradeSide] = useState<'buy' | 'sell'>('buy');
  const [addTradePrice, setAddTradePrice] = useState('');
  const [addTradeShares, setAddTradeShares] = useState('');
  const [addTradeNote, setAddTradeNote] = useState('');
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  // 内容区高度上限（px）：空间不足时压缩+内部滚动，null 表示不限制（保持原生 max-h 由 CSS 决定）
  const [tradeBodyMaxH, setTradeBodyMaxH] = useState<number | null>(null);
  // 由回测 K 线长按呼出时，把交易浮窗层级抬到回测弹窗（z-9999）之上
  const [tradeInfoAboveBacktest, setTradeInfoAboveBacktest] = useState(false);
  // 由对账单页的 Excel 差异行呼出时，把交易浮窗层级抬到对账单页（z-95）之上
  const [tradeInfoAboveAccount, setTradeInfoAboveAccount] = useState(false);
  // 由 Excel 回填时指定的成交时间（点击「成交」时用它替代当前时间）
  const [tradeFilledAtOverride, setTradeFilledAtOverride] = useState<number | null>(null);
  // 备注输入框：从 Excel 差异行呼出弹窗时自动进入编辑态
  const tradeNoteInputRef = useRef<HTMLInputElement | null>(null);
  const openTradeInfo = (
    btn: HTMLElement | DOMRect,
    stock: StockEntry,
    preset?: { side?: 'buy' | 'sell'; price?: number; aboveBacktest?: boolean; editTrade?: StockTrade },
  ) => {
    tradeInfoBtnRef.current = btn instanceof Element ? (btn as unknown as HTMLTableCellElement) : null;
    setTradeInfoStock(stock);
    setTradeInfoSettled(false);
    tradeSettledOnceRef.current = false;
    // 挂单价格默认预填当前现价（股票/ETF 分别 2/3 位小数）；从图表长按呼出时用光标所指价格
    setAddTradePrice(preset?.price != null
      ? formatPrice(preset.price, stock.name)
      : (stock.price > 0 ? formatPrice(stock.price, stock.name) : ''));
    if (preset?.side) setAddTradeSide(preset.side);
    setTradeInfoAboveBacktest(!!preset?.aboveBacktest);
    // 普通呼出（列表、图表、Excel 回填以外）不携带成交时间覆盖
    setTradeFilledAtOverride(null);
    // 数量初始值与步进保持一致：ETF 500，普通股票 100
    setAddTradeShares(isEtf(stock.name) ? '500' : '100');
    // 编辑已有交易：默认值之后统一由 startEditTrade 回填，避免各处自己拼一遍
    if (preset?.editTrade) startEditTrade(preset.editTrade);
    const rect = btn instanceof Element ? btn.getBoundingClientRect() : btn;
    const popupW = 360;
    const estH = 520;
    const gap = 8;
    let left = rect.right + gap;
    // X 轴位置保持不动（沿用左右翻店逻辑），仅确定垂直居中 Y 轴
    if (left + popupW > window.innerWidth - 10) left = rect.left - popupW - gap;
    if (left < 10) left = (window.innerWidth - popupW) / 2;
    // 垂直居中于浏览器中心（最终位置由隐藏态测量后一次性确定，避免弹跳）
    const top = Math.max(10, Math.min(window.innerHeight - estH - 10, (window.innerHeight - estH) / 2));
    setTradeInfoPos({ left, top });
  };

  // 回测 K 线长按：以光标所指价格打开交易弹窗（上方挂卖 / 下方挂买）
  const handleChartQuickTrade = (side: 'buy' | 'sell', price: number, clientX: number, clientY: number) => {
    if (!backtestStock) return;
    openTradeInfo(new DOMRect(clientX, clientY, 0, 0), backtestStock, { side, price, aboveBacktest: true });
  };

  // 回测 K 线取价：交易弹窗打开时（含编辑已有挂单），把光标所在的 Y 轴价格回填到挂单价格，
  // 备注按点行回填同一套规则联动（股息率随价格变化重算）。
  const handleChartPricePick = (price: number) => {
    const s = tradeInfoStock;
    if (!s || !(price > 0)) return;
    const next = formatPrice(price, s.name);
    setAddTradePrice(prev => (prev === next ? prev : next));
    // 备注按输入框实际显示的价格算股息率，避免与输入框四舍五入后的价格不一致
    applyGridNoteForPickedPrice(s, Number(next) || price, '');
  };

  // 对账单页 Excel 差异行：回填交易弹窗（方向/价格/数量），并把成交时间锁定为 Excel 记录的时间
  const handleCreateTradeFromExcel = useCallback((payload: {
    code: string; name: string; side: 'buy' | 'sell'; price: number; shares: number; filledAt: number; anchor: DOMRect;
  }) => {
    const target = stocks.find(s => bareCode(s.code) === bareCode(payload.code))
      || stocks.find(s => s.name === payload.name);
    if (!target) return;
    openTradeInfo(new DOMRect(payload.anchor.left, payload.anchor.top, 0, 0), target, { side: payload.side, price: payload.price });
    // openTradeInfo 会把数量重置为默认值，这里覆盖为 Excel 的数量
    setAddTradeShares(String(payload.shares));
    setTradeInfoAboveAccount(true);
    setTradeFilledAtOverride(payload.filledAt);
  }, [stocks]);

  // 点击价格轴上的挂单标签：打开交易弹窗并进入该挂单的编辑状态
  const handlePendingPriceEdit = (tradeId: string, clientX: number, clientY: number) => {
    const s = backtestStock;
    const t = s?.stockTrades?.find(x => x.id === tradeId);
    if (!s || !t) return;
    openTradeInfo(new DOMRect(clientX, clientY, 0, 0), s, { aboveBacktest: true, editTrade: t });
  };

  // 交易浮窗统一关闭：必须同时清除 pinned 与 stock，否则浮窗仍显示
  const closeTradeInfo = useCallback(() => {
    setTradeInfoPinned(false);
    setTradeInfoStock(null);
    setTradeInfoSettled(false);
    setTradeInfoAboveBacktest(false);
    setTradeInfoAboveAccount(false);
    setTradeFilledAtOverride(null);
    setEditingTradeId(null);
    setAddTradeNote('' as string);
    setTradeBodyMaxH(null);
  }, []);

  // 从 Excel 差异行呼出的弹窗：浮窗定位完成后自动聚焦备注，触发原有的「进入编辑态自动填文字」逻辑
  useEffect(() => {
    if (!tradeInfoAboveAccount || !tradeInfoSettled) return;
    const timer = window.setTimeout(() => tradeNoteInputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [tradeInfoAboveAccount, tradeInfoSettled]);

  // 交易弹窗内价格变化：实时重算「网格{股息率} {最近点位} {偏上/偏下}｜」，竖线之后的手写内容原样保留
  // 只要有价格就一定写上备注；编辑既有交易时，仅在用户改动价格后才重算（避免一打开就改写已保存的备注）
  useEffect(() => {
    if (!tradeInfoStock) return;
    // 用最新股票对象（分红数据可能晚到），保证股息率口径正确
    const s = stocks.find(x => x.id === tradeInfoStock.id) || tradeInfoStock;
    const priceNum = parseFloat(addTradePrice);
    if (!(priceNum > 0)) return;
    // 编辑既有交易：沿用原备注，价格未变（首次打开/数据晚到）不重算；用户改了价格才联动
    if (editingTradeId) {
      const orig = getTrades(s).find(t => t.id === editingTradeId)?.price;
      if (orig != null && Math.abs(priceNum - orig) < 1e-9) return;
    }
    const levels = srLevelsMap[s.id] || [];
    // 点位还没算过：后台算一次（先用股息率生成备注，算完由 srLevelsMap 变化再补上点位与偏上/偏下）
    if (levels.length === 0 && !srLevelsLoadingRef.current.has(s.id)) {
      srLevelsLoadingRef.current.add(s.id);
      buildSupportResistanceRows(s, bollAdjust, '支撑/压力位预览：1 只股票 · 3 条请求')
        .catch(() => {})
        .finally(() => { srLevelsLoadingRef.current.delete(s.id); });
    }
    const dividend = getDividendForYear(s, getSelectedYear(s)) || 0;
    const { names, relation } = describeNearestLevel(levels, priceNum, s.name);
    // 有分红数据时按股息率生成；没有分红数据时至少写出最近点位，保证备注不为空
    const generated = buildGridNoteText(dividend, priceNum, names || undefined, relation || undefined)
      || ([names, relation].filter(Boolean).join(' ') ? `${[names, relation].filter(Boolean).join(' ')}｜` : '');
    if (!generated) return;
    // 整段都是手写内容（不以「网格」开头且没有分隔符）时不覆盖，避免丢失用户文字
    setAddTradeNote(prev => (prev && !prev.includes('｜') && !isAutoGridNote(prev) ? prev : mergeAutoGridNote(prev, generated)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addTradePrice, tradeInfoStock?.id, stocks, editingTradeId, srLevelsMap]);

  // 统一 ESC 关闭：无论临时(hover)还是固定(click)悬浮窗，按 ESC 一律关闭
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // 交易浮窗叠在回测弹窗之上时：ESC 只关交易浮窗，阻止回测弹窗的 window 监听跟着触发
      if (document.querySelector('[data-trade-popup="backtest"]')) e.stopImmediatePropagation();
      // 行编辑态（名称/链接）：ESC 取消并还原原始值，不做任何修改
      cancelRowEditRef.current();
      // 价格技术指标浮窗
      priceInfoHoveredRef.current = false;
      priceInfoActiveIdRef.current = undefined;
      setPriceInfoPinned(false);
      setPriceInfoStock(null);
      setPriceInfoData(null);
      setPriceInfoLoading(false);
      // 持仓详情浮窗
      positionInfoHoveredRef.current = false;
      positionInfoActiveIdRef.current = undefined;
      setPositionInfoPinned(false);
      setPositionInfoStock(null);
      // 股息率曲线浮窗
      divRateInfoActiveIdRef.current = undefined;
      setDivRateInfoPinned(false);
      setDivRateInfoStock(null);
      setDivRateInfoKlines(null);
      setDivRateInfoLoading(false);
      // 行情状态浮窗（含底部判定依据区 mktSel）
      mktInfoHoveredRef.current = false;
      mktInfoActiveIdRef.current = undefined;
      setMktInfoPinned(false);
      setMktInfoStock(null);
      setMktSel(null);
      setMktSelPinned(false);
      // 列表页支撑/压力位浮窗
      listSrHoveredRef.current = false;
      listSrActiveIdRef.current = undefined;
      setListSrTooltipPinned(false);
      setListSrPreviewText(null);
      setListSrPreviewRows(null);
      setListSrStock(null);
      setListSrPricePickTo(null);
      // 股息率/BOLL 曲线浮窗
      setShowRatesId(null);
      // 复制预览浮窗
      listCopyHoveredRef.current = false;
      setListCopyPreviewText(null);
      // 交易浮窗
      closeTradeInfo();
      setTradeSimpleStock(null);
      // 盈利统计全屏面板
      setShowProfitPanel(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);

  // 判断某行是否正有弹窗显示：只要该行任一列的弹窗出现，整行就保持高亮
  // （哪一列弹窗弹出来，该行高亮就一直保持，鼠标移走也不消失）。
  const hasOpenPopup = (stockId: string): boolean =>
    mktInfoStock?.id === stockId ||
    divRateInfoStock?.id === stockId ||
    priceInfoStock?.id === stockId ||
    !!(listSrPreviewText && listSrStock?.id === stockId) ||
    showRatesId === stockId ||
    positionInfoStock?.id === stockId ||
    tradeInfoStock?.id === stockId;

  // 弹窗背景遮罩：点击遮罩统一关闭列表页所有单元格弹窗
  const closeAllListPopups = useCallback(() => {
    priceInfoHoveredRef.current = false;
    priceInfoActiveIdRef.current = undefined;
    setPriceInfoPinned(false);
    setPriceInfoStock(null);
    setPriceInfoData(null);
    setPriceInfoLoading(false);
    positionInfoHoveredRef.current = false;
    positionInfoActiveIdRef.current = undefined;
    setPositionInfoPinned(false);
    setPositionInfoStock(null);
    closeDivRateInfo();
    closeMktInfo();
    listSrHoveredRef.current = false;
    listSrActiveIdRef.current = undefined;
    setListSrTooltipPinned(false);
    setListSrPreviewText(null);
    setListSrPreviewRows(null);
    setListSrStock(null);
    setListSrPricePickTo(null);
    // 股息率九宫格/BOLL 详情弹窗（BOLL 三列单元格点击打开）
    setShowRatesId(null);
    // 标签编辑浮窗（标签列单元格点击打开）
    setEditTagState(null);
    closeTradeInfo();
    setTradeSimpleStock(null);
  }, [closeDivRateInfo, closeMktInfo, closeTradeInfo]);

  // 列表中当前可见的单元格弹窗（含触摸点按经 mouseenter 打开、未固定的情况）
  const hasVisibleListPopup = !!(
    mktInfoStock ||
    divRateInfoStock ||
    priceInfoStock ||
    (listSrPreviewText && listSrStock) ||
    positionInfoStock ||
    tradeInfoStock ||
    tradeSimpleStock ||
    showRatesId ||
    editTagState
  );
  // 点击固定态的弹窗
  const hasPinnedListPopup = !!(
    (mktInfoPinned && mktInfoStock) ||
    (divRateInfoPinned && divRateInfoStock) ||
    (priceInfoPinned && priceInfoStock) ||
    (listSrTooltipPinned && listSrPreviewText && listSrStock) ||
    (positionInfoPinned && positionInfoStock) ||
    (tradeInfoPinned && tradeInfoStock)
  );
  // 触屏设备没有真正的悬停：以“当前可见弹窗”为准，价格/涨跌幅等经 mouseenter 打开的弹窗也能有遮罩；
  // 鼠标设备只用固定态，避免遮罩盖住单元格后触发 mouseleave 造成弹窗反复开关
  const hasBackdropPopup = isCoarsePointer ? hasVisibleListPopup : hasPinnedListPopup;

  // 遮罩关闭判定：只认"按下起点就在遮罩上"的这一下点按。
  // 部分列（持仓成本）是 mouseenter 先开弹窗，遮罩会在同一次点按的 click 派发前挂载，
  // 浏览器可能把这个合成 click 命中到遮罩上；用时间窗判断会因点按时长不同而偶发误关，
  // 因此改为记录 pointerdown 的落点，未落在遮罩上的 click 一律忽略。
  const backdropPressedRef = useRef(false);
  useEffect(() => {
    if (!hasBackdropPopup) backdropPressedRef.current = false;
  }, [hasBackdropPopup]);

  // 遮罩穿透防护
  // 与设置弹窗保持一致：只在遮罩自身的 click 里关闭弹窗，不在 pointerdown/touchstart 等更早阶段关闭。
  // 提前关闭会让遮罩在 click 派发前卸载，事件重新命中下层单元格，造成"关掉弹窗又弹出新弹窗"。

  // 遮罩模式：弹窗统一在屏幕中心显示，高度限制在浏览器安全区域内，超出时内部滚动
  const backdropMode = !!(popupBackdropEnabled && isMobileViewport);
  const centeredPopupStyle = (width?: number): React.CSSProperties => ({
    left: '50%',
    top: '50%',
    transform: 'translate(-50%, -50%)',
    maxHeight: 'calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    ...(width != null ? { width: `min(${width}px, calc(100vw - 24px))` } : {}),
  });

  // 交易浮窗可拖拽（拖画画头部）——参考黄金项目 EditBubble，改用 window 级指针监听，
  // 不依赖 pointer capture，避免捕获残留导致拖拽后点击空白无法关闭
  const tradeDragOffset = useRef({ x: 0, y: 0 });
  const isTradeDragging = useRef(false);
  const tradeDragMove = (e: PointerEvent) => {
    if (!isTradeDragging.current || !tradeInfoRef.current) return;
    const el = tradeInfoRef.current;
    el.style.left = `${e.clientX - tradeDragOffset.current.x}px`;
    el.style.top = `${e.clientY - tradeDragOffset.current.y}px`;
  };
  const tradeDragEnd = () => {
    if (!isTradeDragging.current) return;
    isTradeDragging.current = false;
    window.removeEventListener('pointermove', tradeDragMove);
    window.removeEventListener('pointerup', tradeDragEnd);
    window.removeEventListener('pointercancel', tradeDragEnd);
    document.body.style.cursor = '';
    const el = tradeInfoRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      setTradeInfoPos({ left: rect.left, top: rect.top });
      el.style.transition = '';
    }
  };
  const handleTradeDragStart = (e: React.PointerEvent) => {
    const el = tradeInfoRef.current;
    if (!el || e.button !== 0) return;
    isTradeDragging.current = true;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    tradeDragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    el.style.transition = 'none';
    document.body.style.cursor = 'grabbing';
    window.addEventListener('pointermove', tradeDragMove);
    window.addEventListener('pointerup', tradeDragEnd);
    window.addEventListener('pointercancel', tradeDragEnd);
  };

  // 首次打开：同步测量真实高度后一次性定位居中（避免弹跳、且不被异步 rAF 取消导致永不显示）。
  // 用 useLayoutEffect（DOM 变更后、绘制前同步执行），取代原 useEffect+rAF：
  // 原实现依赖一次 requestAnimationFrame，若在触发前因重渲染被 cleanup 取消，弹窗会永久停留在
  // opacity:0 且仍可交互（z-60）的“隐形层”，吞掉后续点击/焦点，表现为移动端“有时只弹键盘、点不出弹窗”。
  // 拖拽/后续仅做边界钳制，不影响拖拽自由定位。
  useLayoutEffect(() => {
    if (!tradeInfoStock || !tradeInfoRef.current) return;
    const el = tradeInfoRef.current;
    const pad = 8;
    const availableH = window.innerHeight - pad * 2;
    const r = el.getBoundingClientRect();
    // 若真实高度超出可用视口高度，压缩内容区并让其内部滚动（用户诉求：空间不足时压缩固定高度+滚动）
    if (r.height > availableH) {
      // 头部固定约 40px，内容区占满剩余高度
      setTradeBodyMaxH(Math.max(120, availableH - 40));
    } else {
      setTradeBodyMaxH(null);
    }
    if (!tradeSettledOnceRef.current) {
      // 首次：垂直居中于浏览器中心，X 轴保持不动，然后一次性显示（可见高度≤可用视口）
      tradeSettledOnceRef.current = true;
      const h = Math.min(r.height, availableH) + (r.height > availableH ? 40 : 0);
      const top = Math.max(pad, (window.innerHeight - h - pad) / 2);
      setTradeInfoPos({ left: r.left, top });
      setTradeInfoSettled(true);
      return;
    }
    // 拖拽/后续：仅防止超出视口
    let top = r.top;
    let left = r.left;
    const h = r.height;
    if (top < pad) top = pad;
    if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - h - pad);
    if (left < pad) left = pad;
    if (left + r.width > window.innerWidth - pad) left = Math.max(pad, window.innerWidth - r.width - pad);
    if (top !== r.top || left !== r.left) setTradeInfoPos({ left, top });
  }, [tradeInfoStock, tradeInfoPos]);

  // 点击交易列：切换固定/取消固定
  const handleTradeInfoClick = (e: React.MouseEvent, stock: StockEntry) => {
    e.stopPropagation();
    if (tradeInfoPinned && tradeInfoStock?.id === stock.id) {
      closeTradeInfo();
      return;
    }
    setTradeSimpleStock(null); // 交易弹窗优先级更高，打开时关闭简易浮窗
    openTradeInfo(e.currentTarget as HTMLElement, stock);
    setTradeInfoPinned(true);
  };

  // 最新一笔非合并成交/挂单
  const latestTrade = (stock: StockEntry): StockTrade | null => {
    const ordinary = getTrades(stock).filter(t => !t.isMerged);
    return ordinary.length ? ordinary.sort((a, b) => b.createdAt - a.createdAt)[0] : null;
  };

  // 进入交易记录编辑模式（交易窗口与简易浮窗共用："编辑"按钮填回表单）
  const startEditTrade = (t: StockTrade) => {
    setEditingTradeId(t.id);
    setAddTradeSide(t.side);
    // 回填价格必须按该股票的小数位格式化：ETF 为 3 位，直接用 String() 会把 1.530 显示成 1.53
    setAddTradePrice(formatPrice(t.price, (tradeInfoStock && stocks.find(x => x.id === tradeInfoStock.id)?.name) || tradeInfoStock?.name));
    setAddTradeShares(String(t.shares));
    setAddTradeNote(t.note || '');
  };

  // 简易浮窗：仅鼠标移入单元格时展示（固定状态下不显示；交易弹窗优先）
  const handleTradeSimpleEnter = (e: React.MouseEvent, stock: StockEntry) => {
    if (tradeTouchGuardRef.current) return; // 触摸不展示简易浮窗
    if (tradeInfoPinned || tradeInfoStock) { setTradeSimpleStock(null); return; } // 交易弹窗(点击)优先级更高
    if (!latestTrade(stock)) { setTradeSimpleStock(null); return; } // 无交易记录不展示
    cancelTradeSimpleClose();
    tradeSimpleBtnRef.current = e.currentTarget as HTMLElement;
    // 【特殊处理】与关闭宽限对称：移入也延迟 ENTER_GRACE 毫秒才弹出，
    // 避免鼠标只是快速划过单元格时就闪现浮窗；停留足够久才展示。
    if (tradeSimpleShowTimerRef.current !== undefined) clearTimeout(tradeSimpleShowTimerRef.current);
    tradeSimpleShowTimerRef.current = window.setTimeout(() => {
      tradeSimpleShowTimerRef.current = undefined;
      setTradeSimpleStock(stock); // 位置交由 layout effect 按实际高度垂直居中
    }, 200);
  };

  const cancelTradeSimpleShow = () => {
    if (tradeSimpleShowTimerRef.current !== undefined) {
      clearTimeout(tradeSimpleShowTimerRef.current);
      tradeSimpleShowTimerRef.current = undefined;
    }
  };

  // 【特殊处理】浮窗内有点击型按钮（编辑/撤单），不能鼠标一移出单元格就立刻消失，
  // 否则没有机会把鼠标跨过单元格与浮窗之间的空隙去点按钮。
  // 因此采用“悬停宽限”：移出后延迟 CLOSE_GRACE 毫秒再关，期间鼠标进入浮窗则取消关闭。
  const scheduleTradeSimpleClose = () => {
    // 挂单有效期面板（body 级 portal）打开时先不关：鼠标进入面板会被视作移出浮窗
    if (tradeSimpleHoldRef.current) return;
    if (tradeSimpleCloseTimerRef.current !== undefined) clearTimeout(tradeSimpleCloseTimerRef.current);
    tradeSimpleCloseTimerRef.current = window.setTimeout(() => {
      tradeSimpleCloseTimerRef.current = undefined;
      setTradeSimpleStock(null);
    }, 200);
  };
  // 有效期面板开合：打开时挂起关闭；关闭后若鼠标不在浮窗内则补一次延迟关闭
  const handleTradeSimpleTTLPanel = useCallback((open: boolean) => {
    tradeSimpleHoldRef.current = open;
    if (open) { cancelTradeSimpleClose(); return; }
    if (!tradeSimpleRef.current?.matches(':hover')) scheduleTradeSimpleClose();
  }, []);
  const cancelTradeSimpleClose = () => {
    if (tradeSimpleCloseTimerRef.current !== undefined) {
      clearTimeout(tradeSimpleCloseTimerRef.current);
      tradeSimpleCloseTimerRef.current = undefined;
    }
  };

  // 移出单元格：直接移入浮窗内部(relatedTarget 为浮窗)则保留；否则延迟地关闭，留出飞到浮窗的时间
  const handleTradeSimpleLeave = (e: React.MouseEvent) => {
    cancelTradeSimpleShow(); // 还没到弹出时刻就移出，直接取消待弹出的浮窗
    if (e && tradeSimpleRef.current && tradeSimpleRef.current.contains(e.relatedTarget as Node | null)) return;
    scheduleTradeSimpleClose();
  };

  // 简易浮窗定位：垂直中心对齐单元格；随内容实际高度计算，渲染后再校正
  useLayoutEffect(() => {
    if (!tradeSimpleStock || !tradeSimpleBtnRef.current || !tradeSimpleRef.current) return;
    const btn = tradeSimpleBtnRef.current.getBoundingClientRect();
    const el = tradeSimpleRef.current;
    const w = el.offsetWidth, h = el.offsetHeight, gap = 8;
    let left = btn.right + gap;
    let top = btn.top + btn.height / 2 - h / 2; // 垂直居中
    if (left + w > window.innerWidth - 10) left = btn.left - w - gap;
    if (left < 10) left = (window.innerWidth - w) / 2;
    if (top + h > window.innerHeight - 10) top = window.innerHeight - h - 10;
    if (top < 10) top = 10;
    setTradeSimplePos({ left, top });
  }, [tradeSimpleStock]);

  // 触摸开始：屏蔽后续合成 mouseenter，简易浮窗只在真实鼠标 hover 时出现
  const handleTradeTouchStart = () => {
    setTradeSimpleStock(null);
    tradeTouchGuardRef.current = true;
    if (tradeTouchTimerRef.current !== undefined) clearTimeout(tradeTouchTimerRef.current);
    tradeTouchTimerRef.current = window.setTimeout(() => {
      tradeTouchGuardRef.current = false;
      tradeTouchTimerRef.current = undefined;
    }, 400);
  };

  // 交易浮窗：点击外部关闭（与价格浮窗机制一致）
  useEffect(() => {
    if (!tradeInfoPinned) return;
    const handler = (e: MouseEvent) => {
      if (isPopupBackdropTarget(e.target)) return; // 遮罩点击交给遮罩自身 click 收尾，避免穿透
      // 交易弹窗内图标呼出的支撑/压力位弹窗：点击或拖动它不应关闭交易弹窗
      if (listSrTooltipRef.current?.contains(e.target as Node)) return;
      if (tradeInfoRef.current && !tradeInfoRef.current.contains(e.target as Node) &&
          tradeInfoBtnRef.current && !tradeInfoBtnRef.current.contains(e.target as Node)) {
        closeTradeInfo();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [tradeInfoPinned, closeTradeInfo]);

  // 新增一条交易记录：status 传 'pending' 为挂单（不影响持仓），传 'filled' 为直接成交（立即联动持仓）
  const handleAddTrade = useCallback((stockId: string, status: 'pending' | 'filled') => {
    const price = parseFloat(addTradePrice);
    let shares = parseFloat(addTradeShares);
    if (!(price > 0) || !(shares > 0)) return;
    // 卖出数量上限：不得超过现有持仓（静默截断，不做弹窗提示）
    if (addTradeSide === 'sell') {
      const avail = stocks.find(x => x.id === stockId)?.positionShares || 0;
      if (shares > avail) shares = avail;
    }
    const baseTrade: StockTrade = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      side: addTradeSide,
      price,
      shares,
      status,
      createdAt: Date.now(),
      note: addTradeNote.trim() || undefined,
    };
    onStocksChange(stocks.map(s => {
      if (s.id !== stockId) return s;
      let shares2 = s.positionShares || 0;
      let cost = s.positionCost || 0;
      let newTrade: StockTrade = baseTrade;
      if (status === 'filled') {
        // 直接成交：买入加权成本，卖出回减持仓（已实现盈亏由界面按流水实时重算，不再落库）
        if (addTradeSide === 'buy') {
          shares2 = shares2 + shares;
          cost = shares2 > 0 ? (cost * (shares2 - shares) + price * shares) / shares2 : 0;
        } else {
          shares2 = Math.max(0, shares2 - shares);
          if (shares2 === 0) cost = 0;
        }
        newTrade = { ...baseTrade, filledAt: tradeFilledAtOverride ?? Date.now() };
      }
      let newTrades = [...(s.stockTrades || []), newTrade];
      pushLedger(s.id, newTrades);
      return { ...s, stockTrades: newTrades, positionShares: shares2, positionCost: roundCost(cost) };
    }));
    // 挂单/成交后仅清空数量与备注，保留价格（常为现价，方便连续操作）
    setAddTradeShares('');
    setAddTradeNote('');
    // Excel 回填只在这一次成交生效，提交后恢复为使用当前时间
    setTradeFilledAtOverride(null);
    // 由对账明细回填呼出的弹窗：成交后直接关闭，方便逐条补录
    if (tradeInfoAboveAccount) closeTradeInfo();
  }, [stocks, onStocksChange, addTradeSide, addTradePrice, addTradeShares, addTradeNote, pushLedger, tradeFilledAtOverride, tradeInfoAboveAccount, closeTradeInfo]);

  // 保存编辑一条交易记录：先从原记录回退持仓影响，再按新字段与目标状态重算
  const handleSaveEditTrade = useCallback((stockId: string, tradeId: string, status: 'pending' | 'filled') => {
    const price = parseFloat(addTradePrice);
    let shares = parseFloat(addTradeShares);
    if (!(price > 0) || !(shares > 0)) return;
    onStocksChange(stocks.map(s => {
      if (s.id !== stockId) return s;
      const trades = s.stockTrades || [];
      const trade = trades.find(tr => tr.id === tradeId);
      if (!trade) return s;
      // 1) 移除该记录并回退其原有持仓影响
      const baseTrades = trades.filter(tr => tr.id !== tradeId);
      let shares2 = s.positionShares || 0;
      let cost = s.positionCost || 0;
      if (trade.status === 'filled') {
        if (trade.side === 'buy') {
          shares2 = Math.max(0, shares2 - trade.shares);
          if (shares2 > 0) cost = (cost * (shares2 + trade.shares) - trade.price * trade.shares) / shares2;
          else cost = 0;
        } else {
          // 原卖出清仓导致成本归零时无法精准恢复，保持当前值
          shares2 = shares2 + trade.shares;
        }
      }
      // 2) 卖出数量上限：不得超过回退原记录后的可用持仓（静默截断）
      if (addTradeSide === 'sell' && shares > shares2) shares = shares2;
      // 3) 按新字段构造记录
      let newTrade: StockTrade = {
        ...trade, side: addTradeSide, price, shares, note: addTradeNote.trim() || undefined,
        status, filledAt: undefined,
        // 编辑挂单：时间戳更新到修改时刻，剩余有效交易天数随之重置为 5 天
        ...(status === 'pending' ? { createdAt: Date.now() } : {}),
      };
      if (status === 'filled') {
        if (addTradeSide === 'buy') {
          shares2 = shares2 + shares;
          cost = shares2 > 0 ? (cost * (shares2 - shares) + price * shares) / shares2 : 0;
        } else {
          shares2 = Math.max(0, shares2 - shares);
          if (shares2 === 0) cost = 0;
        }
        newTrade = { ...newTrade, filledAt: Date.now() };
      }
      let newTrades = [...baseTrades, newTrade];
      pushLedger(s.id, newTrades);
      return { ...s, stockTrades: newTrades, positionShares: shares2, positionCost: roundCost(cost) };
    }));
    // 保存编辑后仅清空数量与备注，保留价格
    setAddTradeShares('');
    setAddTradeNote('');
    setEditingTradeId(null);
  }, [stocks, onStocksChange, addTradeSide, addTradePrice, addTradeShares, addTradeNote, pushLedger]);

  // 撤单/删除一条交易记录：挂单直接删除；已成交记录删除时同步回退持仓（买入回减股数与成本加权、卖出回增股数与已实现盈亏）
  const handleRemoveTrade = useCallback((stockId: string, tradeId: string) => {
    const target = stocks.find(s => s.id === stockId);
    if (!target) return;
    const patch = removeTrade(target, tradeId);
    if (!patch.changed) return;
    // 同步写本地流水账（IndexedDB）：否则刷新时启动回填会把已删除/撤销的挂单重新加回来
    pushLedger(stockId, patch.stockTrades);
    onStocksChange(stocks.map(s => s.id === stockId ? {
      ...s,
      stockTrades: patch.stockTrades,
      positionShares: patch.positionShares,
      positionCost: patch.positionCost,
    } : s));
  }, [stocks, onStocksChange, pushLedger]);

  // 修改挂单剩余有效天数（用户在历史记录条目点击天数下拉触发）
  const handleSetTradeTTL = useCallback((stockId: string, tradeId: string, ttlDays: number) => {
    const target = stocks.find(s => s.id === stockId);
    if (!target) return;
    const trade = (target.stockTrades || []).find(t => t.id === tradeId && !t.isMerged);
    if (!trade) return;
    const updated: StockTrade = { ...trade, ttlDays, ttlUpdatedAt: Date.now() };
    const newTrades = (target.stockTrades || []).map(t => t.id === tradeId ? updated : t);
    pushLedger(stockId, newTrades);
    onStocksChange(stocks.map(s => s.id === stockId ? { ...s, stockTrades: newTrades } : s));
  }, [stocks, onStocksChange, pushLedger]);

  // 标记挂单成交：买入加权成本、卖出结算已实现盈亏；并控制已成交记录条数上限
  const handleToggleTrade = useCallback((stockId: string, tradeId: string) => {
    const target = stocks.find(s => s.id === stockId);
    if (!target) return;
    const patch = toggleTradeStatus(target, tradeId);
    if (!patch.changed) return;
    // 已成交记录超限：折叠最旧成交为合并汇总（只读，不计入上限），仅在标记成交时触发
    let trades = patch.stockTrades;
    if (patch.status === 'filled') trades = compactFilledTrades(trades);
    // 同步写本地流水账（IndexedDB）：否则刷新时启动回填会用旧挂单记录覆盖，"标记成交"状态丢失、回退成挂单
    pushLedger(stockId, trades);
    onStocksChange(stocks.map(s => s.id === stockId ? {
      ...s,
      stockTrades: trades,
      positionShares: patch.positionShares,
      positionCost: patch.positionCost,
    } : s));
  }, [stocks, onStocksChange, pushLedger]);

  // 拉取待添加股票的行情与分红（首次添加与「重新拉取」共用同一份逻辑，仅拉取不写入列表）
  const fetchStockPreview = useCallback(async (stockCode: string): Promise<PendingAddStock> => {
    setAddError(null);
    setAddStep('正在获取股价…');
    setIsRefreshing(new Set(['new']));
    try {
      // 步骤1：获取实时股价（统一走价格数据部）
      const ok = await priceBureau.refreshRealtimeSingle(stockCode, '添加股票查询股价');
      const result = priceBureau.getRealtime(stockCode);
      if (!ok || !result || result.price <= 0) {
        setAddError('未获取到实时价格，请检查股票代码或网络后重试');
      }

      // 步骤2：自动查询该股票的历年分红（查不到则留空，可稍后用"自动获取分红"批量补）
      let dividendByYear: Record<number, number> = {};
      let dividendTotalByYear: Record<number, number> | undefined;
      let parentNetProfitByYear: Record<number, number> | undefined;
      let registerDate: string | undefined;
      setAddStep('正在请求年度分红数据…');
      try {
        const divLogCtx = requestLogService.beginBatch('添加股票查询：分红 + 净利润 + 历年股本（1 只股票 · 最多 4 条请求）');
        const divResult = await fetchYearlyDividends(stockCode, divLogCtx);
        if (divResult.found) {
          dividendByYear = divResult.dividendByYear;
          // 归母净利润（东财批量接口，单只也是 1 条请求；失败留空）
          try {
            parentNetProfitByYear = (await fetchParentNetProfitBatch(
              [stockCode], Object.keys(dividendByYear).map(Number), divLogCtx
            ))[bareCode(stockCode)];
          } catch {
            // 净利润获取失败不影响添加流程
          }
          // 现金分红总额：每条记录用当期总股本（东财历年股本），失败回退页面当前总股本
          let sharesByDate: Record<string, number> | undefined;
          try {
            sharesByDate = (await fetchTotalSharesByPeriod([stockCode], divLogCtx))[bareCode(stockCode)];
          } catch {
            // 股本获取失败不影响添加流程
          }
          dividendTotalByYear = calcDividendTotalByYear(divResult.records, sharesByDate, divResult.totalShares);
          // 与批量获取分红一致的逻辑：从 records 提取最近一次股权登记日
          registerDate = divResult.records
            ?.filter(r => r.registerDate)
            .map(r => r.registerDate!)
            .sort()
            .reverse()[0];
        }
      } catch (e) {
        // 分红获取失败不影响添加股票，但给出可排查的状态
        setAddError(e instanceof Error ? `查询分红失败：${e.message}` : '查询分红失败：未知错误');
      }

      return {
        code: stockCode,
        name: result?.name || '',
        link: '',
        tag: '',
        price: result?.price || 0,
        changePercent: result?.changePercent || 0,
        high: result?.high || 0,
        low: result?.low || 0,
        open: result?.open || 0,
        volume: result?.volume || 0,
        dividendByYear,
        dividendTotalByYear,
        parentNetProfitByYear,
        registerDate,
      };
    } finally {
      setAddStep(null);
      setIsRefreshing(new Set());
    }
  }, []);

  // 第一步：只拉取信息，完成后进入确认窗口（不直接写入列表）
  const handleAddStock = useCallback(async () => {
    if (!newStock.code.trim()) return;

    const stockCode = getFullCode(newStock.code);
    const existing = stocks.find(s => s.code.toLowerCase() === stockCode.toLowerCase());
    if (existing) {
      alert('该股票已存在');
      return;
    }

    try {
      const preview = await fetchStockPreview(stockCode);
      setPendingAdd(preview);
    } catch (e) {
      // 网络请求等异常：给出状态与错误信息便于排查，弹窗保持打开
      setAddStep(null);
      setAddError(e instanceof Error ? `添加失败：${e.message}` : '添加失败：未知错误');
    }
  }, [newStock, stocks, fetchStockPreview]);

  // 确认窗口：重新拉取（沿用原代码，保留用户已填的名称/链接/标签）
  const handleRefetchPending = useCallback(async () => {
    if (!pendingAdd || addStep !== null) return;
    try {
      const preview = await fetchStockPreview(pendingAdd.code);
      setPendingAdd(prev => prev ? {
        ...preview,
        name: prev.name.trim() ? prev.name : preview.name,
        link: prev.link,
        tag: prev.tag,
      } : prev);
    } catch (e) {
      setAddStep(null);
      setAddError(e instanceof Error ? `重新拉取失败：${e.message}` : '重新拉取失败：未知错误');
    }
  }, [pendingAdd, addStep, fetchStockPreview]);

  // 第二步：确认后写入列表
  const handleConfirmAdd = useCallback(() => {
    if (!pendingAdd) return;
    const stockCode = pendingAdd.code;
    if (stocks.some(s => s.code.toLowerCase() === stockCode.toLowerCase())) {
      setAddError('该股票已存在');
      return;
    }

    const newEntry: StockEntry = {
      id: Date.now().toString(),
      code: stockCode,
      name: pendingAdd.name.trim() || stockCode,
      price: pendingAdd.price,
      changePercent: pendingAdd.changePercent,
      high: pendingAdd.high,
      low: pendingAdd.low,
      open: pendingAdd.open,
      volume: pendingAdd.volume,
      dividendByYear: pendingAdd.dividendByYear,
      dividendTotalByYear: pendingAdd.dividendTotalByYear,
      parentNetProfitByYear: pendingAdd.parentNetProfitByYear,
      dividendRate2025: 0,
      positionShares: 0,
      positionCost: 0,
      priceUpdatedAt: pendingAdd.price > 0 ? Date.now() : null,
      registerDate: pendingAdd.registerDate,
      link: pendingAdd.link.trim() || undefined,
      tag: pendingAdd.tag.trim() || undefined,
    };

    onStocksChange([...stocks, newEntry]);
    setPendingAdd(null);
    setNewStock({ code: '' });
    setAddStep(null);
    setAddError(null);
    onCloseAdding();
  }, [pendingAdd, stocks, onStocksChange, onCloseAdding]);

  // 关闭添加弹窗：两个阶段共用，重置所有暂存状态
  const closeAddModal = useCallback(() => {
    if (addStep !== null) return; // 拉取中不允许关闭，避免拉取结果回填到已关闭的弹窗
    setPendingAdd(null);
    setNewStock({ code: '' });
    setAddStep(null);
    setAddError(null);
    onCloseAdding();
  }, [addStep, onCloseAdding]);

  // 添加股票弹窗快捷键：Enter 确认当前阶段，ESC 取消
  useEffect(() => {
    if (!isAdding) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAddModal();
        return;
      }
      if (e.key !== 'Enter' || e.isComposing) return;
      // 按钮/文本域上的 Enter 交给浏览器默认行为，避免重复触发
      const tagName = (e.target as HTMLElement | null)?.tagName;
      if (tagName === 'BUTTON' || tagName === 'TEXTAREA') return;
      if (addStep !== null) return; // 拉取中忽略，防止重复请求
      e.preventDefault();
      if (pendingAdd) {
        handleConfirmAdd();
      } else if (newStock.code.trim()) {
        handleAddStock();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAdding, addStep, pendingAdd, newStock.code, closeAddModal, handleConfirmAdd, handleAddStock]);

  const handleDeleteStock = useCallback((id: string) => {
    onStocksChange(stocks.filter(s => s.id !== id));
    // 同步删本地流水账（IndexedDB）：否则刷新时启动回填会从流水账读到该股旧交易、把股票"复活"
    onLedgerMapChange?.(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (editingId === id) {
      setEditingId(null);
    }
  }, [stocks, onStocksChange, onLedgerMapChange, editingId]);

  const handleUpdateField = useCallback((id: string, field: keyof StockEntry, value: string | number) => {
    onStocksChange(stocks.map(s => {
      if (s.id !== id) return s;
      
      let newValue = value;
      if (field === 'code' && typeof value === 'string') {
        newValue = getFullCode(value);
      }
      
      let newStock = { ...s, [field]: newValue };
      
      if ((field as string) === 'dividendLeft' || (field as string) === 'dividendRight') {
        const dividend = typeof value === 'number' ? value : parseFloat(value) || 0;
        const year = (field as string) === 'dividendLeft' ? dividendYearLeft : dividendYearRight;
        // Update dividendByYear
        newStock.dividendByYear = { ...(s.dividendByYear || {}), [year]: dividend };
        // Recalculate rate if this is the selected year
        const selectedYear = getSelectedYear(s);
        if (selectedYear === year) {
          newStock.dividendRate2025 = s.price > 0 ? (dividend / s.price) * 100 : 0;
        }
      }
      
      return newStock;
    }));
  }, [stocks, onStocksChange]);

  const formatUpdateTime = (timestamp: number | null): string => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    const seconds = date.getSeconds().toString().padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
  };

  return (
    <div
      className="flex flex-col gap-3 w-full h-full min-h-0"
      style={{ paddingBottom: bottomBarH > 0 ? bottomBarH + 16 : 14 }}
    >
      {/* 云端同步确认浮窗：挂在页面根节点，按钮排收起（actionButtons 不渲染）时也能弹出 */}
      {cloudPopover}
      <div className="shrink-0 flex justify-center -mb-2.5 relative">
        {/* 隐藏的测量行：始终按完整四项渲染，用于计算每项真实宽度 */}
        <div
          ref={capitalMeasureRef}
          aria-hidden
          className="absolute left-0 top-0 invisible pointer-events-none flex items-center gap-3 text-[10px] whitespace-nowrap"
        >
          <span>总资金: {fmtCapital(accountSummary.total)}</span>
          <span>已投入: {fmtCapital(accountSummary.invested)}</span>
          <span>剩余: {fmtCapital(accountSummary.remaining)}</span>
          <span>仓位: {accountSummary.ratio.toFixed(1)}%</span>
        </div>
        <div ref={capitalHeaderRowRef} className="w-full flex items-end gap-2 md:gap-3" style={{ maxWidth: effectiveMaxWidth }}>
          <div className={`flex items-baseline gap-3 pb-2 ${showTicker ? 'flex-1 min-w-0' : 'shrink-0'}`}>
            <h1
              ref={capitalHeaderTitleRef}
              {...titleLongPress.bind}
              onContextMenu={(e) => {
                e.preventDefault();
                titleLongPress.trigger();
              }}
              className={`text-2xl md:text-3xl font-bold tracking-wide whitespace-nowrap select-none ${showTicker ? 'hidden sm:block' : ''} ${import.meta.env.DEV ? 'text-orange-400' : 'text-app-subtext'}`}
            >股息率{import.meta.env.DEV ? ' debug' : ''}</h1>
            {/* 滚动播报条：与资金概况互斥，占用同一块空间 */}
            {showTicker ? (
              <div className="flex-1 min-w-0 pb-0.5">
                <TickerBanner
                  items={tickerItems}
                  emptyText={`暂无涨跌超过 ${tickerUpThreshold}% / ${tickerDownThreshold}% 的持仓买入`}
                  onItemLongPress={openTickerMuteMenu}
                  onLotClick={(stockId, anchor, lot) => {
                    const s = stocks.find(x => x.id === stockId);
                    if (!s) return;
                    // 买回提示：预填「买入」、买点与现价中较低者、该笔卖出尚未回补的份额，备注末尾追加提示语
                    if (lot?.buyPrice != null && lot.shares != null) {
                      const buyPx = s.price > 0 ? Math.min(lot.buyPrice, s.price) : lot.buyPrice;
                      openTradeInfo(anchor, s, { side: 'buy', price: buyPx });
                      setAddTradeShares(String(lot.shares));
                      const dividend = getDividendForYear(s, getSelectedYear(s)) || 0;
                      const baseNote = buildGridNoteText(dividend, buyPx);
                      setAddTradeNote(baseNote ? `${baseNote}卖出回落至买点` : '卖出回落至买点');
                      return;
                    }
                    openTradeInfo(anchor, s);
                  }}
                />
              </div>
            ) : showCapitalStats && (
              <div className="flex items-center gap-3 text-[10px] whitespace-nowrap min-w-0">
                <span className={`${capitalStatsTier >= 3 ? 'inline' : 'hidden'} text-app-subtext`}>总资金:
                  {editingCapital ? (
                    <input
                      autoFocus
                      type="number"
                      value={stockTotalCapital || ''}
                      onChange={(e) => onStockTotalCapitalChange?.(parseFloat(e.target.value) || 0)}
                      onBlur={() => setEditingCapital(false)}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                      placeholder="0.00"
                      className="no-spinners font-mono font-normal text-app-subtext bg-transparent border-b border-app-border outline-none w-14 text-left mx-1"
                    />
                  ) : (
                    <span
                      onClick={() => setEditingCapital(true)}
                      className="font-mono font-normal text-app-subtext cursor-pointer hover:text-indigo-400 transition-colors ml-1"
                      title="点击修改总资金"
                    >
                      {fmtCapital(accountSummary.total)}
                    </span>
                  )}
                </span>
                <span className={`${capitalStatsTier >= 2 ? 'inline' : 'hidden'} text-app-subtext`}>已投入: <span className="font-mono font-normal text-app-subtext">{fmtCapital(accountSummary.invested)}</span></span>
                <span className={`${capitalStatsTier >= 1 ? 'inline' : 'hidden'} text-app-subtext`}>剩余: <span className="font-mono font-normal text-app-subtext">{fmtCapital(accountSummary.remaining)}</span></span>
                <span className="text-app-subtext">仓位: <span className="font-mono font-normal text-app-subtext">{accountSummary.ratio.toFixed(1)}%</span></span>
              </div>
            )}
          </div>
          <div
            ref={capitalHeaderButtonsRef}
            onPointerDown={onHeaderActionsPointerDown}
            onPointerMove={onHeaderActionsPointerMove}
            onPointerUp={onHeaderActionsPointerUp}
            onPointerCancel={() => { headerSwipeRef.current = null; }}
            // pan-y：纵向仍交给页面滚动，横向手势不被浏览器（含 iOS 侧滑返回）抢走，才能稳定识别左右滑
            style={{ touchAction: 'pan-y' }}
            className="ml-auto pb-1.5 shrink-0 flex justify-end items-center gap-0.5 sm:gap-1.5 lg:gap-2"
          >
            {headerActionsCollapsed ? (<>
              {/* 收起态：只保留「上传」与「设置」；点设置直接打开设置弹窗，向左滑动重新展开整排 */}
              {uploadButton}
              <button
                type="button"
                {...headerActionsLongPress.bind}
                onContextMenu={(e) => { e.preventDefault(); headerActionsLongPress.trigger(); }}
                onClick={() => {
                  // 长按已切换展开/收起：这次 click 只做收尾，不再打开设置弹窗
                  if (headerActionsLongPress.swallowClick()) return;
                  onOpenSettings?.();
                }}
                className="flex items-center justify-center bg-app-card border border-app-border rounded-md transition-all w-7 h-7 shrink-0 text-app-subtext hover:text-app-text"
                title="设置（长按展开其余按钮）"
              >
                <Settings size={15} />
              </button>
            </>) : (<>
            {uploadButton}{/* 滚动播报开关：与资金概况互斥，展开时替换标题右侧的资金概况文字 */}
            <button
              type="button"
              onClick={() => setShowTicker(v => {
                const next = !v;
                if (next) setShowCapitalStats(false);
                return next;
              })}
              className={`flex items-center justify-center bg-app-card border rounded-md transition-all w-7 h-7 shrink-0 ${showTicker ? 'text-indigo-400 border-indigo-500/50' : 'text-app-subtext border-app-border hover:text-app-text'}`}
              title={`${showTicker ? '关闭' : '开启'}滚动播报（持仓买入单上涨 ≥${tickerUpThreshold}%、下跌 ≥${tickerDownThreshold}% 提醒）`}
            >
              <Megaphone size={15} />
            </button>
            {/* 资金概况显隐开关：圆环进度 = 仓位占用（配色与同排按钮图标一致） */}
            <button
              type="button"
              onClick={() => setShowCapitalStats(v => {
                const next = !v;
                if (next) setShowTicker(false); // 与播报互斥，共用标题右侧空间
                return next;
              })}
              className="flex items-center justify-center bg-app-card border border-app-border rounded-md transition-all w-7 h-7 shrink-0 text-app-subtext hover:text-app-text hover:border-app-border"
              title={`${showCapitalStats ? '隐藏' : '显示'}资金概况（仓位 ${accountSummary.ratio.toFixed(1)}%）`}
            >
              <svg width={18} height={18} viewBox="0 0 20 20" className="block">
                <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="2" className="text-app-border" />
                <circle
                  cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                  strokeDasharray={`${(Math.min(Math.max(accountSummary.ratio, 0), 100) / 100) * 43.98} 43.98`}
                  transform="rotate(-90 10 10)"
                />
              </svg>
            </button>
            {memoButton}
            {actionButtons}
            </>)}
          </div>
        </div>
      </div>
      <div className="flex-1 min-h-0 flex justify-center">
        <div className="relative w-full h-full" style={{ maxWidth: effectiveMaxWidth }}>
          <div
            ref={tableCardRef}
            className="bg-app-card border border-app-border rounded-xl overflow-hidden shadow-sm w-full h-full flex flex-col min-h-0"
          >
          <div 
            ref={scrollContainerRef}
            className="flex-1 min-h-0 overflow-auto custom-scrollbar"
            style={{ 
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
              msOverflowStyle: 'none'
            }}
          >
            <style>{`
              .custom-scrollbar::-webkit-scrollbar {
                display: none;
              }
              html, body {
                scrollbar-width: none;
                -ms-overflow-style: none;
              }
              html::-webkit-scrollbar, body::-webkit-scrollbar {
                display: none;
              }
            `}</style>
            <table className="text-sm border-separate border-spacing-0" style={{ tableLayout: 'fixed', width: 'max-content' }}>
            <colgroup>
              <col style={{ width: '36px' }} />
              {(cols.includes('code') || cols.includes('name')) && <col style={{ width: '90px' }} />}
              {cols.includes('dividendRate') && <col style={{ width: '70px' }} />}
              {cols.includes('price') && <col style={{ width: '60px' }} />}
              {cols.includes('changePercent') && <col style={{ width: '55px' }} />}
              {bollPositionOrder.map(g => g === 'position'
                ? cols.includes('position') && (
                  <React.Fragment key="col-position">
                    <col style={{ width: '56px' }} />
                    <col style={{ width: '56px' }} />
                    <col style={{ width: '64px' }} />
                    <col style={{ width: '56px' }} />
                  </React.Fragment>
                )
                : (
                  <React.Fragment key="col-boll">
                    <col style={{ width: '65px' }} />
                    <col style={{ width: '65px' }} />
                    <col style={{ width: '65px' }} />
                  </React.Fragment>
                ))}
              {dividendYearCols.map(yearCol => <col key={yearCol} style={{ width: '50px' }} />)}
              <col style={{ width: '60px' }} />
            </colgroup>
            <thead className="sticky top-0 z-30 overflow-hidden">
              <tr className="bg-app-input">
                <th
                  className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border sticky left-0 z-20 cursor-pointer select-none whitespace-nowrap bg-app-input"
                  rowSpan={2}
                  onClick={() => handleSortModeChange(sortMode === 'tag' ? 'default' : 'tag')}
                >
                  标签
                </th>
                {(cols.includes('code') || cols.includes('name')) && <th
                  className="px-2 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border bg-app-input whitespace-nowrap sticky left-[36px] z-10 cursor-pointer select-none"
                  onClick={() => setShowNickname(prev => !prev)}
                  title="点击在股票名称/代号之间切换"
                >{showNickname ? '代号' : '股票名称'}</th>}
                {cols.includes('dividendRate') && (
                  <th
                    className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border bg-app-input whitespace-nowrap cursor-pointer select-none"
                    onClick={() => handleDivRateSortClick()}
                    title="点击切换排序：股息率高→低 / 下方高百分比高→低"
                  >
                    股息率
                  </th>
                )}
                {cols.includes('price') && <th
                  className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border bg-app-input whitespace-nowrap cursor-pointer select-none"
                  onClick={() => setPriceSubMode(m => m === 'range' ? 'diff' : 'range')}
                  title="点击切换下方展示：最低-最高 / 相对现价（收盘价）的差值"
                >价格</th>}
                {cols.includes('changePercent') && <th className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border bg-app-input whitespace-nowrap cursor-pointer select-none" onClick={() => handleChangePctSortClick()}>涨跌幅</th>}
                {bollPositionOrder.map(g => g === 'position' ? (
                  cols.includes('position') && <th
                    key="head-position"
                    colSpan={4}
                    className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider bg-app-input whitespace-nowrap border-b border-app-border border-r border-app-border"
                  >
                    <span className="inline-flex items-center justify-center gap-1">
                      <span>持仓</span>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); togglePositionBollOrder(); }}
                        className="p-0.5 rounded hover:bg-app-card transition-colors"
                        title="交换「持仓」与「BOLL」两列的位置"
                      >
                        <ArrowLeftRight size={10} />
                      </button>
                    </span>
                  </th>
                ) : (
                <th
                key="head-boll"
                className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border bg-app-input whitespace-nowrap"
                colSpan={3}
              >
                <div className="flex items-center justify-center gap-1">
                  <span>BOLL</span>
                  {histDate ? (
                    <span
                      onClick={openHistPicker}
                      className="text-[9px] font-mono cursor-pointer select-none text-indigo-400 hover:opacity-80"
                      title={`历史数据截止日：${histDate}（点击切换/退出历史模式）`}
                    >{histDate}</span>
                  ) : (() => {
                    const t = getBollFullFetchTime(apiSource);
                    return t ? (
                      <span
                        onClick={openHistPicker}
                        className="text-[9px] text-app-subtext cursor-pointer select-none hover:text-app-text"
                        title="点击选择历史日期，以该日为截止日展示"
                      >{formatRelativeTime(t)}</span>
                    ) : (
                      <span
                        onClick={openHistPicker}
                        className="text-[9px] text-app-subtext cursor-pointer select-none hover:text-app-text"
                        title="点击选择历史日期，以该日为截止日展示"
                      >--</span>
                    );
                  })()}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isRefreshingBoll) cancelBollRefresh();
                      else fetchAllBoll('点击「布林线」列头刷新按钮', { manual: true });
                    }}
                    className="p-0.5 hover:bg-app-card rounded transition-colors"
                    title={(() => {
                      // 与设置页「全量刷新」同一取值来源（getBollFullFetchTime）
                      const last = getBollFullFetchTime(apiSource);
                      const lastText = last ? formatCacheTime(last) : '从未全量刷新';
                      const base = isRefreshingBoll
                        ? '取消刷新（停止后续请求）'
                        : hasStaleBoll
                          ? '当前展示的是过期的 BOLL 缓存（深色底单元格），点击重新拉取'
                          : '刷新所有BOLL数据';
                      const lockTip = !isRefreshingBoll && bollAutoFetchLocked
                        ? '自动刷新已锁定（刷新页面 / 刷新股价都不会自动拉取），点击刷新可解锁'
                        : '';
                      return `${base}${lockTip ? `\n${lockTip}` : ''}\n上次全量刷新：${lastText}`;
                    })()}
                  >
                    {isRefreshingBoll ? (
                      <RefreshCw size={10} className="animate-spin" />
                    ) : bollAutoFetchLocked ? (
                      // 已锁定自动刷新：用锁图标替换刷新图标，颜色提示「已上锁」
                      <Lock size={10} />
                    ) : hasStaleBoll ? (
                      <AlertTriangle size={10} />
                    ) : (
                      <RefreshCw size={10} />
                    )}
                  </button>
                </div>
              </th>
                ))}
                {dividendYearCols.length > 0 && <th
                  colSpan={dividendYearCols.length + 1}
                  className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider border-b border-app-border border-r border-app-border bg-app-input whitespace-nowrap"
                >
                  <div className="flex items-center justify-center gap-1 whitespace-nowrap">
                    <span>分红</span>
                    <button
                      onClick={handleFetchAllDividends}
                      disabled={isFetchingDividends || stocks.length === 0}
                      className="p-0.5 hover:bg-app-card rounded transition-colors disabled:opacity-50"
                      title="批量获取全年分红（同花顺 F10）"
                    >
                      <RefreshCw size={10} className={isFetchingDividends ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </th>}
                <th className="px-1 py-2 text-center text-xs uppercase font-bold text-app-subtext tracking-wider bg-app-input whitespace-nowrap border-b border-app-border" rowSpan={2}>操作</th>
              </tr>
              <tr className="bg-app-input">
                {(cols.includes('code') || cols.includes('name')) && <th
                  className="px-2 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border sticky left-[36px] z-10 cursor-pointer select-none hover:bg-app-card transition-colors"
                  onClick={() => setNameSubMode(m => m === 'tags' ? 'code' : 'tags')}
                  title="点击在状态标签/代码之间切换"
                >{nameSubMode === 'tags' ? '状态' : '代码'}</th>}
                {cols.includes('dividendRate') && <th colSpan={1} ref={periodCellRef} className="w-[70px] min-w-[70px] max-w-[70px] overflow-hidden px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border whitespace-nowrap cursor-pointer select-none" title={`股息率列按${divRatePeriod === 'daily' ? '日' : divRatePeriod === 'weekly' ? '周' : '月'}线周期（${dailyChartRange}条）计算下方历史比例；滚轮可调条数，长按恢复默认 250`}
                    onPointerDown={startPeriodLongPress}
                    onPointerUp={stopPeriodLongPress}
                    onPointerLeave={stopPeriodLongPress}
                    onPointerCancel={stopPeriodLongPress}
                    onClick={guardPeriodClick}
                  >
                    <span>{dailyChartRange}{divRatePeriod === 'daily' ? '日' : divRatePeriod === 'weekly' ? '周' : '月'}</span>
                  </th>}
                {(cols.includes('price') || cols.includes('changePercent')) && <th colSpan={(cols.includes('price') ? 1 : 0) + (cols.includes('changePercent') ? 1 : 0)} className="px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border whitespace-nowrap select-none"
                    // 长按热区扩大到整个单元格：在时间文字或按钮上按下都能进入自动刷新
                    {...autoHold.bind}
                    onClick={guardAutoHoldClick}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (!autoRefreshOn) autoHold.trigger();
                    }}
                    style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
                  >
                    <div className="flex items-center justify-center gap-1 translate-x-[10px]">
                      {histDate ? (
                        <span
                          onClick={(e) => { if (guardAutoHoldClick(e)) return; openHistPicker(e); }}
                          className="font-mono text-indigo-400 cursor-pointer select-none hover:opacity-80"
                          title={`历史数据截止日：${histDate}（点击切换/退出历史模式）`}
                        >{histDate}</span>
                      ) : (
                        <span
                          onClick={(e) => { if (guardAutoHoldClick(e)) return; openHistPicker(e); }}
                          className="cursor-pointer select-none hover:text-app-text"
                          title="点击选择历史日期，以该日收盘价作为实时限价数据展示"
                        >{latestUpdateTime > 0 ? formatRelativeTime(latestUpdateTime) : '--'}</span>
                      )}
                      <button
                        onClick={(e) => {
                          if (guardAutoHoldClick(e)) return;                             // 长按触发后吞掉这次 click
                          if (autoRefreshOn) { setAutoRefreshOn(false); return; }        // 自动模式下点击 = 取消自动刷新
                          // 刷新股价后顺带补拉已过期的 BOLL（缓存判定在 ensureBatch 内：全部新鲜则不产生任何请求）
                          void handleRefreshAll(false).then(() => fetchAllBoll('点击「价格」列头刷新（补拉过期 BOLL）'));
                        }}
                        disabled={!autoRefreshOn && isRefreshing.size > 0}
                        className="p-0.5 hover:bg-app-card rounded transition-colors disabled:opacity-50"
                        title={autoRefreshOn
                          ? `自动刷新中（间隔 ${autoRefreshInterval || 60} 秒），点击取消`
                          : '点击刷新所有股价；长按进入自动刷新'}
                      >
                        <RefreshCw size={10} className={autoRefreshOn
                          ? 'animate-spin text-indigo-400'
                          : (isRefreshing.size > 0 ? 'animate-spin' : '')} />
                      </button>
                    </div>
                  </th>}
                {bollPositionOrder.map(g => g === 'position' ? (
                  cols.includes('position') && <React.Fragment key="sub-position">
                  <th
                    className="w-[56px] px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border select-none"
                  >
                    股息率
                  </th>
                  <th
                    className="w-[56px] px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border cursor-pointer select-none hover:bg-app-card transition-colors"
                    onClick={toggleCostDisplayMode}
                    title={costDisplayMode === 'breakeven' ? '当前显示回本价，点击切换为持仓成本' : '当前显示持仓成本，点击切换为回本价'}
                  >
                    {costDisplayMode === 'breakeven' ? '回本' : '成本'}
                  </th>
                  <th
                    className="w-[64px] px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border cursor-pointer select-none hover:bg-app-card transition-colors"
                    onClick={handlePositionAmountSortClick}
                    title="点击切换排序：持仓总金额高→低 / 低→高"
                  >
                    仓位
                  </th>
                  <th
                    className="w-[56px] px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border cursor-pointer select-none hover:bg-app-card transition-colors"
                    onClick={handleTradePctSortClick}
                    title="点击切换排序：挂单在前 / 买单在前 / 卖单在前"
                  >
                    交易
                  </th>
                  </React.Fragment>
                ) : (
                  <React.Fragment key="sub-boll">
                <th className="px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border cursor-pointer select-none hover:bg-app-card transition-colors" onClick={() => handleBollSortClick('daily')}>日线</th>
                <th className="px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border cursor-pointer select-none hover:bg-app-card transition-colors" onClick={() => handleBollSortClick('weekly')}>周线</th>
                <th className="px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border cursor-pointer select-none hover:bg-app-card transition-colors" onClick={() => handleBollSortClick('monthly')}>月线</th>
                  </React.Fragment>
                ))}
                {dividendYearCols.map((yearCol, idx) => (
                  <th key={yearCol} className="px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border">
                    {yearCol === 'dividendLeft' ? dividendYearLeft : dividendYearRight}
                  </th>
                ))}
                {dividendYearCols.length > 0 && <th className="px-1 py-1 text-center text-[10px] font-bold text-app-subtext bg-app-input border-b border-app-border border-r border-app-border whitespace-nowrap w-[62px]">登记日</th>}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:!h-[55px]">
              {sortedStocks.map(stock => (
                <tr 
                    key={stock.id} 
                    data-stock-row={stock.id}
                    data-stock-tag={stock.tag || ''}
                    className={`group border-t border-app-border hover:bg-app-hover transition-colors ${hasOpenPopup(stock.id) ? 'bg-app-hover' : ''}`}
                  >
                  <td 
                    className={`px-1 py-1.5 align-middle sticky left-0 z-20 ${hasOpenPopup(stock.id) ? 'bg-app-hover' : 'bg-app-card'} group-hover:bg-app-hover cursor-pointer touch-none select-none border-r border-app-border transition-colors`}
                    // 长按热区扩大到整个单元格；同时禁用长按选中文字/系统菜单（移动端与长按事件冲突）
                    style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      // iOS 长按约 0.5s 会派发 contextmenu：作为第二条触发路径兜底
                      tagLongPress.trigger(stock);
                    }}
                    // 长按热区 = 整个单元格；判定统一走 useLongPress（不依赖 leave/cancel）
                    {...tagLongPress.bindWith(stock)}
                    onClick={(e) => handleTagClick(e, stock.id)}
                  >
                    <div 
                      className="cursor-pointer group/tag flex justify-center"
                      title="点击编辑标签，长按按标签排序并定位"
                    >
                      {(() => {
                        const displayTag = stock.tag || '-';
                        let style = EMPTY_STYLE;
                        if (stock.tag) {
                          const colorKey = tagColors?.[stock.tag];
                          style = getTagStyle(colorKey);
                        }
                        return (
                          <span className={`inline-flex items-center justify-center w-[20px] h-[20px] rounded text-[9px] font-medium transition-colors border ${style.bg} ${style.text} ${style.border} ${style.hover || ''}`}>
                            {displayTag}
                          </span>
                        );
                      })()}
                    </div>
                  </td>
                  {(cols.includes('code') || cols.includes('name')) && <td 
                    className={`px-1 py-1.5 align-middle sticky left-[36px] z-10 ${hasOpenPopup(stock.id) ? 'bg-app-hover' : 'bg-app-card'} group-hover:bg-app-hover cursor-pointer select-none border-r border-app-border transition-colors hover:bg-app-input/50`}
                    // 名称列要支持长按跳链接（无链接则进编辑态）：禁用长按选中文字/系统菜单，否则移动端会先触发文字选择把长按吃掉
                    style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
                    onContextMenu={(e) => {
                      // 桌面右键：只屏蔽系统菜单，不触发长按动作
                      e.preventDefault();
                      // iOS 长按约 0.5s 会派发 contextmenu：作为第二条触发路径兜底
                      if (editingId !== stock.id) nameLongPress.trigger();
                    }}
                    // 长按热区 = 整个单元格（名称、代码、空白处都算）；判定统一走 useLongPress
                    {...nameLongPress.bindWith(stock)}
                    onClick={(e) => {
                      if (editingId === stock.id) return;
                      // 长按已触发则吞掉紧跟的这次 click，避免同时进入回测/打开弹窗
                      if (nameLongPress.swallowClick()) { e.stopPropagation(); return; }
                      handleStockNameClick(e, stock);
                    }}
                  >
                    <div className="flex items-center justify-center gap-1 w-full">
                      {editingId === stock.id ? (
                        <div className="flex flex-col gap-0.5">
                          {cols.includes('name') && <input
                            type="text"
                            value={[stock.name, getNickname(stock.code, stock.nickname)].filter(Boolean).join('-')}
                            onChange={(e) => {
                              const v = e.target.value;
                              const idx = v.indexOf('-');
                              const newName = idx >= 0 ? v.slice(0, idx) : v;
                              const newNickname = idx >= 0 ? v.slice(idx + 1) : '';
                              onStocksChange(stocks.map(s => {
                                if (s.id !== stock.id) return s;
                                return { ...s, name: newName, nickname: newNickname };
                              }));
                            }}
                            onKeyDown={(e) => { if (e.key === 'Enter') setEditingId(null); }}
                            enterKeyHint="done"
                            placeholder="名称-代号"
                            className="w-full bg-app-input border border-indigo-500 rounded px-0.5 py-0.5 text-[10px] leading-tight text-app-text outline-none text-center"
                            title="股票名称-代号，如：中国平安-星星人"
                          />}
                          {cols.includes('code') && <input
                            type="text"
                            value={stock.link || ''}
                            onChange={(e) => handleUpdateField(stock.id, 'link', e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') setEditingId(null); }}
                            enterKeyHint="done"
                            placeholder="链接"
                            className="w-full bg-app-input border border-indigo-500 rounded px-0.5 py-0.5 text-[9px] leading-tight font-mono text-app-text outline-none text-center"
                          />}
                        </div>
                      ) : nameSubMode === 'tags' ? (
                        <div className="relative flex flex-col items-center justify-center">
                          <span
                            className={`text-[11px] font-bold leading-none cursor-pointer ${stock.link ? 'hover:underline underline-offset-2' : ''} ${getDividendRateColor(getDividendRate(stock), ranges)}`}>{(() => {
                            const raw = showNickname ? (getNickname(stock.code, stock.nickname) || stock.name) : stock.name;
                            const n = raw.replace(/\s/g, '');
                            return n.length > 5 ? n.slice(0, 5) + '…' : n;
                          })()}</span>
                          {(() => {
                            const tags = getLatestDayTags(stock);
                            if (tags.length === 0) return null;
                            return (
                              <div className="mt-1.5 w-full">
                                <div className="flex flex-wrap items-center justify-center gap-0.5 gap-y-0.5 px-0.5 leading-none">
                                  {tags.map(t => (
                                    <span key={t.key} className={`inline-flex shrink-0 items-center justify-center rounded text-[8px] font-medium border px-0.5 py-px whitespace-nowrap ${t.cls}`}>{t.text}</span>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      ) : (
                        <div className="relative flex items-center justify-center h-8 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-bold leading-none cursor-pointer ${stock.link ? 'hover:underline underline-offset-2' : ''} ${getDividendRateColor(getDividendRate(stock), ranges)}`}>{(() => {
                            const raw = showNickname ? (getNickname(stock.code, stock.nickname) || stock.name) : stock.name;
                            const n = raw.replace(/\s/g, '');
                            return n.length > 5 ? n.slice(0, 5) + '…' : n;
                          })()}</span>
                          <span className="font-mono text-[8px] leading-none text-app-rowtext absolute bottom-0 left-0 right-0 text-center" style={{ opacity: 0.6 }}>{getDisplayCode(stock.code)}</span>
                        </div>
                      )}
                    </div>
                  </td>}
                  {cols.includes('dividendRate') && <td
                    data-divrate-cell
                    onClick={(e) => handleDivRateInfoClick(e, stock)}
                    onMouseEnter={(e) => handleDivRateInfoEnter(e, stock)}
                    onMouseLeave={handleDivRateInfoLeave}
                    className={`w-[70px] min-w-[70px] max-w-[70px] overflow-hidden px-1 py-1.5 text-center border-r border-app-border cursor-pointer transition-colors hover:bg-app-input/50`}
                    title=""
                  >
                    <div className="flex flex-col items-center leading-tight gap-px w-full overflow-hidden">
                      <span className={`font-mono text-xs font-bold ${getDividendRateColor(getDividendRate(stock), ranges)}`}>
                        {getDividendRate(stock) > 0 ? formatPercent(getDividendRate(stock)) : '--'}
                      </span>
                      {(() => {
                        const cur = getDividendRate(stock);
                        if (cur <= 0) return null;
                        const boll = stockBollMap.get(stock.id);
                        const klines = divRatePeriod === 'daily' ? boll?.daily?.klines : divRatePeriod === 'weekly' ? boll?.weekly?.klines : boll?.monthly?.klines;
                        const ratio = calcDivRateHistoryRatio(stock, klines, cur);
                        const rangeRatio = calcDivRateRangeRatio(stock, klines);
                        if (ratio === null && rangeRatio === null) return null;
                        return (
                          <span className="font-mono text-[9px] text-app-rowtext">
                            {rangeRatio !== null ? `${Math.round(rangeRatio)}-${Math.round(ratio ?? 0)}%` : (ratio !== null ? `${Math.round(ratio)}%` : '--')}
                          </span>
                        );
                      })()}
                      {(() => {
                        const boll = stockBollMap.get(stock.id);
                        const klines = divRatePeriod === 'daily' ? boll?.daily?.klines : divRatePeriod === 'weekly' ? boll?.weekly?.klines : boll?.monthly?.klines;
                        const { maxPrice, minPrice } = calcDivRateSubPrices(stock, klines);
                        if (maxPrice === null && minPrice === null) return null;
                        return (
                          <span className="font-mono text-[8px] text-app-rowtext">
                            {minPrice !== null ? formatPrice(minPrice, stock.name) : '-'}-{maxPrice !== null ? formatPrice(maxPrice, stock.name) : '-'}
                          </span>
                        );
                      })()}
                    </div>
                  </td>}
                  {cols.includes('price') && <td
                    onMouseEnter={(e) => handleMktInfoEnter(e, stock)}
                    onMouseLeave={handleMktInfoLeave}
                    onTouchStart={handleMktInfoTouchStart}
                    onClick={(e) => handleMktInfoClick(e, stock)}
                    className={`px-1 py-1.5 text-center border-r border-app-border cursor-pointer transition-colors hover:bg-app-input/50`}
                    title=""
                  >
                    {(() => {
                      // 昨收价：由展示口径的现价/涨跌幅推导（历史模式下随截止日同步），与行情浮窗同一参考价
                      const prevClose = prevCloseFromChange(stock.price, stock.changePercent);
                      return (
                        <div className="flex flex-col items-center leading-tight gap-px">
                          {/* 第一行：现价/收盘价（字号最大，带涨跌色与刷新失败图标） */}
                          <div className="flex items-center justify-center gap-0.5">
                            <span className={`font-mono text-xs font-bold ${priceVsPrevCloseBrandCls(stock.price, prevClose)}`}>
                              {formatPrice(stock.price, stock.name)}
                            </span>
                            {refreshFailed.has(stock.id) && (
                                  <span onClick={(e) => { e.stopPropagation(); handleRefreshPrice(stock.id); }} className="cursor-pointer text-brand-yellow hover:opacity-80" title="重新刷新股价"><RefreshCw size={10} /></span>
                                )}
                          </div>
                          {/* 第二行：当日最高价（差值模式下为高于现价/收盘价的幅度），历史模式下 high 由 displayStocks 按截止日投影；
                              着色判定复用「价格 vs 前一交易日收盘价」，配色方案与第一行现价行一致（brand 红绿）。
                              字重 800（extrabold）：Roboto Mono 字重上限为 700，超出档位会被浏览器回落到最接近的 700 */}
                          <span className={`font-mono font-extrabold text-[9px] ${priceVsPrevCloseBrandCls(stock.high, prevClose)}`}>
                            {priceSubMode === 'diff'
                              ? formatPrice(stock.high - stock.price, stock.name)
                              : formatPrice(stock.high, stock.name)}
                          </span>
                          {/* 第三行：当日最低价（差值模式下为低于现价/收盘价的幅度，与第二行合起来即当日的上下波动幅度），着色同一判定；
                              字号与第二行一致（9px），字重 normal(400) 比第二行轻，形成视觉层级 */}
                          <span className={`font-mono font-normal text-[9px] ${priceVsPrevCloseBrandCls(stock.low, prevClose)}`}>
                            {priceSubMode === 'diff'
                              ? formatPrice(stock.price - stock.low, stock.name)
                              : formatPrice(stock.low, stock.name)}
                          </span>
                        </div>
                      );
                    })()}
                  </td>}
                  {cols.includes('changePercent') && <td
                    onMouseEnter={(e) => handleListSrHoverEnter(e, stock, 'openTrade')}
                    onMouseLeave={() => handleListSrHoverLeave()}
                    onTouchStart={handleListSrTouchStart}
                    onClick={(e) => handleListSrClick(e, stock, true, 'openTrade')}
                    className={`px-1 py-1.5 text-center border-r border-app-border cursor-pointer transition-colors hover:bg-app-input/50`}
                    title=""
                  >
                    {(() => {
                      // 昨收价：与价格列同一参考价口径（由展示口径的现价/涨跌幅推导，历史模式下随截止日同步）
                      const prevClose = prevCloseFromChange(stock.price, stock.changePercent);
                      // 最高价涨幅 / 最低价跌幅：派生百分比统一走 indicators 的共享计算（SSOT），不在此另写算式
                      const highPct = changePctVsPrevClose(stock.high, prevClose);
                      const lowPct = changePctVsPrevClose(stock.low, prevClose);
                      const pctText = (p: number | null) => p == null ? '-' : `${p > 0 ? '+' : ''}${formatPercent(p)}`;
                      return (
                        <div className="flex flex-col items-center leading-tight gap-px">
                          {/* 第一行：现价/收盘价涨跌幅（字号最大）；平盘走共享判定的中性色，不再当作上涨标红 */}
                          <span className={`font-mono text-xs font-bold ${priceVsPrevCloseBrandCls(stock.price, prevClose)}`}>
                            {stock.changePercent > 0 ? '+' : ''}{formatPercent(stock.changePercent)}
                          </span>
                          {/* 第二行：当日最高价的涨幅（着色判定与价格列第二行同源，字重 800 → Roboto Mono 回落至 700） */}
                          <span className={`font-mono font-extrabold text-[9px] ${priceVsPrevCloseBrandCls(stock.high, prevClose)}`}>
                            {pctText(highPct)}
                          </span>
                          {/* 第三行：当日最低价的跌幅（着色判定与价格列第三行同源，字号与第二行一致，字重 normal(400) 形成层级） */}
                          <span className={`font-mono font-normal text-[9px] ${priceVsPrevCloseBrandCls(stock.low, prevClose)}`}>
                            {pctText(lowPct)}
                          </span>
                        </div>
                      );
                    })()}
                  </td>}
                  {bollPositionOrder.map(g => g === 'position' ? (
                    cols.includes('position') && (() => {
                    // 持仓口径统一走 getPositionView（与交易弹窗、持仓浮窗同一套计算）
                    const position = getPositionView(stock);
                    const shares = position.shares;
                    const cost = position.cost;
                    const dividend = getDividendForYear(stock, getSelectedYear(stock)) || 0;
                    const yieldPct = shares > 0 && cost > 0 && dividend > 0
                      ? ((dividend / cost) * 100).toFixed(2) + '%'
                      : '-';
                    const sharesText = shares > 0
                      ? `${Number.isInteger(shares) ? shares : shares.toFixed(2)}股`
                      : '-';
                    // 展示口径：持仓成本 或 回本价（回本价同样由 getPositionView 统一给出）
                    const breakEvenCost = position.breakEven;
                    const shownCost = costDisplayMode === 'breakeven' && breakEvenCost > 0 ? breakEvenCost : cost;
                    // 与列表其它价格列同口径：ETF 保留 3 位小数，股票 2 位
                    const costText = shownCost > 0 ? formatPrice(shownCost, stock.name) : '-';
                    const costColor = shownCost > 0 ? (shownCost > (stock.price || 0) ? 'text-brand-green' : 'text-brand-red') : 'text-app-subtext';
                    const positionPct = shownCost > 0 && stock.price > 0 ? ((stock.price - shownCost) / shownCost) * 100 : 0;
                    const positionPctStr = shownCost > 0 && stock.price > 0 ? `${positionPct >= 0 ? '+' : ''}${positionPct.toFixed(2)}%` : '';
                    // 股息率差值：基于成本的股息率 - 基于现价的股息率
                    const costYield = dividend > 0 && cost > 0 ? (dividend / cost) * 100 : null;
                    const priceYield = dividend > 0 && (stock.price || 0) > 0 ? (dividend / (stock.price || 0)) * 100 : null;
                    const yieldDiff = costYield != null && priceYield != null ? costYield - priceYield : null;
                    const yieldDiffStr = yieldDiff != null ? `${yieldDiff >= 0 ? '+' : ''}${yieldDiff.toFixed(2)}%` : '';
                    const showCostPct = shownCost > 0 && stock.price > 0;
                    const totalAmount = shares > 0 && cost > 0 ? `¥${Math.round(shares * cost).toLocaleString()}` : '-';
                    const hasPosition = shares > 0 || cost > 0;
                    // 仓位占比：本股票金额 / 股票页账户总资金（stockTotalCapital），而非已投入持仓总额
                    const myAmt = shares > 0 && cost > 0 ? shares * cost : 0;
                    const positionRatioStr = myAmt > 0 && (stockTotalCapital || 0) > 0 ? `${((myAmt / stockTotalCapital) * 100).toFixed(1)}%` : '';
                    // 子列1：恒常展示股息率
                    const col1 = (
                      <td
                            className="w-[56px] px-1 py-1.5 text-center border-r border-app-border"
                      >
                        {hasPosition ? (
                          <div className="flex flex-col items-center leading-tight gap-px">
                            <span className="font-mono text-[11px] whitespace-nowrap text-app-rowtext">{yieldPct}</span>
                            <span className={`font-mono text-[10px] ${costColor}`}>{yieldDiffStr}</span>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] whitespace-nowrap text-app-subtext">-</span>
                        )}
                      </td>
                    );
                    // 子列2：恒常展示仓位（总金额 + 份额 + 仓位占比）
                    const colHold = (
                      <td
                            className="w-[64px] px-1 py-1.5 text-center border-r border-app-border"
                      >
                        {hasPosition ? (
                          <div className="flex flex-col items-center leading-tight gap-px">
                            <span className="font-mono text-[10px] whitespace-nowrap text-app-rowtext">{totalAmount}</span>
                            <span className="font-mono text-[9px] text-app-rowtext">{sharesText}</span>
                            <span className="font-mono text-[8px] font-semibold whitespace-nowrap text-app-rowtext">{positionRatioStr || '\u00A0'}</span>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] whitespace-nowrap text-app-rowtext">-</span>
                        )}
                      </td>
                    );
                    // 子列3：固定展示成本
                    const col2 = (
                      <td
                            className="w-[56px] px-1 py-1.5 text-center border-r border-app-border cursor-pointer"
                        onMouseEnter={(e) => { if (editingId !== stock.id && hasPosition) handlePositionInfoEnter(e, stock); }}
                        onMouseLeave={handlePositionInfoLeave}
                        onTouchStart={handlePositionInfoTouchStart}
                        onClick={(e) => { if (editingId !== stock.id && hasPosition) handlePositionInfoClick(e, stock); }}
                      >
                        {showCostPct ? (
                          <div className="flex flex-col items-center leading-tight gap-px">
                            <span className="font-mono text-[11px] whitespace-nowrap text-app-rowtext">{costText}</span>
                            <span className={`font-mono text-[10px] ${costColor}`}>{positionPctStr}</span>
                          </div>
                        ) : (
                          <span className="font-mono text-[11px] whitespace-nowrap text-app-rowtext">{costText}</span>
                        )}
                      </td>
                    );
                    const col3 = (
                      <td
                            className="w-[56px] px-1 py-1.5 text-center border-r border-app-border cursor-pointer hover:bg-app-input/50 transition-colors"
                        onMouseEnter={(e) => { if (editingId !== stock.id) handleTradeSimpleEnter(e, stock); }}
                        onMouseLeave={handleTradeSimpleLeave}
                        onTouchStart={handleTradeTouchStart}
                        onClick={(e) => { if (editingId !== stock.id) handleTradeInfoClick(e, stock); }}
                      >
                        {(() => {
                          const trades = getTrades(stock);
                          const latest = latestTradeForDisplay(trades);
                          if (!latest) return (
                            <div className="flex flex-col items-center leading-tight gap-px">
                              <span className="font-mono text-[10px]">&nbsp;</span>
                              <span className="text-[9px] text-app-subtext">-</span>
                              <span className="font-mono text-[8px]">&nbsp;</span>
                            </div>
                          );
                          const tradePrice = latest.price;
                          const diffValid = (stock.price || 0) > 0 && tradePrice > 0;
                          // 口径统一由 services/stockTradeOps.tradePriceGapPct 提供（滚动播报共用）
                          const diffNum = tradePriceGapPct(tradePrice, stock.price || 0);
                          const priceDiffPct = diffNum != null ? `${diffNum >= 0 ? '+' : ''}${diffNum.toFixed(2)}%` : '';
                          const isSellFilled = latest.side === 'sell' && latest.status === 'filled';
                          const isBuyFilled = latest.side === 'buy' && latest.status === 'filled';
                          const isPending = latest.status === 'pending';
                          // 「可能已成交」仅按现价对比挂单价判断：挂买现价<=挂单价、挂卖现价>=挂单价 → 可能触发
                          let likelyFill = false;
                          if (isPending && latest.price > 0 && (stock.price || 0) > 0) {
                            likelyFill = latest.side === 'buy' ? stock.price <= latest.price : stock.price >= latest.price;
                          }
                          const pctColor = diffNum != null && isSellFilled && diffNum < 0 ? 'text-brand-green'
                            : diffNum != null && isBuyFilled && diffNum > 0 ? 'text-brand-red'
                            : diffNum != null && isPending && likelyFill ? 'text-orange-400'
                            : 'text-app-rowtext';
                          return (
                            <div className="flex flex-col items-center leading-tight gap-px">
                              <span className="font-mono text-[10px] whitespace-nowrap text-app-rowtext">{formatPrice(latest.price, stock.name)}</span>
                              <span className={`text-[9px] font-bold whitespace-nowrap ${tradeStatusColor(latest)}`}>{tradeStatusLabel(latest)}</span>
                              {priceDiffPct && <span className={`font-mono text-[8px] font-semibold whitespace-nowrap ${pctColor}`}>{priceDiffPct}</span>}
                            </div>
                          );
                        })()}
                      </td>
                    );
                    return (
                      <React.Fragment key="position-cols">
                        {col1}
                        {col2}
                        {colHold}
                        {col3}
                      </React.Fragment>
                    );
                  })()
                  ) : (
                  (() => {
                    const bollInfo = stockBollMap.get(stock.id);
                    const price = stock.price || 0;
                    const periods: { key: BollPeriod; data: BollData | null }[] = [
                      { key: 'daily', data: !stock.bollHidden ? (bollInfo?.daily ?? null) : null },
                      { key: 'weekly', data: !stock.bollHidden ? (bollInfo?.weekly ?? null) : null },
                      { key: 'monthly', data: !stock.bollHidden ? (bollInfo?.monthly ?? null) : null },
                    ];
                    return periods.map(({ key, data }, idx) => {
                      // 过期缓存的视觉标记：拉取时间早于最近收盘落定时点（或本次拉取失败沿用旧值）
                      const isStaleBoll = !!data && data.fetchedAt > 0 && data.fetchedAt < bollStaleBeforeMs;
                      const pos = getBollPosition(data, price);
                      const bandColor = pos?.band === 'upper' ? 'text-brand-red' : pos?.band === 'lower' ? 'text-brand-green' : 'text-blue-500';
                      const percentStr = pos ? `${pos.percent >= 0 ? '+' : ''}${pos.percent.toFixed(2)}%` : '-';
                      // 箭头档位 / 反向箭头判定统一走 bollService 的共享实现（SSOT），此处不再重复阈值判定
                      const display = pos ? classifyBollBandDisplay(pos.band, pos.percent) : null;
                      // 连续天数（仅日线）：数字展示与悬停解释同源，都来自 explainBollBandStreak。
                      // 最新一根出现可见反向箭头时 streak 归零（展示守卫）；band 为日中时不参与统计，
                      // 但 steps 明细与 target 无关，仍算出 explain 供浮窗无条件展示明细（target 传 'upper' 占位）。
                      const explain: BollStreakExplain | null = key === 'daily' && pos
                        ? explainBollBandStreak(data?.klines, pos.band === 'mid' ? 'upper' : pos.band)
                        : null;
                      // 日中不参与统计：单元格数字恒为 0（explain 仅供浮窗明细，不进单元格展示）
                      const streak = pos && pos.band !== 'mid' ? explain?.streak ?? 0 : 0;
                      // 数字 + 轨道标签 + 箭头位置统一由共享实现拼装（SSOT）：数字写在「日上/日下」前面
                      const parts = pos && display ? buildBollBandTextParts(key, pos.band, display, streak) : null;
                      // 轨道自身价格：常驻展示，置于首行（着色与轨道标签一致）
                      const bandValue = pos && data ? (pos.band === 'upper' ? data.upper : pos.band === 'lower' ? data.lower : data.mid) : undefined;
                      const cellInner = pos ? (
                        <div className="flex flex-col items-center leading-tight">
                          <span className={`text-[11px] font-bold ${bandColor}`}>{parts?.streakText ? <span className="text-[10px] font-semibold mr-0.5">{parts.streakText}</span> : ''}{parts?.arrowBefore}{parts?.label}{parts?.arrowAfter}</span>
                          {bandValue != null && <span className={`font-mono text-[10px] font-normal ${bandColor}`}>{formatPrice(bandValue, stock.name)}</span>}
                          <span className="font-mono text-[10px] text-app-rowtext">{percentStr}</span>
                        </div>
                      ) : null;
                      return (
                        <td key={key}
                          title={isStaleBoll ? `过期的 BOLL 缓存（上次拉取 ${formatCacheTime(data?.fetchedAt ?? 0)}），点击刷新` : undefined}
                          className={`px-1 py-1.5 text-center cursor-pointer ${isStaleBoll ? STALE_BOLL_CLS : 'hover:bg-app-input/50'} ${idx < 2 ? 'border-r border-app-border' : 'border-r border-app-border'}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const popupW = 340;
                            const popupH = window.innerHeight * 2 / 3;
                            const centerY = window.innerHeight / 2;
                            let top = centerY - popupH / 2;
                            top = Math.max(12, Math.min(top, window.innerHeight - popupH - 12));
                            setBollPeriod(key);
                            setDividendRateChartRange(120);
                            setShowRatesId(stock.id);
                            setRatesCenterToggle(false); // 新弹窗默认显示网格模式
                            setRatesCenterHover(false);
                            setRatesPopupPos({
                              top,
                              left: Math.min(Math.max(12, rect.right + 8), window.innerWidth - popupW - 12)
                            });
                            setBollData(null);
                            setBollError(null);
                            if (!stock.bollHidden) {
                              // 与其它控件一致，不区分模式：统一向数据中心要数据。
                              // 历史模式下数据中心直接返回按截止日投影（截断至该日）的数据，不发请求。
                              const popupLogCtx = requestLogService.beginBatch('打开 BOLL 弹窗：1 只股票 · 1 条请求');
                              priceBureau.fetchAndAbsorb(stock.code, key, apiSource, bollAdjust, popupLogCtx).then(result => {
                                setBollData(priceBureau.getTodayBoll(stock.code, key));
                                setBollError(result.error || null);
                              });
                            }
                          }}
                        >
                          {pos ? (
                            // 仅日线单元格挂解释浮窗：长按展示"为什么是这个计数 / 为什么没有计数"的带数据说明
                            key === 'daily' ? (
                              <BollStreakTip explain={explain} pos={pos} period={key} fmtPrice={(v) => formatPrice(v, stock.name)}>
                                {cellInner}
                              </BollStreakTip>
                            ) : cellInner
                          ) : (
                            <span className="text-app-subtext text-[11px]">-</span>
                          )}
                        </td>
                      );
                    });
                  })()
                  ))}
                  {dividendYearCols.map((yearCol, idx) => {
                    const year = yearCol === 'dividendLeft' ? dividendYearLeft : dividendYearRight;
                    const value = getDividendForYear(stock, year);
                    const isSelected = getSelectedYear(stock) === year;
                    const otherYear = yearCol === 'dividendLeft' ? dividendYearRight : dividendYearLeft;
                    const otherValue = getDividendForYear(stock, otherYear);
                    const selectedColor = value > otherValue ? 'text-brand-red' : value < otherValue ? 'text-brand-green' : 'text-blue-400';
                    return (
                      <td key={yearCol} className="px-1 py-1.5 text-center cursor-pointer border-r border-app-border" onClick={() => {
                        if (editingId !== stock.id) {
                          onStocksChange(stocks.map(s => s.id === stock.id ? { ...s, selectedDividendYear: year } : s));
                        }
                      }}>
                        {editingId === stock.id ? (
                          <input
                            type="number"
                            value={value}
                            onChange={(e) => handleUpdateField(stock.id, yearCol as keyof StockEntry, parseFloat(e.target.value) || 0)}
                            onKeyDown={(e) => { if (e.key === 'Enter') setEditingId(null); }}
                            enterKeyHint="done"
                            step="0.01"
                            className="w-full bg-app-input border border-indigo-500 rounded px-0.5 py-0.5 text-[10px] leading-tight font-mono text-app-text outline-none text-center"
                          />
                        ) : value === 0 ? (
                          // 0 派息无展示意义，统一显示「-」（不再显示 0.000）
                          <span className="font-mono text-xs font-normal text-app-subtext">-</span>
                        ) : (
                          <span className={`font-mono text-xs font-normal ${isSelected ? selectedColor : 'text-app-rowtext'}`}>{formatPrice(value, stock.name)}</span>
                        )}
                      </td>
                    );
                  })}
                  {dividendYearCols.length > 0 && (
                    <td className="px-1 py-1.5 text-center border-r border-app-border w-[62px]">
                      {(() => {
                        if (!stock.registerDate) return <span className="text-app-subtext">-</span>;
                        const today = new Date();
                        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                        const regDate = new Date(stock.registerDate);
                        const isToday = stock.registerDate === todayStr;
                        const isFuture = !isToday && regDate >= today;
                        const parts = stock.registerDate.split('-');
                        const dateLabel = `${parseInt(parts[1])}月${parseInt(parts[2])}日`;
                        const dateColor = isToday ? 'text-brand-red' : isFuture ? 'text-orange-400' : 'text-app-rowtext';
                        return (
                          <span
                            className={`font-mono text-xs cursor-pointer hover:underline decoration-dotted underline-offset-2 ${dateColor}`}
                            title="点击查看该股分红明细"
                            onClick={(e) => { e.stopPropagation(); openRegDatePanel(stock, e.currentTarget); }}
                          >
                            {dateLabel}
                          </span>
                        );
                      })()}
                    </td>
                  )}
                  <td className="px-1 py-1.5 text-center">
                    <div className="flex items-center justify-center gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleEyeClick(stock);
                        }}
                        {...eyeLongPress.bindWith(stock)}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          eyeLongPress.bindWith(stock).onPointerDown(e);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          eyeLongPress.trigger();
                        }}
                        className={`p-0.5 rounded transition-colors select-none ${stock.bollHidden ? 'text-gray-500 hover:text-app-text' : 'text-app-subtext hover:text-app-text'}`}
                        title={`${stock.bollHidden ? '显示布林线' : '隐藏布林线'}（长按切换全部）`}
                      >
                        {stock.bollHidden ? <EyeOff size={12} /> : <Eye size={12} />}
                      </button>
                      {editingId === stock.id ? (
                        <button
                          onClick={() => setEditingId(null)}
                          className="p-0.5 hover:bg-app-input rounded transition-colors"
                          title="保存"
                        >
                          <Check size={12} className="text-brand-green" />
                        </button>
                      ) : (
                        <button
                          onClick={() => beginRowEdit(stock)}
                          className="p-0.5 rounded transition-colors text-app-subtext hover:text-app-text"
                          title="编辑"
                        >
                          <Edit2 size={12} />
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeletingStockId(stock.id);
                        }}
                        className={`p-0.5 rounded transition-colors ${deletingStockId === stock.id ? 'bg-red-500/20 text-red-400' : 'text-app-subtext hover:text-app-text'}`}
                        title="删除"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {stocks.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-app-subtext text-sm">
                    暂无股票数据，点击上方按钮添加股票
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
          </div>
          {/* 右边缘拖拽手柄：热区中心对齐卡片右边界（一半在内、一半在外），调整"列表最大宽度" */}
          <div
            className="absolute right-0 top-0 bottom-0 z-20 w-1.5 translate-x-1/2 cursor-col-resize select-none touch-none before:absolute before:top-0 before:bottom-0 before:left-[calc(50%-1px)] before:w-px before:-translate-x-1/2 before:bg-gradient-to-b before:from-transparent before:via-transparent before:to-transparent before:transition-colors hover:before:via-indigo-500 active:before:via-indigo-500"
            title="拖拽调整列表宽度"
            onPointerDown={handleResizeStart}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
        </div>
      </div>

      {/* 交易备忘录弹窗（入口在右上角按钮栏） */}
      {memoOpen && (
        <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm animate-in fade-in duration-200 flex items-center justify-center p-4" onClick={onMemoClose}>
          <div className="relative w-full max-w-[640px]" onClick={(e) => e.stopPropagation()}>
            <div className="bg-app-card border border-app-border rounded-xl overflow-hidden shadow-2xl flex flex-col">
              <div className="flex items-center justify-between px-3 py-2 border-b border-app-border bg-app-input">
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-bold text-app-subtext tracking-wider uppercase">交易备忘录</span>
                  {memoDirty && (
                    <button
                      onClick={handleMemoUploadClick}
                      disabled={memoUploading}
                      title="上传备忘录到云端"
                      className="p-0.5 text-app-subtext hover:text-app-text transition-colors"
                    >
                      {memoUploading ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <CloudUpload className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-app-rowtext font-mono opacity-60">{formatMemoTime(memoUpdatedAt)}</span>
                  <button
                    onClick={onMemoClose}
                    className="p-0.5 text-app-subtext hover:text-app-text transition-colors cursor-pointer select-none"
                    title="关闭备忘录"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <textarea
                ref={memoBoxRef}
                value={memo || ''}
                onChange={(e) => onMemoChange?.(e.target.value)}
                placeholder="在这里记录备忘内容…"
                rows={4}
                style={{ height: effectiveMemoHeight }}
                className="w-full max-h-[calc(100vh-100px)] bg-app-card text-app-subtext text-[11px] leading-relaxed tracking-wider p-3 outline-none resize-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 transition-all"
              />
            </div>
            {/* 下边缘拖拽手柄：热区中心对齐卡片下边界，调整备忘录高度 */}
            <div
              className="absolute left-0 right-0 bottom-0 z-20 h-1.5 translate-y-1/2 cursor-row-resize select-none touch-none before:absolute before:left-0 before:right-0 before:top-[calc(50%-1px)] before:h-px before:-translate-y-1/2 before:bg-gradient-to-r before:from-transparent before:via-transparent before:to-transparent before:transition-colors hover:before:via-indigo-500 active:before:via-indigo-500"
              title="拖拽调整备忘录高度"
              onPointerDown={handleMemoResizeStart}
              onPointerMove={handleMemoResizeMove}
              onPointerUp={handleMemoResizeEnd}
              onPointerCancel={handleMemoResizeEnd}
            />
          </div>
        </div>
      )}

      {/* 页面底部：版本号与黄金交易切换 */}
      <div className="shrink-0 flex justify-center -mt-2 leading-none">
        <div className="w-full flex justify-end items-center gap-3" style={{ maxWidth: effectiveMaxWidth }}>
          {appVersion && <span className="select-all hover:text-app-text text-white/[0.01] text-[10px] font-mono">{appVersion}</span>}
          {onTogglePage && (
            <button
              onClick={onTogglePage}
              className="select-all hover:text-app-text transition-colors text-white/[0.01] text-[10px] font-mono"
              title="切换到黄金交易模拟"
            >
              [黄金]
            </button>
          )}
        </div>
      </div>

      {/* 备忘录上传失败 toast 提示 */}
      {memoToast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] bg-app-card border border-app-border rounded-lg px-4 py-2 text-xs text-app-text shadow-lg">
          {memoToast}
        </div>
      )}

      {isAdding && createPortal(
        <>
          <div 
            className="fixed inset-0 z-40"
            onClick={closeAddModal}
          />
          <div className={`fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 bg-app-card border border-app-border rounded-xl p-4 shadow-2xl max-w-[calc(100vw-24px)] ${pendingAdd ? 'w-[460px]' : 'w-[320px]'}`}>
            {pendingAdd ? (
              <>
                <div className="flex items-baseline justify-between mb-3">
                  <div className="text-sm font-bold text-app-text">确认添加股票</div>
                  <span className="font-mono text-[10px] text-app-subtext">{pendingAdd.code}</span>
                </div>

                {/* 拉取结果：行情 + 分红：与「登记日」浮窗共用同一份实现 */}
                <StockDividendDetailCard
                  name={pendingAdd.name}
                  price={pendingAdd.price}
                  changePercent={pendingAdd.changePercent}
                  high={pendingAdd.high}
                  low={pendingAdd.low}
                  dividendByYear={pendingAdd.dividendByYear}
                  dividendTotalByYear={pendingAdd.dividendTotalByYear}
                  parentNetProfitByYear={pendingAdd.parentNetProfitByYear}
                  registerDate={pendingAdd.registerDate}
                  currentYear={dividendYearRight}
                />

                {/* 可编辑：名称 / 链接 / 标签 */}
                <div className="space-y-2 mt-3">
                  {/* 名称与链接同一行，各占一半宽度 */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1 min-w-0">
                      <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">股票名称</label>
                      <input
                        type="text"
                        value={pendingAdd.name}
                        onChange={(e) => setPendingAdd(prev => prev ? { ...prev, name: e.target.value } : prev)}
                        placeholder="股票名称"
                        className="w-full bg-app-input border border-app-border rounded-lg px-3 py-2 text-app-text font-mono text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 outline-none transition-all"
                      />
                    </div>
                    <div className="space-y-1 min-w-0">
                      <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">股票链接</label>
                      <input
                        type="text"
                        value={pendingAdd.link}
                        onChange={(e) => setPendingAdd(prev => prev ? { ...prev, link: e.target.value } : prev)}
                        placeholder="可选，如公告链接"
                        className="w-full bg-app-input border border-app-border rounded-lg px-3 py-2 text-app-text font-mono text-xs focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 outline-none transition-all"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">标签</label>
                    <TagEditFields
                      compact
                      value={pendingAdd.tag}
                      onChange={(tag) => setPendingAdd(prev => prev ? { ...prev, tag } : prev)}
                      availableTags={availableTags}
                      tagColors={tagColors}
                      onTagColorChange={handleTagColorChange}
                    />
                  </div>
                </div>

                {/* 拉取进度与错误提示 */}
                {(addStep !== null || addError) && (
                  <div className="mt-3 space-y-1.5">
                    {addStep !== null && (
                      <div className="flex items-center gap-2 text-[11px] text-app-text bg-app-input border border-app-border rounded-lg px-2.5 py-1.5">
                        <RefreshCw size={11} className="animate-spin text-app-subtext shrink-0" />
                        <span>{addStep}</span>
                      </div>
                    )}
                    {addError && (
                      <div className="text-[11px] leading-snug text-brand-red bg-app-input border border-brand-red/30 rounded-lg px-2.5 py-1.5 break-all">
                        <span className="font-bold mr-1">错误</span>{addError}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex gap-2 mt-4">
                  <button
                    onClick={closeAddModal}
                    disabled={addStep !== null}
                    className="px-3 py-2 rounded-lg font-semibold text-sm flex items-center justify-center transform active:scale-[0.98] disabled:opacity-50 border border-app-border text-app-subtext hover:bg-app-input hover:text-app-text"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleRefetchPending}
                    disabled={addStep !== null}
                    title="重新拉取股价与分红"
                    className="flex-1 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1.5 transform active:scale-[0.98] disabled:opacity-50 border border-app-border text-app-subtext hover:bg-app-input hover:text-app-text"
                  >
                    <RefreshCw size={14} className={addStep !== null ? 'animate-spin' : ''} />
                    重新拉取
                  </button>
                  <button
                    onClick={handleConfirmAdd}
                    disabled={addStep !== null}
                    className={`flex-1 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-1.5 transform active:scale-[0.98] disabled:opacity-50 ${PRIMARY_BTN_CLS}`}
                  >
                    <Check size={14} />
                    确认添加
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="text-sm font-bold text-app-text mb-3">添加股票</div>
                <div className="space-y-2">
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">股票代码</label>
                    <input
                      type="text"
                      value={newStock.code}
                      onChange={(e) => setNewStock(prev => ({ ...prev, code: e.target.value }))}
                      placeholder="如 600519（自动识别市场）"
                      className="w-full bg-app-input border border-app-border rounded-lg px-3 py-2 text-app-text font-mono text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/50 outline-none transition-all"
                      autoFocus
                    />
                  </div>
                </div>
                <div className="flex gap-2 mt-4">
                  <button
                    onClick={closeAddModal}
                    disabled={addStep !== null}
                    className="flex-1 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 transform active:scale-[0.98] disabled:opacity-50 border border-app-border text-app-subtext hover:bg-app-input hover:text-app-text"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleAddStock}
                    disabled={!newStock.code.trim() || isRefreshing.has('new') || addStep !== null}
                    className={`flex-1 py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 transform active:scale-[0.98] disabled:opacity-50 ${PRIMARY_BTN_CLS}`}
                  >
                    {addStep !== null ? <RefreshCw size={14} className="animate-spin" /> : <Plus size={14} />}
                    {addStep !== null ? '添加中…' : '添加'}
                  </button>
                </div>
                {/* 添加进度与错误提示 */}
                {(addStep !== null || addError) && (
                  <div className="mt-3 space-y-1.5">
                    {addStep !== null && (
                      <div className="flex items-center gap-2 text-[11px] text-app-text bg-app-input border border-app-border rounded-lg px-2.5 py-1.5">
                        <RefreshCw size={11} className="animate-spin text-app-subtext shrink-0" />
                        <span>{addStep}</span>
                      </div>
                    )}
                    {addError && (
                      <div className="text-[11px] leading-snug text-brand-red bg-app-input border border-brand-red/30 rounded-lg px-2.5 py-1.5 break-all">
                        <span className="font-bold mr-1">错误</span>{addError}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </>,
        document.body
      )}

      {editTagState && (
        <EditTagBubble 
          stock={stocks.find(s => s.id === editTagState.id)!}
          availableTags={availableTags}
          onUpdate={(id, updates) => onStocksChange(stocks.map(s => s.id === id ? { ...s, ...updates } : s))}
          onClose={() => setEditTagState(null)}
          initialPosition={{ top: editTagState.top, left: editTagState.left }}
          tagColors={tagColors}
          onTagColorChange={handleTagColorChange}
          centered={backdropMode}
        />
      )}

      {showRatesId && (() => {
        const stock = stocks.find(s => s.id === showRatesId);
        if (!stock) return null;
        
        const reloadBoll = (period: BollPeriod, adjust: BollAdjust, savedScrollPos?: number) => {
          setBollData(null);
          setBollError(null);
          setBollUnsupported(false);
          if (stock.bollHidden) return;
          const popupLogCtx = requestLogService.beginBatch('切换布林线周期/复权：1 只股票 · 1 条请求');
          priceBureau.fetchAndAbsorb(stock.code, period, apiSource, adjust, popupLogCtx).then(result => {
            setBollData(priceBureau.getTodayBoll(stock.code, period));
            setBollError(result.error || null);
            setBollUnsupported(result.unsupported || false);
            // 恢复弹窗滚动位置
            if (savedScrollPos !== undefined && savedScrollPos > 0) {
              requestAnimationFrame(() => {
                if (popupContentRef.current) {
                  popupContentRef.current.scrollTop = savedScrollPos;
                }
              });
            }
          });
        };

        const copyBollData = () => {
          if (stock.bollHidden) return;
          const adjustLabel = bollAdjust === 'qfq' ? '前复权' : '除权';
          const fmt = (v: number | null | undefined) => (v != null ? formatPrice(v, stock.name) : '-');
          const fmtPad = (v: number | null | undefined) => {
            const s = fmt(v);
            const targetLen = isEtf(stock.name) ? 7 : 6;
            return s.padEnd(targetLen);
          };
          const buildLine = (label: string, data: BollData | null | undefined) => {
            const ma = data?.ma;
            return `${label}：MA5=${fmtPad(ma?.ma5)}MA10=${fmtPad(ma?.ma10)}MA20=${fmtPad(ma?.ma20)}MA30=${fmtPad(ma?.ma30)}MA60=${fmtPad(ma?.ma60)}MA120=${fmtPad(ma?.ma120)}MA250=${fmtPad(ma?.ma250)}MA500=${fmtPad(ma?.ma500)} BOLL MID=${fmtPad(data?.mid)}UP=${fmtPad(data?.upper)}LOW=${fmtPad(data?.lower)}`;
          };
          const popupLogCtx = requestLogService.beginBatch('复制 MA 与 BOLL 数据：1 只股票 · 3 条请求');
          Promise.all([
            priceBureau.fetchAndAbsorb(stock.code, 'daily', apiSource, bollAdjust, popupLogCtx),
            priceBureau.fetchAndAbsorb(stock.code, 'weekly', apiSource, bollAdjust, popupLogCtx),
            priceBureau.fetchAndAbsorb(stock.code, 'monthly', apiSource, bollAdjust, popupLogCtx),
          ]).then(([dailyR, weeklyR, monthlyR]) => {
            const text = [
              `${stock.name}（${adjustLabel}）`,
              buildLine('日线', dailyR.data),
              buildLine('周线', weeklyR.data),
              buildLine('月线', monthlyR.data),
            ].join('\n');
            const done = () => {
              setSrCopied(true);
              setTimeout(() => setSrCopied(false), 1500);
            };
            if (navigator.clipboard?.writeText) {
              navigator.clipboard.writeText(text).then(done).catch(() => {
                const ta = document.createElement('textarea');
                ta.value = text;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
                done();
              });
            } else {
              const ta = document.createElement('textarea');
              ta.value = text;
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              document.body.removeChild(ta);
              done();
            }
          });
        };

        return createPortal(
          <>
            <div 
              className="fixed inset-0 z-40"
              onClick={() => setShowRatesId(null)}
            />
            <div 
              ref={ratesPopupRef}
              className="fixed z-50 bg-app-card border border-app-border rounded-lg shadow-xl w-[340px] flex flex-col"
              style={backdropMode
                ? { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 'min(340px, calc(100vw - 24px))', maxHeight: 'calc(100dvh - 32px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px))' }
                : { top: ratesPopupPos.top, left: ratesPopupPos.left, maxHeight: window.innerHeight * 2 / 3 }}
            >
              <div className="shrink-0">
                <StockLinkTitleBar
                  title={stock.name}
                  link={stock.link}
                  onPointerDown={backdropMode ? undefined : ratesDrag.onPointerDown}
                  onSaveLink={(v) => onStocksChange(stocks.map(s => s.id === stock.id ? { ...s, link: v } : s))}
                  onClose={() => setShowRatesId(null)}
                />
              </div>
            <div ref={popupContentRef} className="flex-1 overflow-y-auto px-3 pt-2 pb-3" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="text-[10px] text-app-subtext">
                  股息率对应股价（基于{getSelectedYear(stock)}年分红 ¥{formatPrice(getDividendForYear(stock, getSelectedYear(stock)), stock.name)}）
                </div>
                <button
                  onClick={handleRatesGridStepToggle}
                  title={`切换股息率九宫格间隔（当前 ${ratesGridStep}）`}
                  className="p-0.5 hover:bg-app-input rounded transition-colors shrink-0"
                >
                  <ArrowLeftRight size={14} className="text-app-subtext" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1 mb-3">
                {(() => {
                  const currentRate = getDividendRate(stock);
                  const dividend = getDividendForYear(stock, getSelectedYear(stock)) || 0;
                  // 以当前股息率最近的 step 网格为中心，左右各 4 格按 step 递增/递减（共 9 格）
                  const step = ratesGridStep;
                  const centerRate = Math.round(currentRate / step) * step;
                  const rates = Array.from({ length: 9 }, (_, i) => centerRate - 4 * step + i * step);
                  const rateColorClass = getDividendRateColor(centerRate, ranges);
                  // 间隔 0.25 时需保留两位小数，且去除末尾多余的 0（如 4.25 → "4.25%"，3.5 → "3.5%"）
                  const fmtRate = (v: number) => `${parseFloat(v.toFixed(2)).toString()}%`;
                  return rates.map((rateNum, idx) => {
                    const isCurrentRate = idx === 4; // 中心格
                    // 中心格展示逻辑：点击钉住后固定显示当前股息率/当前价格；未点击时悬停临时预览，移出恢复
                    const currentRateVal = getDividendRate(stock);
                    const showActual = isCurrentRate && (ratesCenterToggle || ratesCenterHover);
                    const rateLabel = fmtRate(showActual ? currentRateVal : rateNum);
                    const price = showActual
                      ? (stock.price || 0)
                      : dividend > 0 ? dividend / (rateNum / 100) : 0;
                    const cellColor = showActual ? getDividendRateColor(currentRateVal, ranges) : rateColorClass;
                    return (
                      <div
                        key={rateLabel}
                        onClick={isCurrentRate ? handleRatesCenterToggle : undefined}
                        onMouseEnter={isCurrentRate ? () => setRatesCenterHover(true) : undefined}
                        onMouseLeave={isCurrentRate ? () => setRatesCenterHover(false) : undefined}
                        className={`flex flex-col items-center p-1 rounded ${isCurrentRate ? 'cursor-pointer ' + (showActual ? 'bg-brand-softYellow/15 ring-1 ring-brand-softYellow/30' : 'bg-indigo-500/10 ring-1 ring-indigo-500/30') : 'bg-app-input'}`}
                      >
                        <span className={`font-mono text-xs font-bold ${isCurrentRate ? cellColor : 'text-app-subtext'}`}>
                          {price > 0 ? formatPrice(price, stock.name) : '-'}
                        </span>
                        <span className={`font-mono text-xs font-normal ${isCurrentRate ? cellColor : 'text-app-subtext'}`}>{rateLabel}</span>
                      </div>
                    );
                  });
                })()}
              </div>
              <div className="border-t border-app-border pt-2">
                <div className="flex items-center gap-1 mb-2">
                  <span ref={maBollLabelRef} className="text-[10px] text-app-subtext">BOLL (20, 2) & MA</span>
                  <button
                    ref={srBtnRef}
                    onClick={(e) => handleSrIconTrigger(e, stock, true)}
                    onMouseEnter={(e) => handleSrIconTrigger(e, stock, false)}
                    onMouseLeave={() => {
                      srHoveredRef.current = false;
                      if (!srTooltipPinned) {
                        setSrPreviewText(null);
                        setSrPreviewRows(null);
                      }
                    }}
                    className="p-0.5 rounded transition-colors hover:bg-app-input relative"
                    title=""
                  >
                    {srCopied ? <Check size={12} className="text-indigo-400" /> : <BarChart3 size={12} className="text-app-subtext" />}
                  </button>
                  {/* 日/周/月 切换与标题同一行，右对齐 */}
                  <div className="ml-auto flex items-center gap-1 shrink-0">
                    {(['daily', 'weekly', 'monthly'] as BollPeriod[]).map(p => (
                      <button
                        key={p}
                        onClick={() => { popupScrollPosRef.current = popupContentRef.current?.scrollTop || 0; setBollPeriod(p); setDividendRateChartRange(120); setDividendRateChartOffset(0); reloadBoll(p, bollAdjust, popupScrollPosRef.current); }}
                        className={`px-2 py-0.5 text-[11px] rounded transition-colors ${bollPeriod === p ? 'bg-indigo-500/20 text-indigo-400' : 'bg-app-input text-app-subtext hover:bg-app-input/80'}`}
                      >
                        {p === 'daily' ? '日线' : p === 'weekly' ? '周线' : '月线'}
                      </button>
                    ))}
                  </div>
                  {srPreviewText && (
                    <div
                      ref={srTooltipRef}
                      // 层重要压在宿主交易弹窗之上：回测 K 线/对账单页呼出时交易弹窗被抬到 z-10000/z-100，
                      // 这里若固定 z-60 会被完全挡住（表现为点了按钮没反应）
                      className={`fixed ${tradeInfoAboveBacktest ? 'z-[10001]' : tradeInfoAboveAccount ? 'z-[101]' : 'z-[61]'} bg-app-card border border-slate-500/40 rounded-lg overflow-hidden text-[11px] shadow-[0_8px_30px_rgba(0,0,0,0.55)] text-left flex flex-col`}
                      style={backdropMode
                        ? { ...centeredPopupStyle(), maxWidth: 'calc(100vw - 24px)', tabSize: 8 }
                        : { top: srTooltipAbove, left: srTooltipOffset, tabSize: 8, maxHeight: 'calc(100vh - 20px)' }}
                    >
                      <PopoverTitleBar
                        title={stock.name}
                        date={srPreviewDate}
                        onPointerDown={backdropMode ? undefined : srDrag.onPointerDown}
                        right={<>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            copyBollData();
                          }}
                          onMouseEnter={(e) => {
                            copyHoveredRef.current = true;
                            const btnRect = e.currentTarget.getBoundingClientRect();
                            const adjustLabel = bollAdjust === 'qfq' ? '前复权' : '除权';
                            const fmt = (v: number | null | undefined) => (v != null ? formatPrice(v, stock.name) : '-');
                            const fmtPad = (v: number | null | undefined) => {
                              const s = fmt(v);
                              const targetLen = isEtf(stock.name) ? 7 : 6;
                              return s.padEnd(targetLen);
                            };
                            const maLine = (label: string, data: BollData | null | undefined) => {
                              const ma = data?.ma;
                              return `${label}MA： MA5=${fmtPad(ma?.ma5)}MA10=${fmtPad(ma?.ma10)}MA20=${fmtPad(ma?.ma20)}MA30=${fmtPad(ma?.ma30)}MA60=${fmtPad(ma?.ma60)}MA120=${fmtPad(ma?.ma120)}MA250=${fmtPad(ma?.ma250)}MA500=${fmtPad(ma?.ma500)}`;
                            };
                            const bollLine = (label: string, data: BollData | null | undefined) => {
                              return `${label}BOLL： MID=${fmtPad(data?.mid)}UP=${fmtPad(data?.upper)}LOW=${fmtPad(data?.lower)}`;
                            };
                            const popupLogCtx = requestLogService.beginBatch('复制预览：1 只股票 · 3 条请求');
                            Promise.all([
                              priceBureau.fetchAndAbsorb(stock.code, 'daily', apiSource, bollAdjust, popupLogCtx),
                              priceBureau.fetchAndAbsorb(stock.code, 'weekly', apiSource, bollAdjust, popupLogCtx),
                              priceBureau.fetchAndAbsorb(stock.code, 'monthly', apiSource, bollAdjust, popupLogCtx),
                            ]).then(([dailyR, weeklyR, monthlyR]) => {
                              if (!copyHoveredRef.current) return;
                              const text = [
                                `${stock.name}（${adjustLabel}）`,
                                maLine('日线', dailyR.data),
                                maLine('周线', weeklyR.data),
                                maLine('月线', monthlyR.data),
                                bollLine('日线', dailyR.data),
                                bollLine('周线', weeklyR.data),
                                bollLine('月线', monthlyR.data),
                              ].join('\n');
                              // 测量文本尺寸
                              const measureEl = document.createElement('div');
                              measureEl.style.cssText = 'position:fixed;visibility:hidden;white-space:pre;font-family:monospace;font-size:11px;padding:4px 8px;border:1px solid;line-height:1.5';
                              measureEl.textContent = text;
                              document.body.appendChild(measureEl);
                              const tw = measureEl.offsetWidth;
                              const th = measureEl.offsetHeight;
                              document.body.removeChild(measureEl);
                              // 计算位置：在子浮窗正上方居中
                              const srTooltipEl = srTooltipRef.current;
                              if (srTooltipEl) {
                                const srRect = srTooltipEl.getBoundingClientRect();
                                const gap = 16;
                                let left = btnRect.left + btnRect.width / 2 - tw / 2;
                                let top = srRect.top - th - gap;
                                if (left < 10) left = 10;
                                if (left + tw > window.innerWidth - 10) left = window.innerWidth - tw - 10;
                                if (top < 10) top = srRect.bottom + gap;
                                setCopyPreviewPos({ left, top });
                              }
                              setCopyPreviewText(text);
                            });
                          }}
                          onMouseLeave={() => {
                            copyHoveredRef.current = false;
                            setCopyPreviewText(null);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1 shrink-0"
                          title=""
                        >
                          {srCopied ? <Check size={15} className="text-indigo-400" /> : <Copy size={15} className="text-app-subtext" />}
                          {copyPreviewText && (
                            <div className="fixed z-[70] bg-app-card border border-slate-500/40 rounded px-2 py-1 text-[11px] font-mono text-app-subtext whitespace-pre shadow-[0_8px_30px_rgba(0,0,0,0.55)] leading-relaxed text-left" style={{ left: copyPreviewPos.left, top: copyPreviewPos.top, tabSize: 8 }}>
                              {copyPreviewText}
                            </div>
                          )}
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            srHoveredRef.current = false;
                            setSrTooltipPinned(false);
                            setSrPreviewText(null);
                            setSrPreviewRows(null);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1 shrink-0"
                          title="关闭"
                        >
                          <X size={15} className="text-app-subtext" />
                        </button>
                        </>}
                      />
                      <div className="overflow-y-auto flex-1">
                        <SupportResistanceRows rows={srPreviewRows} fallback={srPreviewText} />
                      </div>
                    </div>
                  )}
                </div>
                {/* BOLL 轨道（与 MA 合并标题，无分隔线） */}
                <div className="grid grid-cols-3 gap-1 mb-1">
                    {(() => {
                      const bandLabels: { band: BollBandInfo['band']; label: string; value: number | undefined; labelColor: string; valueColor: string }[] = [
                        { band: 'lower', label: bollBandLabel(bollPeriod, 'lower'), value: bollData?.lower, labelColor: 'text-brand-green', valueColor: 'text-brand-green' },
                        { band: 'mid', label: bollBandLabel(bollPeriod, 'mid'), value: bollData?.mid, labelColor: 'text-blue-500', valueColor: 'text-blue-500' },
                        { band: 'upper', label: bollBandLabel(bollPeriod, 'upper'), value: bollData?.upper, labelColor: 'text-brand-red', valueColor: 'text-red-500' },
                      ];
                      const pos = bollData && stock.price ? getBollPosition(bollData, stock.price) : null;
                      // 与列表单元格共用同一套展示口径（SSOT）：阈值、反向箭头判定与箭头位置都不在弹窗里另写一份
                      const display = pos ? classifyBollBandDisplay(pos.band, pos.percent) : null;
                      const arrowCount = display?.arrowCount ?? 0;
                      return bandLabels.map(({ band, label, value, labelColor, valueColor }) => {
                        const isClosest = pos && pos.band === band;
                        const showArrow = isClosest && arrowCount > 0;
                        // 价格非常接近该轨道（≤0.5%）→ 不加箭头，加下划线
                        const showUnderline = isClosest && arrowCount === 0;
                        const parts = display ? buildBollBandTextParts(bollPeriod, band, display, 0) : null;
                        const displayArrow = showArrow ? (parts?.arrowBefore ?? '') : '';
                        const displayArrowAfter = showArrow ? (parts?.arrowAfter ?? '') : '';
                        return (
                          <div key={band} className="flex flex-col items-center p-1 rounded bg-app-input">
                            <span className={`text-[11px] font-bold ${labelColor}`}>
                              {displayArrow}{showUnderline ? `- ${label} -` : label}{displayArrowAfter}
                            </span>
                            <span className={`font-mono text-xs font-bold ${valueColor}`}>
                              {value != null ? formatPrice(value, stock.name) : '-'}
                              {isClosest && pos ? <span className={`font-mono text-[9px] ${valueColor} ml-1`}>({pos.percent >= 0 ? '+' : ''}{pos.percent.toFixed(2)}%)</span> : null}
                            </span>
                          </div>
                        );
                      });
                    })()}
                </div>
                {/* 关键均线（与 BOLL 合并标题，无分隔线） */}
                <div className="mb-1">
                  <div className="grid grid-cols-4 gap-1 mb-1">
                    {([
                      'MA5', 'MA10', 'MA20', 'MA30',
                    ] as string[]).map(label => {
                      const value = label === 'MA5' ? bollData?.ma?.ma5 : label === 'MA10' ? bollData?.ma?.ma10 : label === 'MA20' ? bollData?.ma?.ma20 : bollData?.ma?.ma30;
                      const color = value != null ? (value > (stock.price || 0) ? 'text-brand-green' : value < (stock.price || 0) ? 'text-red-500' : 'text-blue-500') : 'text-gray-400';
                      return (
                        <div key={label} className="flex flex-col items-center p-1 rounded bg-app-input">
                          <span className="text-[10px] text-app-subtext">{label}</span>
                          <span className={`font-mono text-xs font-bold ${color}`}>{value != null ? formatPrice(value, stock.name) : '-'}</span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {([
                      'MA60', 'MA120', 'MA250', 'MA500',
                    ] as string[]).map(label => {
                      const value = label === 'MA60' ? bollData?.ma?.ma60 : label === 'MA120' ? bollData?.ma?.ma120 : label === 'MA250' ? bollData?.ma?.ma250 : bollData?.ma?.ma500;
                      const color = value != null ? (value > (stock.price || 0) ? 'text-brand-green' : value < (stock.price || 0) ? 'text-red-500' : 'text-blue-500') : 'text-gray-400';
                      return (
                        <div key={label} className="flex flex-col items-center p-1 rounded bg-app-input">
                          <span className="text-[10px] text-app-subtext">{label}</span>
                          <span className={`font-mono text-xs font-bold ${color}`}>{value != null ? formatPrice(value, stock.name) : '-'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                </div>
            </div>
            </div>
            <div className="px-3 py-3 shrink-0">
              <div className="flex justify-between items-center text-[10px] text-app-subtext px-1">
                      <span>价格 {formatPrice(stock.price || 0, stock.name)} - {formatFetchTime(stock.priceUpdatedAt || 0)}</span>
                      <span className="font-mono whitespace-nowrap">
                        {bollUnsupported ? (
                          <span className="text-brand-yellow">
                            {bollError}（请在设置中切换数据源）
                          </span>
                        ) : bollError ? (
                          <span className="text-red-400">{bollError}</span>
                        ) : (
                          <span>BOLL数据 {formatFetchTime(bollData?.fetchedAt || 0)}</span>
                        )}
                      </span>
                    </div>
              </div>
          </>,
          document.body
        );
      })()}
      {deletingStockId && (() => {
        const stock = stocks.find(s => s.id === deletingStockId);
        if (!stock) return null;
        return createPortal(
          <>
            <div
              className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
              onClick={() => setDeletingStockId(null)}
            />
            <div className="fixed inset-0 z-50 flex items-center justify-center">
              <div className="bg-app-card border border-app-border rounded-xl shadow-xl p-5 w-72">
                <div className="text-sm font-bold text-app-text mb-1">确认删除</div>
                <div className="text-xs text-app-subtext mb-4">
                  确定要删除 <span className="text-app-text font-medium">{stock.name}</span> 吗？此操作无法撤销。
                </div>
                <div className="flex gap-2 justify-end">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeletingStockId(null);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-app-border text-app-subtext hover:bg-app-input transition-colors"
                  >
                    取消
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteStock(stock.id);
                      setDeletingStockId(null);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/90 text-white hover:bg-red-500 transition-colors"
                  >
                    删除
                  </button>
                </div>
              </div>
            </div>
          </>,
          document.body
        );
      })()}

      {showResetConfirm && createPortal(
        <>
          <div
            className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setShowResetConfirm(false)}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="bg-app-card border border-app-border rounded-xl shadow-xl p-5 w-72">
              <div className="text-sm font-bold text-app-text mb-1">确认重置</div>
              <div className="text-xs text-app-subtext mb-4">
                确定要重置所有股票数据吗？此操作无法撤销。
              </div>
              <div className="flex gap-2 justify-end">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowResetConfirm(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border border-app-border text-app-subtext hover:bg-app-input transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onResetStocks?.();
                    setShowResetConfirm(false);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/90 text-white hover:bg-red-500 transition-colors"
                >
                  重置
                </button>
              </div>
            </div>
          </div>
        </>,
        document.body
      )}

      {bollRefreshNoop && createPortal(
        <>
          <div
            className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setBollRefreshNoop(null)}
          />
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="bg-app-card border border-app-border rounded-xl shadow-xl p-5 w-80">
              {bollRefreshNoop.kind === 'noop' ? (
                <>
                  <div className="text-sm font-bold text-app-text mb-1">无需刷新</div>
                  <div className="text-xs text-app-subtext mb-4 space-y-1">
                    <div>
                      当前 BOLL 数据已是本交易日收盘后的最新数据（上次拉取：
                      <span className="text-app-text font-medium">{formatCacheTime(bollRefreshNoop.lastFetchAt)}</span>）。
                    </div>
                    <div>
                      BOLL 每个交易日收盘后只需全量拉取一次，下次可拉取时间：{formatCacheTime(bollRefreshNoop.nextAt)}。
                    </div>
                    <div>如需立即重新拉取，可点「强制刷新」。</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-bold text-app-text mb-1">检测到除权除息</div>
                  <div className="text-xs text-app-subtext mb-4 space-y-1">
                    <div>
                      <span className="text-app-text font-medium">{bollRefreshNoop.stockName}</span>
                      的 BOLL 缓存与行情昨收不一致（缓存
                      <span className="text-app-text font-medium">{formatPrice(bollRefreshNoop.cachedPrevClose, bollRefreshNoop.stockName)}</span>
                      ，行情昨收
                      <span className="text-app-text font-medium">{formatPrice(bollRefreshNoop.quotePrevClose, bollRefreshNoop.stockName)}</span>
                      ），通常是发生了除权除息，前复权历史需要整体重算。
                    </div>
                    <div>是否立即强制刷新该股票的 BOLL 数据？</div>
                  </div>
                </>
              )}
              <div className="flex gap-2 justify-end">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setBollRefreshNoop(null);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium border border-app-border text-app-subtext hover:bg-app-input transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const target = bollRefreshNoop;
                    setBollRefreshNoop(null);
                    if (target.kind === 'divergence') {
                      const stock = stocks.find(s => s.code === target.code);
                      if (stock) {
                        void priceBureau.ensureBatch([stock], apiSource, bollAdjust, {
                          trigger: `除权检测：强制刷新 ${stock.name}`,
                          force: true,
                          intervalMs: 0,
                        });
                      }
                    } else {
                      fetchAllBoll('点击「布林线」列头刷新按钮（强制刷新）', { manual: true, force: true });
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/90 text-white hover:bg-indigo-500 transition-colors"
                >
                  {bollRefreshNoop.kind === 'divergence' ? '强制刷新该股' : '强制刷新'}
                </button>
              </div>
            </div>
          </div>
        </>,
        document.body
      )}

      {dividendDiff && (() => {
        const selectable = dividendDiff.filter(e => e.hasData && !e.error);
        const selectedCount = dividendDiff.filter(e => selectedDividendIds.has(e.stockId)).length;
        const allSelected = selectable.length > 0 && selectable.every(e => selectedDividendIds.has(e.stockId));
        return createPortal(
          <>
            <div
              className="fixed inset-0 z-[9998] bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
              onClick={() => setDividendDiff(null)}
            />
            <div className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-4">
              <div className="bg-app-card border border-app-border rounded-xl shadow-2xl w-full max-w-[400px] max-h-[90vh] flex flex-col">
                <div className="flex items-start justify-between px-3 py-2 border-b border-app-border">
                  <div>
                    <h3 className="text-xs font-bold text-app-text">分红数据核对</h3>
                    <p className="text-[9px] text-app-subtext mt-0.5">
                      数据来源：同花顺 F10｜东财年报 · 每年的「每股派息」下方为现金分红总额 / 归母净利润 / 股利支付率（估算）
                    </p>
                  </div>
                  <button
                    onClick={() => setDividendDiff(null)}
                    className="p-1 hover:bg-app-input rounded transition-colors shrink-0"
                  >
                    <X size={16} className="text-app-subtext" />
                  </button>
                </div>
                <div className="overflow-y-auto custom-scrollbar min-h-0">
                  <table className="w-full text-[10px] border-separate border-spacing-0">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-app-input">
                        <th className="px-1 py-1 text-center border-b border-app-border">
                          <label className="flex items-center justify-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              disabled={selectable.length === 0}
                              onChange={toggleSelectAllDividends}
                              className="accent-indigo-500 w-3 h-3"
                            />
                          </label>
                        </th>
                        <th className="px-1 py-1 text-left border-b border-app-border border-r border-app-border whitespace-nowrap">股票</th>
                        <th className="px-1 py-1 text-center border-b border-app-border border-r border-app-border whitespace-nowrap">{dividendYearLeft}</th>
                        <th className="px-1 py-1 text-center border-b border-app-border border-r border-app-border whitespace-nowrap">{dividendYearRight}</th>
                        <th className="px-1 py-1 text-center border-b border-app-border border-r border-app-border whitespace-nowrap">登记日</th>
                        <th className="px-1 py-1 text-center border-b border-app-border whitespace-nowrap">状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dividendDiff.map(entry => {
                        const changed = entry.hasData && (
                          Math.abs((entry.fetched2024 ?? 0) - entry.current2024) > 0.0001 ||
                          Math.abs((entry.fetched2025 ?? 0) - entry.current2025) > 0.0001
                        );
                        const recordTooltip = entry.records
                          .map(r => `${r.reportDate} ${r.planProfile}`)
                          .join('\n');
                        return (
                          <tr key={entry.stockId} className="hover:bg-app-hover/50 transition-colors">
                            <td className="px-1 py-0.5 text-center border-b border-app-border">
                              <input
                                type="checkbox"
                                checked={selectedDividendIds.has(entry.stockId)}
                                disabled={!entry.hasData || !!entry.error}
                                onChange={() => toggleDividendRow(entry.stockId)}
                                className="accent-indigo-500 w-3 h-3"
                              />
                            </td>
                            <td
                              className="px-1 py-0.5 border-b border-app-border border-r border-app-border"
                              title={recordTooltip || undefined}
                            >
                              <div className="text-[10px] text-app-text font-medium whitespace-nowrap">{entry.name}</div>
                              <div className="text-[8px] text-app-subtext font-mono">{entry.code}</div>
                            </td>
                            <td className="px-1 py-1 text-center border-b border-app-border border-r border-app-border font-mono">
                              {formatDividendCell(entry.current2024, entry.fetched2024, entry.hasData)}
                              {entry.hasData && dividendYearLeft !== undefined && (
                                <DividendYearDetail
                                  total={entry.dividendTotalByYear?.[dividendYearLeft]}
                                  profit={entry.parentNetProfitByYear?.[dividendYearLeft]}
                                />
                              )}
                            </td>
                            <td className="px-1 py-1 text-center border-b border-app-border border-r border-app-border font-mono">
                              {formatDividendCell(entry.current2025, entry.fetched2025, entry.hasData)}
                              {entry.hasData && dividendYearRight !== undefined && (
                                <DividendYearDetail
                                  total={entry.dividendTotalByYear?.[dividendYearRight]}
                                  profit={entry.parentNetProfitByYear?.[dividendYearRight]}
                                />
                              )}
                            </td>
                            <td className="px-1 py-0.5 text-center border-b border-app-border border-r border-app-border font-mono">
                              {(() => {
                                if (!entry.registerDate) return <span className="text-app-subtext">-</span>;
                                const today = new Date();
                                const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
                                const regDate = new Date(entry.registerDate);
                                const isToday = entry.registerDate === todayStr;
                                const isFuture = !isToday && regDate >= today;
                                const parts = entry.registerDate.split('-');
                                const dateLabel = `${parseInt(parts[1])}月${parseInt(parts[2])}日`;
                                const dateColor = isToday ? 'text-brand-red' : isFuture ? 'text-orange-400' : 'text-app-rowtext';
                                return (
                                  <span className={dateColor}>
                                    {dateLabel}
                                  </span>
                                );
                              })()}
                            </td>
                            <td className="px-1 py-0.5 text-center border-b border-app-border whitespace-nowrap">
                              {!entry.hasData ? (
                                <span className={entry.error ? 'text-red-400' : 'text-app-subtext'}>
                                  {entry.error ? '获取失败' : '查不到，保持手动'}
                                </span>
                              ) : changed ? (
                                <span className="text-indigo-400 font-medium">有差异</span>
                              ) : (
                                <span className="text-brand-green">无变化</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 border-t border-app-border">
                  <span className="text-[9px] text-app-subtext">
                    {selectable.length > 0
                      ? `已勾选 ${selectedCount} 只将更新`
                      : '本次没有可更新的股票'}
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setDividendDiff(null)}
                      className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold border border-app-border text-app-subtext hover:bg-app-input transition-colors"
                    >
                      取消
                    </button>
                    <button
                      onClick={handleApplyDividends}
                      disabled={selectedCount === 0}
                      className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold bg-indigo-600 text-white hover:bg-indigo-500 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      应用勾选（{selectedCount}）
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>,
          document.body
        );
      })()}

      {/* 页面底部轻提示 */}
      {notice && (
        <div className="fixed bottom-14 left-1/2 -translate-x-1/2 z-40 bg-app-card border border-app-border rounded-lg px-4 py-2 text-xs text-app-text shadow-xl">
          {notice}
        </div>
      )}

      {/* 历史数据模式：日期选择控件（点击表头的时间戳弹出） */}
      {histPickerPos && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-[9998]" onClick={() => setHistPickerPos(null)} />
          <div
            data-hist-picker="1"
            className="fixed z-[9999] bg-app-card border border-app-border rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] py-1 text-[11px] w-[128px]"
            style={{ top: histPickerPos.top, left: histPickerPos.left }}
          >
            <button
              type="button"
              data-date="__latest__"
              onClick={() => pickHistDate(null)}
              className={`w-full text-center px-2 py-1.5 hover:bg-app-input transition-colors ${!histDate ? 'text-indigo-400 font-bold' : 'text-app-text'}`}
            >最新</button>
            <div className="my-1 border-t border-app-border" />
            <div className="max-h-[210px] overflow-y-auto custom-scrollbar">
              {histPickerDates.length === 0 && (
                <div className="px-2 py-2 text-center text-app-subtext">暂无数据</div>
              )}
              {histPickerDates.map(d => (
                <button
                  key={d}
                  type="button"
                  data-date={d}
                  onClick={() => pickHistDate(d)}
                  className={`w-full text-center px-2 py-1.5 font-mono hover:bg-app-input transition-colors ${histDate === d ? 'text-indigo-400 font-bold' : 'text-app-text'}`}
                >{d}</button>
              ))}
            </div>
          </div>
        </>,
        document.body
      )}

      {/* 移动端弹窗背景遮罩：与弹窗同帧出现，点击遮罩关闭全部单元格弹窗 */}
      {popupBackdropEnabled && isMobileViewport && hasBackdropPopup && (
        <div
          data-popup-backdrop="1"
          className="fixed inset-0 z-[45] bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
          onPointerDown={(e) => { e.stopPropagation(); backdropPressedRef.current = true; }}
          onTouchStart={(e) => e.stopPropagation()}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => {
            e.stopPropagation();
            if (!backdropPressedRef.current) return; // 起点不在遮罩上的合成 click 忽略
            backdropPressedRef.current = false;
            closeAllListPopups();
          }}
        />
      )}

      {/* 列表页价格技术指标弹窗 */}
      {priceInfoStock && (
        <PriceInfoPopover
          innerRef={priceInfoRef}
          name={priceInfoStock.name}
          date={(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()}
          price={priceInfoStock.price}
          changePercent={priceInfoStock.changePercent}
          data={priceInfoData}
          loading={priceInfoLoading}
          left={priceInfoPos.left}
          top={priceInfoPos.top}
          width={210}
          onMouseEnter={() => { priceInfoHoveredRef.current = true; }}
          onMouseLeave={handlePriceInfoFloatLeave}
          footer={(() => {
            // 底栏与标签弹窗共用同一 computeAnalyzed canonical K线，杜绝"尾巴接错源"；
            // 之前这里独立走 mergeTodayBarToKlines 的实时合并数组，导致同日量能漂移(明显放量/明显缩量)。
            const a = computeAnalyzed(priceInfoStock);
            if (!a.klines || a.klines.length === 0) return undefined;
            // 环境标签：与标签弹窗"环境"区同源(same computeAnalyzed.env→selectEnvDisplayTags)、同配色(ENV_CHIP_CLS)，放在"当日信号"上方
            const envChips = a.env ? selectEnvDisplayTags(a.env.tags).map(t => ({
              key: t.key,
              label: t.label,
              cls: `${ENV_CHIP_BASE} ${ENV_CHIP_CLS[t.color].cls}`,
            })) : undefined;
            return (
              <SignalTagsFooter
                win={a.klines}
                i={a.klines.length - 1}
                cfg={tagParams}
                customTags={customTags}
                dividendByYear={priceInfoStock?.dividendByYear}
                envChips={envChips}
                onPin={() => setPriceInfoPinned(true)}
              />
            );
          })()}
        />
      )}

      {/* 列表页持仓详情浮窗（朝左侧展示，数据来自本地持仓） */}
      {positionInfoStock && (() => {
        const s = positionInfoStock;
        // 与列表持仓列、交易弹窗同口径
        const { shares, cost } = getPositionView(s);
        const price = s.price || 0;
        const dividend = getDividendForYear(s, getSelectedYear(s)) || 0;
        const fmtP = (v: number) => formatPrice(v, s.name);
        const sharesText = shares > 0 ? `${Number.isInteger(shares) ? shares : shares.toFixed(2)}股` : '-';
        const marketValue = shares > 0 && price > 0 ? `¥${Math.round(shares * price).toLocaleString()}` : '-';
        const totalCost = shares > 0 && cost > 0 ? `¥${Math.round(shares * cost).toLocaleString()}` : '-';
        const profit = shares > 0 && cost > 0 && price > 0 ? shares * (price - cost) : 0;
        // 金额统一 2 位小数（不能复用价格格式化的 3 位，否则与交易弹窗的浮盈对不上）
        const profitText = (() => {
          if (profit === 0) return '-';
          const abs = Math.abs(Math.round(profit * 100) / 100);
          return `${profit >= 0 ? '+' : '-'}${abs.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        })();
        const profitPct = cost > 0 && price > 0 ? ((price - cost) / cost) * 100 : 0;
        const profitPctText = cost > 0 && price > 0 ? `${profitPct >= 0 ? '+' : ''}${profitPct.toFixed(2)}%` : '-';
        const yieldText = shares > 0 && cost > 0 && dividend > 0 ? ((dividend / cost) * 100).toFixed(2) + '%' : '-';
        const costColor = cost > 0 ? (cost > price ? 'text-brand-green' : 'text-brand-red') : 'text-app-subtext';
        const pctColor = s.changePercent >= 0 ? 'text-brand-red' : 'text-brand-green';
        const profitColor = profit > 0 ? 'text-brand-red' : profit < 0 ? 'text-brand-green' : 'text-app-rowtext';
        const cell2 = (label: string, val: React.ReactNode, colorClass = 'text-app-rowtext') => (
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[10px] text-app-subtext whitespace-nowrap">{label}</span>
            <span className={`font-mono text-[11px] ${colorClass}`}>{val}</span>
          </div>
        );
        return (
          <div
            ref={positionInfoRef}
            className="fixed z-[59] bg-app-input border border-slate-500/40 rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] overflow-hidden"
            style={backdropMode ? centeredPopupStyle(220) : { top: positionInfoPos.top, left: positionInfoPos.left, width: 220 }}
            onMouseEnter={() => { positionInfoHoveredRef.current = true; }}
            onMouseLeave={handlePositionInfoFloatLeave}
          >
            <div className="px-2.5 py-1.5 border-b border-app-border bg-app-input flex items-center justify-center">
              <span className="text-[11px] font-bold text-app-subtext">{s.name}</span>
            </div>
            <div className="px-2.5 py-1.5 space-y-1 bg-app-card">
              <div className="grid grid-cols-2 gap-x-4">{cell2('成本', cost > 0 ? fmtP(cost) : '-', costColor)}{cell2('现价', price > 0 ? fmtP(price) : '-', pctColor)}</div>
              <div className="grid grid-cols-2 gap-x-4">{cell2('股数', sharesText)}{cell2('市值', marketValue)}</div>
              <div className="grid grid-cols-2 gap-x-4">{cell2('浮盈', profitText, profitColor)}{cell2('盈亏', profitPctText, profitColor)}</div>
              <div className="grid grid-cols-2 gap-x-4">{cell2('总成本', totalCost)}{cell2('股息率', yieldText)}</div>
            </div>
          </div>
        );
      })()}

      {/* 交易记录浮窗：管理买卖/挂单，标记成交联动持仓 */}
      {tradeInfoStock && (() => {
        const s = stocks.find(x => x.id === tradeInfoStock.id) || tradeInfoStock;
        const trades = getTrades(s);
        // 历史记录按展示时间（成交优先，其次创建）从新到旧，保证与行内显示的时间顺序一致
        const sortedTrades = [...trades].sort((a, b) => (b.filledAt ?? b.createdAt) - (a.filledAt ?? a.createdAt));
        const orderAmount = (parseFloat(addTradePrice) || 0) * (parseFloat(addTradeShares) || 0);
        // 挂单金额展示：始终取整到元，不展示小数（预估盈利单独保留两位小数）
        const orderAmtClean = Math.round(orderAmount);
        const orderAmountText = orderAmtClean.toLocaleString('zh-CN');
        const fmtP = (v: number) => formatPrice(v, s.name);
        const noteCls = "no-spinners w-full bg-app-input border border-app-border rounded-lg px-3 py-2 text-[11px] text-app-text outline-none focus:border-brand-yellow/50 focus:ring-1 focus:ring-brand-yellow/50 transition-all placeholder:text-app-subtext/40";
        // 当前持仓概要：统一走 getPositionView（与列表持仓列同源）
        const position = getPositionView(s);
        const posShares = position.shares;
        const costBasis = position.cost;
        const breakEven = position.breakEven;
        const marketPrice = s.price || 0;
        // 按成交顺序重算每笔卖出的已实现盈亏（不依赖可能为 0 的存储 positionCost/realizedPnL）；
        // 支持两种口径：均价（移动加权）/ 做T（卖出匹配最近买入）。
        const tradesOfS = getTrades(s);
        const recalcPnL = calcAvgPnlForTrades(tradesOfS, taxEnabled, s.name);
        const dtPnL = calcDtPnlForTrades(tradesOfS, taxEnabled, s.name);
        const modeIsDt = pnlCalcMode === 'dt';
        const shownPnl = modeIsDt ? dtPnL : recalcPnL;
        // 买入成交行「按现价预估的浮盈」：统一调用共享函数（内部复用 estimatePendingSell，与挂卖预估同口径）
        const buyEstMap = estimateBuyProfitAtPrice(tradesOfS, marketPrice, pnlCalcMode, taxEnabled, s.name);
        const realizedPnl = position.realizedTotal;
        // 挂单预览：金额 / 距现价 / 股息率相对持仓成本的差异
        const orderPriceNum = parseFloat(addTradePrice) || 0;
        const orderDividend = getDividendForYear(s, getSelectedYear(s)) || 0;
        const priceGapValid = orderPriceNum > 0 && marketPrice > 0;
        const priceGapPct = priceGapValid ? ((orderPriceNum - marketPrice) / marketPrice) * 100 : 0;
        // 对比基准（编辑该笔时排除自身）：
        // - 卖出挂单：与上一笔卖出成交比；
        // - 买入挂单：与做T配对同一口径，优先取「最近一笔尚未被配对」的买入成交；
        //   若全部买入都已被配对（相当于已清仓），退回与时间最早的买入成交比。
        const filledSideTrades = tradesOfS
          .filter(t => t.status === 'filled' && t.side === addTradeSide && t.id !== editingTradeId && t.price > 0)
          .sort((a, b) => (a.filledAt ?? a.createdAt) - (b.filledAt ?? b.createdAt));
        const lastFilledTrade = addTradeSide === 'sell'
          ? filledSideTrades[filledSideTrades.length - 1]
          : (() => {
              const unmatched = filledSideTrades.filter(t => (dtPnL.buyMatchMap[t.id]?.matched ?? 0) < (t.shares ?? 0));
              return unmatched.length > 0
                ? unmatched[unmatched.length - 1]  // 最近未配对买入
                : filledSideTrades[0];             // 全部已配对 → 最早的买入
            })();
        const lastFilledPrice = lastFilledTrade?.price ?? 0;
        const lastGapValid = orderPriceNum > 0 && lastFilledPrice > 0;
        const lastGapPct = lastGapValid ? ((orderPriceNum - lastFilledPrice) / lastFilledPrice) * 100 : 0;
        // 悬停第二个百分比时复用交易记录里的做T浮窗，展示作为基准的那笔同向成交（日期 / 价 × 量 = 含税总额 / 差价%）
        const prevTradeTip: DtPair | null = lastFilledTrade ? (() => {
          const d = new Date(lastFilledTrade.filledAt ?? lastFilledTrade.createdAt);
          return {
            buyId: lastFilledTrade.id,
            date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
            price: lastFilledTrade.price,
            shares: lastFilledTrade.shares,
            take: lastFilledTrade.shares,
            feeTotal: taxEnabled ? calcTradeFees(lastFilledTrade, s.name).total : 0,
            diffPct: lastGapPct,
          };
        })() : null;
        // 股息率口径统一走 stockTradeOps 的共享实现（与滚动播报 SSOT）
        const orderDivRate = dividendRateAtPrice(orderDividend, orderPriceNum);
        const costDivRate = dividendRateAtPrice(orderDividend, costBasis);
        // 基于现价的股息率：与成本股息率比较决定红绿（成本更低 → 股息率更高 → 红色）
        const priceDivRate = dividendRateAtPrice(orderDividend, marketPrice);
        // 「股息率%｜与成本股息率之差%」文案：与滚动播报同一格式
        const orderDivText = formatDividendRatePair(orderDivRate, costDivRate);
        // 卖出挂单收益预估：与历史记录里「挂卖」条目的预估同一口径（做T匹配 / 移动加权 + 含税开关），
        // 复用共享函数 estimatePendingSell，不另写近似算法；买入方向不展示。
        // pairs 为做T口径的配对明细，供这个数字悬停时复用同一套 T 操作浮窗。
        const orderSellEstimate = addTradeSide === 'sell'
          ? estimatePendingSell(tradesOfS, { price: orderPriceNum, shares: parseFloat(addTradeShares) || 0 }, pnlCalcMode, taxEnabled, s.name)
          : null;
        const floatingPnl = marketPrice > 0 && posShares > 0 ? (marketPrice - costBasis) * posShares : 0;
        // 盈亏金额展示：带正负号；末位两位小数都是 0 时省略小数，否则保留两位（先消除浮点误差）
        const fmtPnl = (v: number): string => {
          const abs = Math.abs(Math.round(v * 100) / 100);
          const str = Number.isInteger(abs)
            ? abs.toLocaleString('zh-CN')
            : abs.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          return `${v >= 0 ? '+' : '-'}${str}`;
        };
        // 预估类金额（卖出挂单预估盈利）统一由 formatEstProfit 格式化，固定两位小数
        const fmtEst = formatEstProfit;
        // 卖出数量上限：编辑模式下"视作未发生这笔交易"，回退其持仓影响后再限制（买入已回退则更严，卖出已回退则放宽）
        const editingCap = (() => {
          if (addTradeSide !== 'sell') return undefined;
          const base = s.positionShares || 0;
          const et = getTrades(s).find(x => x.id === editingTradeId);
          if (et) {
            if (et.status === 'filled' && et.side === 'buy') return Math.max(0, base - et.shares);
            if (et.status === 'filled' && et.side === 'sell') return base + et.shares;
          }
          return base;
        })();
        // 价格红绿着色：现价相对均价（高红低绿）；均价/回本价相对现价反向（高绿低红）
        const priceColor = (p: number, base: number, invert = false) => {
          if (!(marketPrice > 0) || p <= 0 || base <= 0) return 'text-app-text';
          if (Math.abs(p - base) < 0.005) return 'text-app-text';
          const higher = p > base;
          return (invert ? !higher : higher) ? 'text-brand-red' : 'text-brand-green';
        };
        return (
          <div
            ref={tradeInfoRef}
            data-trade-popup={tradeInfoAboveBacktest ? 'backtest' : 'normal'}
            className={`fixed ${tradeInfoAboveBacktest ? 'z-[10000]' : tradeInfoAboveAccount ? 'z-[100]' : 'z-[60]'} bg-app-card border border-app-border shadow-[0_10px_40px_-10px_rgba(0,0,0,0.7)] rounded-xl overflow-hidden text-app-text ${tradeInfoSettled ? '' : 'pointer-events-none'}`}
            style={backdropMode
              ? { ...centeredPopupStyle(360), opacity: tradeInfoSettled ? 1 : 0 }
              : { top: tradeInfoPos.top, left: tradeInfoPos.left, width: 360, opacity: tradeInfoSettled ? 1 : 0, transform: tradeInfoSettled ? 'none' : 'translate(0,0)' }}
          >
            {/* 可拖拽头部（复用 StockLinkTitleBar，与股票详情弹窗同一实现） */}
            <StockLinkTitleBar
              title={s.name}
              link={s.link}
              onPointerDown={backdropMode ? undefined : handleTradeDragStart}
              onSaveLink={(v) => onStocksChange(stocks.map(x => x.id === s.id ? { ...x, link: v } : x))}
              onTitleClick={() => {
                // 标题点击：关闭交易弹窗并打开该股回测页（链接跳转改由标题右侧图标负责）
                closeTradeInfo();
                setBacktestStock(s);
              }}
              onClose={closeTradeInfo}
            />

            <div className="px-3 py-3 space-y-3 bg-app-card overflow-y-auto custom-scrollbar" style={{ maxHeight: tradeBodyMaxH ?? undefined }}>
              {/* 当前持仓概要 */}
              <div className="border border-app-border rounded-lg divide-y divide-app-border bg-app-input/50">
                <div className="px-2.5 pt-1.5 pb-2 grid grid-cols-5 gap-1">
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">股息率</span>
                    {/* 与列表页持仓列同口径：按持仓成本的股息率（分红 / 持仓均价）；高于现价股息率显红，反之显绿 */}
                    <span className={`font-mono font-bold text-[11px] ${posShares > 0 && costDivRate > 0 && priceDivRate > 0 && Math.abs(costDivRate - priceDivRate) >= 0.005 ? (costDivRate > priceDivRate ? 'text-brand-red' : 'text-brand-green') : 'text-app-subtext'}`}>{posShares > 0 && costDivRate > 0 ? `${costDivRate.toFixed(2)}%` : '-'}</span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">浮动盈亏</span>
                    <span className={`font-mono font-bold text-[11px] ${posShares > 0 && marketPrice > 0 ? (floatingPnl >= 0 ? 'text-brand-red' : 'text-brand-green') : 'text-app-subtext'}`}>
                      {posShares > 0 && marketPrice > 0 ? fmtPnl(floatingPnl) : '-'}
                    </span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">实现盈亏</span>
                    <span className={`font-mono font-bold text-[11px] ${realizedPnl !== 0 ? (realizedPnl >= 0 ? 'text-brand-red' : 'text-brand-green') : 'text-app-subtext'}`}>
                      {realizedPnl !== 0 ? fmtPnl(realizedPnl) : '-'}
                    </span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">持仓</span>
                    <span className="font-mono font-bold text-[11px] text-app-subtext">{posShares}</span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">总投入</span>
                    {/* 与列表页「仓位」列同口径：持仓 × 持仓成本（已投入成本金额，不含浮盈浮亏），非市值 */}
                    <span className="font-mono font-bold text-[11px] text-app-subtext">{posShares > 0 && costBasis > 0 ? Math.round(posShares * costBasis).toLocaleString('zh-CN') : '-'}</span>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1 px-2.5 pb-2 pt-1.5">
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">现价</span>
                    <span className={`font-mono font-bold text-[11px] ${marketPrice > 0 && posShares > 0 ? priceColor(marketPrice, costBasis) : 'text-app-text'}`}>{marketPrice > 0 ? fmtP(marketPrice) : '-'}</span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">最高</span>
                    <span className={`font-mono font-bold text-[11px] ${s.high > 0 ? 'text-brand-red' : 'text-app-text'}`}>{s.high > 0 ? fmtP(s.high) : '-'}</span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">最低</span>
                    <span className={`font-mono font-bold text-[11px] ${s.low > 0 ? 'text-brand-green' : 'text-app-text'}`}>{s.low > 0 ? fmtP(s.low) : '-'}</span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">持仓均价</span>
                    <span className={`font-mono font-bold text-[11px] ${posShares > 0 && costBasis > 0 ? priceColor(costBasis, marketPrice, true) : 'text-app-text'}`}>{posShares > 0 && costBasis > 0 ? fmtP(costBasis) : '-'}</span>
                  </div>
                  <div className="flex flex-col items-center gap-0.5">
                    <span className="text-[9px] uppercase font-bold text-app-subtext tracking-wider">回本价</span>
                    <span className={`font-mono font-bold text-[11px] ${posShares > 0 && costBasis > 0 ? priceColor(breakEven, marketPrice, true) : 'text-app-text'}`}>{posShares > 0 && costBasis > 0 ? fmtP(breakEven) : '-'}</span>
                  </div>
                </div>
                {/* 第三行：BOLL 日/周/月三组（与列表页 BOLL 单元格同一展示口径，风格与上方两行一致） */}
                <BollPeriodSummary
                  periods={[
                    { key: 'daily', data: s.bollHidden ? null : stockBollMap.get(s.id)?.daily ?? null },
                    { key: 'weekly', data: s.bollHidden ? null : stockBollMap.get(s.id)?.weekly ?? null },
                    { key: 'monthly', data: s.bollHidden ? null : stockBollMap.get(s.id)?.monthly ?? null },
                  ]}
                  price={marketPrice > 0 ? marketPrice : (s.price || 0)}
                  stockName={s.name}
                />
              </div>

              {/* 交易方向：买入/卖出 */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5">交易方向</label>
                  {/* Excel 回填的成交时间：紧邻「交易方向」右侧，成交时使用该时间 */}
                  {tradeFilledAtOverride != null && (() => {
                    const d = new Date(tradeFilledAtOverride);
                    const pad = (n: number) => String(n).padStart(2, '0');
                    return (
                      <span className="text-[9px] font-normal text-indigo-400 font-mono">
                        {`${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`}
                      </span>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-2 rounded-lg overflow-hidden border border-app-border bg-app-input/50 h-8">
                  <button
                    type="button"
                    onClick={() => setAddTradeSide('buy')}
                    className={`text-sm font-bold transition-all ${addTradeSide === 'buy' ? 'bg-brand-red text-white shadow-sm' : 'text-app-subtext hover:text-app-text'}`}
                  >
                    买入
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddTradeSide('sell')}
                    className={`text-sm font-bold transition-all ${addTradeSide === 'sell' ? 'bg-brand-green text-white shadow-sm' : 'text-app-subtext hover:text-app-text'}`}
                  >
                    卖出
                  </button>
                </div>
              </div>

              {/* 挂单价 + 数量（复用黄金项目 InputGroup 步进输入，支持鼠标滚轮与触屏手势调节） */}
              <div className="grid grid-cols-2 gap-3">
                <InputGroup label={<span className="inline-flex items-center gap-1 translate-y-px"><span role="button" tabIndex={0} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }} onClick={(e) => { e.stopPropagation(); handleListSrClick(e, s, true, 'trade'); }} onMouseEnter={(e) => handleListSrHoverEnter(e, s, 'trade')} onMouseLeave={() => handleListSrHoverLeave()} className="group/srlabel inline-flex items-center gap-0.5 cursor-pointer select-none shrink-0"><BarChart3 size={12} className="text-app-subtext shrink-0" /><span className="underline-offset-2 group-hover/srlabel:underline decoration-app-subtext/60">挂单价格</span></span><span className="text-app-subtext/60 font-normal">{priceGapValid && <>（{priceGapPct > 0 ? '+' : ''}{priceGapPct.toFixed(2)}%</>}{priceGapValid && lastGapValid && <>｜{prevTradeTip ? <PairTip pairs={[prevTradeTip]} fmtPrice={fmtP} side={addTradeSide} headerLabel={(p) => `${addTradeSide === 'buy' ? '买入' : '卖出'} ${parseInt(p.date.slice(5, 7), 10)}月${parseInt(p.date.slice(8, 10), 10)}日`}>{`${lastGapPct > 0 ? '+' : ''}${lastGapPct.toFixed(2)}%`}</PairTip> : `${lastGapPct > 0 ? '+' : ''}${lastGapPct.toFixed(2)}%`}</>}{priceGapValid && <>）</>}</span></span>} value={addTradePrice} onChange={setAddTradePrice} placeholder="0.00" step={isEtf(s.name) ? 0.001 : 0.01} min={0} precision={isEtf(s.name) ? 3 : 2} touchMode onEnter={() => editingTradeId ? handleSaveEditTrade(s.id, editingTradeId, 'pending') : handleAddTrade(s.id, 'pending')} className="text-sm" />
                {/* 数量：卖出时以当前持仓为上限（静默截断） */}
                <InputGroup
                  label={<span className="translate-y-px">数量(股)</span>}
                  value={addTradeShares}
                  onChange={(v) => {
                    // 手输超上限时截断到可编辑上限（卖出方向，编辑模式视作未成交回退后）
                    if (editingCap !== undefined) {
                      const n = parseFloat(v);
                      setAddTradeShares(Number.isNaN(n) || n <= editingCap ? v : String(editingCap));
                    } else setAddTradeShares(v);
                  }}
                  placeholder="100" step={isEtf(s.name) ? 500 : 100} min={0}
                  max={editingCap}
                  touchMode
                  onEnter={() => editingTradeId ? handleSaveEditTrade(s.id, editingTradeId, 'pending') : handleAddTrade(s.id, 'pending')}
                  className="text-sm"
                />
              </div>

              {/* 挂单预览：挂单金额 / 股息率差（距现价移到挂单价格 label 内）并列一行 */}
              <div className="grid grid-cols-2 gap-x-3 px-0.5 pt-0.5" style={{ marginTop: 2 }}>
                <div className="flex items-center justify-start gap-1">
                  <span className="text-[10px] font-medium text-app-subtext translate-y-px">股息率</span>
                  {/* 数据一侧同样下移 1px：label 已有 translate-y-px，原先数据未加导致数值相对 label 偏上 */}
                  <span className="font-mono font-bold text-[10px] text-app-subtext translate-y-px">
                    {orderDivText || '-%'}
                  </span>
                </div>
                <div className="flex items-center justify-start gap-1">
                  <span className="text-[10px] font-medium text-app-subtext translate-y-px">交易额</span>
                  {/* 与股息率完全同一套字体样式（font-mono font-bold text-[10px] text-app-subtext translate-y-px）：金额 + 收益预估共用「交易额」这一个 label */}
                  <span className="font-mono font-bold text-[10px] text-app-subtext translate-y-px">
                    ¥{orderAmountText}
                    {/* 卖出方向：紧跟「｜」分割的收益预估（同色同字号、固定两位小数），悬停复用 T 操作浮窗 */}
                    {orderSellEstimate && (
                      <PairTip pairs={orderSellEstimate.pairs} fmtPrice={fmtP}>
                        <span>{`｜${fmtEst(orderSellEstimate.pnl)}`}</span>
                      </PairTip>
                    )}
                  </span>
                </div>
              </div>

              {/* 备注 */}
              <div className="flex items-center gap-2">
                <label className="text-[10px] uppercase font-bold text-app-subtext tracking-wider ml-0.5 shrink-0">备注</label>
                <input
                  ref={tradeNoteInputRef}
                  type="text"
                  value={addTradeNote}
                  onChange={(e) => setAddTradeNote(e.target.value)}
                  onFocus={() => {
                    // 备注为空时，首次点击聚焦默认填入"网格{股息率} "，方便后继续编辑
                    // 股息率按挂单价格计算；文本规则与支撑/压力位点行回填共用 buildGridNoteText
                    if (addTradeNote) return;
                    const note = buildGridNoteText(orderDividend, orderPriceNum);
                    if (note) setAddTradeNote(note);
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { editingTradeId ? handleSaveEditTrade(s.id, editingTradeId, 'pending') : handleAddTrade(s.id, 'pending'); } }}
                  enterKeyHint="done"
                  placeholder={addTradeSide === 'buy' ? buyOrderPlaceholder : sellOrderPlaceholder}
                  className={noteCls + ' flex-1'}
                />
              </div>

              {/* 下单：挂单 / 直接成交（编辑模式下变为 保存挂单 / 保存成交） */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => editingTradeId ? handleSaveEditTrade(s.id, editingTradeId, 'pending') : handleAddTrade(s.id, 'pending')}
                  disabled={!addTradePrice || !addTradeShares}
                  className="h-10 text-sm font-bold rounded-lg border transition-all disabled:opacity-40 bg-indigo-500/90 text-white border-indigo-500 hover:opacity-90 shadow-sm"
                >
                  {editingTradeId ? '保存挂单' : (addTradeSide === 'buy' ? '买入挂单' : '卖出挂单')}{import.meta.env.DEV ? ' debug' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => editingTradeId ? handleSaveEditTrade(s.id, editingTradeId, 'filled') : handleAddTrade(s.id, 'filled')}
                  disabled={!addTradePrice || !addTradeShares}
                  className={`h-10 text-sm font-bold rounded-lg transition-all disabled:opacity-40 text-white shadow-sm ${addTradeSide === 'buy' ? 'bg-brand-red hover:opacity-90' : 'bg-brand-green hover:opacity-90'}`}
                >
                  {editingTradeId ? '保存成交' : (addTradeSide === 'buy' ? '买入成交' : '卖出成交')}{import.meta.env.DEV ? ' debug' : ''}
                </button>
              </div>

              {/* 历史记录 */}
              <div className="pt-1 border-t border-app-border">
                <div className="flex items-center justify-between px-0.5 pb-1.5">
                  <span className="text-[10px] uppercase font-bold text-app-subtext tracking-wider">历史记录</span>
                  {/* 盈利计算模式：T操作 / 均价盈亏（右对齐，全局切换） */}
                  <div className="flex items-center gap-1">
                    <div className="flex items-center rounded-md border border-app-border bg-app-input/40 p-0.5 shrink-0" title="盈利计算方式：均价盈亏 或 做T（卖出匹配最近买入）">
                      {(['dt', 'avg'] as const).map(m => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setPnlCalcMode(m)}
                          className={`px-1.5 py-0.5 rounded text-[9px] whitespace-nowrap transition-colors leading-none ${
                            pnlCalcMode === m ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                          }`}
                        >
                          {m === 'dt' ? 'T操作' : '均价盈亏'}
                        </button>
                      ))}
                    </div>
                    {/* 含税 / 免税 切换 */}
                    <div className="flex items-center rounded-md border border-app-border bg-app-input/40 p-0.5 shrink-0" title="盈利是否计入税费（佣金 5 元/笔、股票卖出 0.05% 印花税）">
                      <button
                        type="button"
                        onClick={() => setTaxEnabled(true)}
                        className={`px-1.5 py-0.5 rounded text-[9px] whitespace-nowrap transition-colors leading-none ${
                          taxEnabled ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                        }`}
                      >含税</button>
                      <button
                        type="button"
                        onClick={() => setTaxEnabled(false)}
                        className={`px-1.5 py-0.5 rounded text-[9px] whitespace-nowrap transition-colors leading-none ${
                          !taxEnabled ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                        }`}
                      >免税</button>
                    </div>
                  </div>
                </div>
                <div className="space-y-1 max-h-[210px] overflow-y-auto pr-0.5 custom-scrollbar" style={{ height: tradeBodyMaxH ? Math.min(210, tradeBodyMaxH) : 210, scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                  {sortedTrades.length === 0 ? (
                    // 空态占满固定高度，与有记录时高度一致，保证弹窗垂直居中不跳动
                    <div className="h-full flex items-center justify-center text-[10px] text-app-subtext border border-dashed border-app-border rounded-lg">暂无记录，添加第一条挂单吧</div>
                  ) : sortedTrades.map(t => (
                    <TradeRecordRow
                      key={t.id}
                      t={t}
                      stock={s}
                      pnlMap={shownPnl.map}
                      pendingMap={shownPnl.pendingMap}
                      buyEstMap={buyEstMap}
                      pairMap={modeIsDt ? dtPnL.pairMap : undefined}
                      buyMatchMap={modeIsDt ? dtPnL.buyMatchMap : undefined}
                      errIds={modeIsDt ? dtPnL.errIds : undefined}
                      taxEnabled={taxEnabled}
                      onToggle={(x) => handleToggleTrade(s.id, x.id)}
                      onDelete={(x) => handleRemoveTrade(s.id, x.id)}
                      onEdit={(x) => startEditTrade(x)}
                      onSetTTL={(x, ttlDays) => handleSetTradeTTL(s.id, x.id, ttlDays)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 交易列简易浮窗：鼠标移入时展示最近多笔交易（交易弹窗优先，两者不同时显示） */}
      {tradeSimpleStock && tradeInfoStock == null && tradeInfoPinned === false && (() => {
        const s = stocks.find(x => x.id === tradeSimpleStock.id) || tradeSimpleStock;
        // 与交易弹窗历史列表同一排序口径：优先按成交时间（filledAt），缺省回退创建时间
        const trades = getTrades(s).filter(x => !x.isMerged).sort((a, b) => (b.filledAt ?? b.createdAt) - (a.filledAt ?? a.createdAt));
        if (trades.length === 0) return null;
        // 与交易弹窗保持同一盈利口径：均价 / 做T
        const simpleAvg = calcAvgPnlForTrades(getTrades(s), taxEnabled, s.name);
        const simpleDt = calcDtPnlForTrades(getTrades(s), taxEnabled, s.name);
        // 买入行「按现价预估浮盈」：与交易弹窗同一共享函数，不在此处另算
        const simpleBuyEst = estimateBuyProfitAtPrice(getTrades(s), s.price || 0, pnlCalcMode, taxEnabled, s.name);
        return (
          <div
            ref={tradeSimpleRef}
            className="fixed z-[59] bg-app-card border border-app-border rounded-lg px-2 py-2 shadow-[0_10px_40px_-10px_rgba(0,0,0,0.7)] text-app-text"
            style={backdropMode ? centeredPopupStyle(360) : { top: tradeSimplePos.top, left: tradeSimplePos.left, width: 360 }} // 宽度与交易窗口一致，保证备注完整展示
            onMouseEnter={cancelTradeSimpleClose}
            onMouseLeave={scheduleTradeSimpleClose}
          >
            <div className="max-h-[212px] overflow-y-auto space-y-1 pr-0.5">
              {trades.map(t => (
                <TradeRecordRow
                  key={t.id}
                  t={t}
                  stock={s}
                  pnlMap={(pnlCalcMode === 'dt' ? simpleDt : simpleAvg).map}
                  pendingMap={(pnlCalcMode === 'dt' ? simpleDt : simpleAvg).pendingMap}
                  buyEstMap={simpleBuyEst}
                  pairMap={pnlCalcMode === 'dt' ? simpleDt.pairMap : undefined}
                  buyMatchMap={pnlCalcMode === 'dt' ? simpleDt.buyMatchMap : undefined}
                  errIds={pnlCalcMode === 'dt' ? simpleDt.errIds : undefined}
                  taxEnabled={taxEnabled}
                  onToggle={(x) => handleToggleTrade(s.id, x.id)}
                  onDelete={(x) => handleRemoveTrade(s.id, x.id)}
                  onEdit={(x) => { // 点击编辑：呼出交易窗口并直接进入该笔交易的编辑态
                    if (tradeSimpleBtnRef.current) openTradeInfo(tradeSimpleBtnRef.current, s, { editTrade: x });
                    setTradeInfoPinned(true);
                    setTradeSimpleStock(null);
                  }}
                  onSetTTL={(x, ttlDays) => handleSetTradeTTL(s.id, x.id, ttlDays)}
                  onTTLPanelChange={handleTradeSimpleTTLPanel}
                />
              ))}
            </div>
          </div>
        );
      })()}

      {/* 列表页行情状态浮窗（近10交易日破位分析） */}
      {mktInfoStock && (() => {
        // 与列表缩略共享同一份判定结果（computeAnalyzed），保证弹窗与列表用同一实时价基准、绝不重复判定
        const analyzed = computeAnalyzed(mktInfoStock);
        const klines = analyzed.klines;
        const events = analyzed.events;
        // const dailySignals = klines && klines.length > 0 ? analyzeDailySignals(klines, allowVol) : []; // 暂时注释，后续可能重新启用
        const env = analyzed.env;
        // const feng = klines && klines.length > 0 ? analyzeFengSignals(klines, v => formatPrice(v, mktInfoStock.name), allowVol, tagParams) : null; // 暂时注释，后续可能重新启用
        const fmtDay = (d: string) => {
          const p = d.split('-');
          return p.length === 3 ? `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日` : d;
        };
        const fmtShort = (d: string) => d.slice(5).replace('-', '/');
        const chipBase = 'inline-flex items-center justify-center rounded text-[9px] font-medium border px-1 py-px cursor-pointer transition-colors';
        // 统一价格格式化（量价均线/判定依据共用）
        const fp = (v: number) => formatPrice(v, mktInfoStock.name);
        // 每股分红（按年份）：供 dividendRate 自定义标签，按 K 线所属年份折算（与列表股息率曲线同源）
        const dividendByYear = mktInfoStock.dividendByYear;
        // 价格数据区指标（8 项基础行情 + KDJ/RSI/MACD）：与价格浮窗同源(calcIndicators)、共用 PriceIndicatorSection 渲染，
        // 复用同一套实现，绝不在此另写一套。
        const ind = klines && klines.length > 0 ? calcIndicators(klines) : null;
        // 收盘价着色：对照前一交易日，当日收盘涨红、跌绿
        const kIdx = new Map<string, number>();
        if (klines) klines.forEach((k, i) => kIdx.set(k.date, i));
        // 近10日数值列：当日涨跌幅 + 最高价(▲) + 最低价(▼)；收盘价移到下一行与标签同行靠左
        // 红绿着色统一参考"前一交易日收盘价"：最高价、最低价各自与该参考价比较（高于红、低于绿、相等灰），▲▼ 跟随各自价格颜色；涨跌幅按涨跌红绿
        const priceCol = (date: string, closeVal?: number) => {
          const i = kIdx.get(date);
          if (i == null || !klines) return null;
          const k = klines[i];
          const c = closeVal ?? k.close;
          const p = klines[i - 1]?.close;
          const pct = p != null && p > 0 ? ((c - p) / p) * 100 : null;
          const pctCls = pct != null ? (pct > 0 ? 'text-red-500' : pct < 0 ? 'text-green-500' : 'text-app-rowtext') : 'text-app-rowtext';
          const hCls = priceVsPrevCloseCls(k.high, p);
          const lCls = priceVsPrevCloseCls(k.low, p);
          return (
            <React.Fragment>
              <span className={`text-[10px] font-mono font-bold shrink-0 w-[30px] text-right ${pctCls}`}>{pct != null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : ''}</span>
              <span className="flex items-center shrink-0 ml-1">
                <span className={`text-[10px] font-mono font-bold shrink-0 w-[30px] text-right ${hCls}`}>{fp(k.high)}</span>
                <span className={`text-[10px] leading-none shrink-0 ${hCls}`}>↑</span>
              </span>
              <span className="flex items-center shrink-0">
                <span className={`text-[10px] font-mono font-bold shrink-0 w-[30px] text-right ${lCls}`}>{fp(k.low)}</span>
                <span className={`text-[10px] leading-none shrink-0 ${lCls}`}>↓</span>
              </span>
            </React.Fragment>
          );
        };
        // 默认选中：无指向时展示最新交易日行首枚标签（由权威 getDayTagSet 产出）
        const lastK = klines && klines.length > 0 ? klines[klines.length - 1] : null;
        const lastDayTags: DayTag[] = lastK ? getDayTagSet(klines!, tagParams, fp, { events: events ?? [], customTags, dividendByYear, liveMode: true, stateMode: true }) : [];
        const defaultSel = lastDayTags.length > 0
          ? { date: lastK!.date, kind: 'daytag' as const, tagKey: lastDayTags[0].key }
          : null;
        const selKey = mktSel ?? defaultSel;
        const isDayTagSel = (date: string, tagKey: string) => !!selKey && selKey.kind === 'daytag' && selKey.date === date && selKey.tagKey === tagKey;
        const isPatSel = (p: KlinePattern) => !!selKey && selKey.kind === 'pattern' && selKey.ptype === p.type && selKey.date === p.date;
        const isEnvSel = (t: EnvTag) => !!selKey && selKey.kind === 'env' && selKey.ekey === t.key;
        const envChipCls = ENV_CHIP_CLS;
        const envDate = klines && klines.length > 0 ? klines[klines.length - 1].date : '';
        const selEv = selKey && selKey.kind !== 'pattern' && selKey.kind !== 'env' && events ? events.find(e => e.date === selKey.date) : null;
        // 判定依据文案：普通字符串行；或 {t,cls} 定制样式的行；或 {seg} 同一行内多个不同样式的片段。
        // 每日行标签（量能/价格态/形态/破位观测）统一取 getDayTagSet 的 detail；环境标签走 env。
        const daytagForSel: DayTag | null = (() => {
          if (!klines || !selKey || selKey.kind !== 'daytag') return null;
          const pi = klines.findIndex(k => k.date === selKey.date);
          if (pi < 0) return null;
          return getDayTagSet(klines.slice(0, pi + 1), tagParams, fp, { events: events ?? [], customTags, dividendByYear, stateMode: true }).find(t => t.key === selKey.tagKey) ?? null;
        })();
        const explainLines: (string | { t: string; cls: string } | { seg: { t: string; cls: string }[] })[] = [];
        if (selKey && selKey.kind === 'env') {
          const t = env?.tags.find(x => x.key === selKey.ekey);
          if (t) explainLines.push(...t.detail);
        } else if (daytagForSel) {
          explainLines.push(...daytagForSel.detail);
        } else if (selEv) {
          explainLines.push(...buildBreakExplainLines(selEv, 'event', fp, fmtDay, fmtShort));
        }
        return (
          <div
            ref={mktInfoRef}
            className="fixed z-[60] bg-app-card border border-slate-500/40 rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] overflow-hidden"
            style={backdropMode
              ? { ...centeredPopupStyle(260), scrollbarWidth: 'none', msOverflowStyle: 'none' }
              : { top: mktInfoPos.top, left: mktInfoPos.left, width: 260, scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            onTouchStart={handleMktInfoTouchStart}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => setMktSelPinned(false)}
          >
            {/* 可拖拽头部（复用 PopoverTitleBar，与支撑/压力位弹窗同一实现） */}
            <PopoverTitleBar
              title={mktInfoStock.name}
              date={envDate}
              onPointerDown={backdropMode ? undefined : handleMktDragStart}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              right={<>
                <button type="button" onClick={(e) => { e.stopPropagation(); if (mktInfoStock) setBacktestStock(mktInfoStock); setMktInfoPinned(true); }} onPointerDown={(e) => e.stopPropagation()} className="text-app-subtext hover:text-brand-red transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1" title="回测">
                  <BarChart3 size={15} />
                </button>
                <button type="button" onClick={closeMktInfo} onPointerDown={(e) => e.stopPropagation()} className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1" title="关闭">
                  <X size={15} />
                </button>
              </>}
            />
            <div className="px-2.5 py-2 flex flex-col min-h-0" style={{ maxHeight: mktBodyMaxH ?? undefined }}>
            {ind && (
              <div className="mb-1.5">
                <PriceIndicatorSection name={mktInfoStock.name} price={mktInfoStock.price} data={ind} />
              </div>
            )}
            {env && selectEnvDisplayTags(env.tags).length > 0 && (
              <div className="border-t border-app-border pt-1.5 mb-2">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[10px] font-bold text-app-subtext shrink-0 mr-auto">环境</span>
                  {selectEnvDisplayTags(env.tags).map(t => (
                    <span
                      key={t.key}
                      className={`${chipBase} ${envChipCls[t.color].cls}${isEnvSel(t) ? envChipCls[t.color].sel : ''}`}
                      onMouseEnter={() => handleMktTagEnter({ date: envDate, kind: 'env', ekey: t.key })}
                      onClick={(e) => { e.stopPropagation(); handleMktTagClick({ date: envDate, kind: 'env', ekey: t.key }); }}
                    >{t.label}</span>
                  ))}
                </div>
              </div>
            )}
            <div className="overflow-y-auto custom-scrollbar min-h-0 flex-1">
            {!klines || klines.length === 0 ? (
              <div className="text-[10px] text-app-rowtext py-1">暂无K线数据</div>
            ) : (() => {
              // 破位事件 + 每日信号（MACD/量价）+ 每日量能标签 按日期聚合：一天一行，行内多个标签横向平铺、放不下自动换行，按日期正序（最新在下）
              type Entry = { key: string; node: React.ReactNode };
              const byDate = new Map<string, Entry[]>();
              const addChip = (date: string, node: React.ReactNode) => {
                const arr = byDate.get(date) ?? [];
                arr.push({ key: `${date}-${arr.length}`, node });
                byDate.set(date, arr);
              };
              // 逐日 chip 权威：量能5档 + 价格态 + 形态 + 破位观测态（观察/真/假）全部由 getDayTagSet 统一产出，
              // 与价格浮窗底栏/回测同一接口，绝不在此另拼；点击/悬浮选中同一 (date, tagKey)。
              const vStart = Math.max(0, klines.length - 10);
              for (let vi = vStart; vi < klines.length; vi++) {
                const d = klines[vi].date;
                const dayTags = getDayTagSet(klines.slice(0, vi + 1), tagParams, fp, { events: events ?? [], customTags, dividendByYear, stateMode: true });
                for (const t of dayTags) {
                  addChip(d, (
                    <span
                      className={`${chipBase} ${t.cls}${isDayTagSel(d, t.key) ? t.sel : ''}`}
                      onMouseEnter={() => handleMktTagEnter({ date: d, kind: 'daytag', tagKey: t.key })}
                      onClick={(e) => { e.stopPropagation(); handleMktTagClick({ date: d, kind: 'daytag', tagKey: t.key }); }}
                    >{t.label}</span>
                  ));
                }
              }
              // 底部企稳已拆成 量能5档 + 价格态 两个原子 chip，由 getDayTagSet 提供，无需追加独立企稳 chip
              // 最新收盘日：价格列显示缓存现价（红涨绿跌），其余日期显示当日收盘
              const latestDate = klines && klines.length ? klines[klines.length - 1].date : '';
              // 当日收盘价列（与标签同行靠左）：最新日取实时现价，其余由当日收盘展示，红绿对照前一交易日收盘
              const closeCol = (date: string) => {
                const i = kIdx.get(date);
                if (i == null || !klines) return null;
                const k = klines[i];
                const c = date === latestDate && mktInfoStock.price > 0 ? mktInfoStock.price : k.close;
                const p = klines[i - 1]?.close;
                return <span className={`text-[10px] font-mono font-bold w-[30px] shrink-0 text-right ${priceVsPrevCloseCls(c, p)}`}>{fp(c)}</span>;
              };
              // 每日行情行日期顺序：固定取最后10根 klines，每日都展示（无标签则 chip 区留空）
              // 不能用 byDate.keys() 做日期来源——某些日子没有任何标签（如泸州老窖 10/8~10/12）就会被跳过，
              // 但"日期/现价/高/低"是基础行情，与当天是否有标签无关
              const last10Klines = klines.slice(vStart);
              const dates = last10Klines.map(k => k.date).reverse();
              return dates.map(date => (
                <div key={date} className="mb-2.5 last:mb-0">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-app-rowtext shrink-0 whitespace-nowrap">{fmtDay(date)}</span>
                    {closeCol(date)}
                    {date === latestDate && mktInfoStock.price > 0 ? priceCol(date, mktInfoStock.price) : priceCol(date)}
                  </div>
                  <div className="flex flex-wrap gap-1 items-center justify-end min-w-0 mt-0.5">
                    {(byDate.get(date) ?? []).map(e => <React.Fragment key={e.key}>{e.node}</React.Fragment>)}
                  </div>
                </div>
              ));
            })()}
            </div>
            <div className="border-t border-app-border mt-1 pt-1.5">
              <div className="text-[10px] font-bold text-app-subtext mb-1">判定依据</div>
              {explainLines.length > 0 ? (
                <div className="text-[9px] leading-relaxed text-app-rowtext break-all">{explainLines.map((l, i) => { const s = (l || '') as string | { t: string; cls: string } | { seg: { t: string; cls: string }[] }; if (typeof s === 'string') return <div key={i}>{s}</div>; if ('seg' in s) return <div key={i}>{s.seg.map((sg, j) => <span key={j} className={sg.cls}>{sg.t}</span>)}</div>; return <div key={i} className={s.cls}>{s.t}</div>; })}</div>
              ) : (
                <div className="text-[9px] text-app-rowtext/70">悬停或点击上方标签查看判定依据</div>
              )}
            </div>
            <div className="border-t border-app-border mt-1 pt-1.5">
              <div className="text-[10px] font-bold text-app-subtext mb-1">参考价值</div>
              {selKey && selKey.kind === 'env' ? (() => {
                const t = env?.tags.find(x => x.key === selKey.ekey);
                const ref = t ? ENV_REFERENCE[t.label] : null;
                return ref ? (
                  <div className="text-[9px] leading-relaxed text-app-rowtext break-all">{ref}</div>
                ) : (
                  <div className="text-[9px] text-app-rowtext">-</div>
                );
              })() : daytagForSel ? (
                daytagForSel.reference ? (
                  <div className="text-[9px] leading-relaxed text-app-rowtext break-all">{daytagForSel.reference}</div>
                ) : (
                  <div className="text-[9px] text-app-rowtext">-</div>
                )
              ) : (
                <div className="text-[9px] text-app-rowtext">-</div>
              )}
            </div>
            </div>
          </div>
        );
      })()}

      {/* 列表页股息率曲线浮窗（复用 DividendRateCurve 共享组件） */}
      {divRateInfoStock && (
        <div
          ref={divRateInfoRef}
          onMouseLeave={handleDivRateInfoLeave}
          className="fixed z-[59] bg-app-input border border-slate-500/40 rounded-lg shadow-[0_8px_30px_rgba(0,0,0,0.55)] overflow-y-auto custom-scrollbar"
          style={backdropMode
            ? centeredPopupStyle(360)
            : { top: divRateInfoPos.top, left: divRateInfoPos.left, width: 360, maxHeight: divRateInfoPos.maxHeight, transform: 'translateY(-50%)' }}
        >
          <div className="relative px-7 py-1.5 border-b border-app-border bg-app-input flex items-center justify-center">
            <span className="text-[11px] font-bold text-app-subtext truncate">{divRateInfoStock.name}</span>
            <button
              onClick={(e) => { e.stopPropagation(); closeDivRateInfo(); }}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-app-subtext hover:text-app-text hover:bg-app-text/10 transition-colors"
              title="关闭"
            >
              <X size={13} />
            </button>
          </div>
          <div className="p-2.5 bg-app-card">
            {divRateInfoKlines && divRateInfoKlines.length > 0 ? (
              // 切换股票时保留旧曲线原地不动，只蒙一层加载提示；
              // 新数据到达后曲线就地替换，弹窗与图表都不重建、不闪
              <div className="relative">
                <DividendRateCurve
                  klines={divRateInfoKlines}
                  stock={divRateInfoStock}
                  fallbackDividend={getDividendForYear(divRateInfoStock, getSelectedYear(divRateInfoStock))}
                  title={`股息率曲线（${divRatePeriod === 'daily' ? '日' : divRatePeriod === 'weekly' ? '周' : '月'}线）`}
                  ranges={ranges}
                  period={divRatePeriod}
                  externalRange={dailyChartRange}
                  externalOffset={dailyChartOffset}
                  onPeriodChange={changeDivRatePeriodFromPopup}
                />
                {divRateInfoLoading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-app-card/70 text-[10px] text-app-subtext rounded">
                    加载中…
                  </div>
                )}
              </div>
            ) : divRateInfoLoading ? (
              // 骨架与真实图表区块同结构同高度：加载完成后高度不变，
              // 弹窗不会再出现「先按占位高度定位、数据到达后又跳一次」的情况
              <div className="border-t border-app-border bg-app-card pt-2">
                <div className="flex items-center mb-1 h-[18px]">
                  <span className="text-[10px] text-app-subtext">加载中…</span>
                </div>
                <div className="h-[172px]" />
                <div className="px-2.5 py-1.5 bg-app-card space-y-1">
                  {['股价', '股息', '分红'].map(label => (
                    <div key={label} className="flex items-baseline justify-between">
                      <span className="text-[10px] text-app-subtext whitespace-nowrap">{label}</span>
                      <span className="font-mono text-[11px] text-slate-400">-</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2 mt-1 mb-1.5">
                  <div className="flex-1 h-1.5" />
                </div>
              </div>
            ) : (
              <div className="text-[10px] text-app-subtext py-2 text-center">暂无数据</div>
            )}
          </div>
          {/* 年度分红 · 归母净利润 · 支付率：由详情弹窗拆分而来，跟随股息率浮窗一起展示 */}
          <div className="border-t border-app-border px-2.5 pt-2 pb-2.5 bg-app-card">
            <div className="flex items-center justify-between mb-2 mt-0.5">
              <span className="text-[10px] text-app-subtext">分红 · 净利润 · 支付率</span>
              <button
                type="button"
                onClick={() => handleFetchSingleDividend(divRateInfoStock)}
                disabled={isFetchingSingleDividend !== null}
                className="p-0.5 hover:bg-app-card rounded transition-colors disabled:opacity-50 shrink-0 text-app-subtext"
                title="刷新该股票年度分红数据"
              >
                <RefreshCw
                  size={10}
                  className={isFetchingSingleDividend === divRateInfoStock.id ? 'animate-spin' : ''}
                />
              </button>
            </div>
            <AnnualDividendChart stock={divRateInfoStock} />
          </div>
        </div>
      )}

      {/* 列表页支撑/压力位弹窗 */}
      {listSrPreviewText && listSrStock && (
        <div
          ref={listSrTooltipRef}
          onMouseEnter={() => {
            // 移进浮窗保持"仍在悬停"状态（异步构建/重渲染不会把浮窗收掉），并取消待执行的关闭
            cancelListSrHoverLeave();
          }}
          onMouseLeave={() => handleListSrHoverLeave()}
          // 层重要压在宿主弹窗之上：交易弹窗从回测 K 线呼出时为 z-10000、对账单页为 z-100，固定 z-60 会被完全挡住
          className={`fixed ${tradeInfoAboveBacktest ? 'z-[10001]' : tradeInfoAboveAccount ? 'z-[101]' : 'z-[60]'} bg-app-card border border-slate-500/40 rounded-lg overflow-hidden text-[11px] shadow-[0_8px_30px_rgba(0,0,0,0.55)] text-left flex flex-col ${listSrTooltipHidden ? ' invisible' : ''}`}
          style={backdropMode
            ? { ...centeredPopupStyle(), maxWidth: 'calc(100vw - 24px)', tabSize: 8 }
            : { top: listSrTooltipAbove, left: listSrTooltipOffset, tabSize: 8, maxHeight: 'calc(100vh - 20px)' }}
        >
          <PopoverTitleBar
            title={listSrStock.name}
            date={listSrPreviewDate}
            onPointerDown={backdropMode ? undefined : listSrDrag.onPointerDown}
            right={<>
          <button
            onClick={(e) => {
              e.stopPropagation();
              const stock = listSrStock;
              if (!stock) return;
              const adjustLabel = '前复权';
              const fmt = (v: number | null | undefined) => (v != null ? formatPrice(v, stock.name) : '-');
              const fmtPad = (v: number | null | undefined) => {
                const s = fmt(v);
                const targetLen = isEtf(stock.name) ? 7 : 6;
                return s.padEnd(targetLen);
              };
              const buildLine = (label: string, data: BollData | null | undefined) => {
                const ma = data?.ma;
                return `${label}：MA5=${fmtPad(ma?.ma5)}MA10=${fmtPad(ma?.ma10)}MA20=${fmtPad(ma?.ma20)}MA30=${fmtPad(ma?.ma30)}MA60=${fmtPad(ma?.ma60)}MA120=${fmtPad(ma?.ma120)}MA250=${fmtPad(ma?.ma250)}MA500=${fmtPad(ma?.ma500)} BOLL MID=${fmtPad(data?.mid)}UP=${fmtPad(data?.upper)}LOW=${fmtPad(data?.lower)}`;
              };
              const popupLogCtx = requestLogService.beginBatch('复制 MA 与 BOLL 数据：1 只股票 · 3 条请求');
              Promise.all([
                priceBureau.fetchAndAbsorb(stock.code, 'daily', apiSource, 'qfq', popupLogCtx),
                priceBureau.fetchAndAbsorb(stock.code, 'weekly', apiSource, 'qfq', popupLogCtx),
                priceBureau.fetchAndAbsorb(stock.code, 'monthly', apiSource, 'qfq', popupLogCtx),
              ]).then(([dailyR, weeklyR, monthlyR]) => {
                const text = [
                  `${stock.name}（${adjustLabel}）`,
                  buildLine('日线', dailyR.data),
                  buildLine('周线', weeklyR.data),
                  buildLine('月线', monthlyR.data),
                ].join('\n');
                const done = () => {
                  setListSrCopied(true);
                  setTimeout(() => setListSrCopied(false), 1500);
                };
                if (navigator.clipboard?.writeText) {
                  navigator.clipboard.writeText(text).then(done).catch(() => {
                    const ta = document.createElement('textarea');
                    ta.value = text;
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                    done();
                  });
                } else {
                  const ta = document.createElement('textarea');
                  ta.value = text;
                  document.body.appendChild(ta);
                  ta.select();
                  document.execCommand('copy');
                  document.body.removeChild(ta);
                  done();
                }
              });
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1 shrink-0"
            title=""
          >
            {listSrCopied ? <Check size={15} className="text-indigo-400" /> : <Copy size={15} className="text-app-subtext" />}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              setListSrTooltipPinned(false);
              setListSrPreviewText(null);
              setListSrPreviewRows(null);
              setListSrStock(null);
              setListSrPricePickTo(null);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className="text-app-subtext hover:text-app-text transition-colors bg-app-text/5 hover:bg-app-text/10 rounded p-1 shrink-0"
            title="关闭"
          >
            <X size={15} className="text-app-subtext" />
          </button>
            </>}
          />
          <div className="overflow-y-auto flex-1">
            <SupportResistanceRows
              rows={listSrPreviewRows}
              fallback={listSrPreviewText}
              onPriceClick={listSrPricePickTo ? handleSrPricePick : undefined}
            />
          </div>
        </div>
      )}

      {/* 点击「登记日」：跟随该单元格的小浮窗，内容与添加股票确认弹窗同一张分红明细卡 */}
      {regDatePanel && (() => {
        const s = stocks.find(x => x.id === regDatePanel.stockId);
        if (!s) return null;
        return createPortal(
          <div
            ref={regDatePanelRef}
            role="dialog"
            style={{ top: regDatePanel.top, left: regDatePanel.left, width: `min(420px, calc(100vw - 24px))` }}
            className="fixed z-[10002] bg-app-card border border-app-border rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.55)] p-2 text-[10px] text-app-text"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
              <span className="truncate font-bold text-app-text">{s.name}</span>
              <span className="font-mono text-[9px] text-app-subtext">{s.code}</span>
            </div>
            <StockDividendDetailCard
              name={s.name}
              price={s.price || 0}
              changePercent={s.changePercent || 0}
              high={s.high || 0}
              low={s.low || 0}
              dividendByYear={s.dividendByYear}
              dividendTotalByYear={s.dividendTotalByYear}
              parentNetProfitByYear={s.parentNetProfitByYear}
              registerDate={s.registerDate}
              currentYear={dividendYearRight}
            />
          </div>,
          document.body,
        );
      })()}

      {/* 长按播报：设置「几日内不再播报该股该类型」（Portal 到 body，按被按条目定位） */}
      {tickerMuteMenu && createPortal(
        <div
          ref={tickerMutePanelRef}
          role="dialog"
          style={{ top: tickerMuteMenu.top, left: tickerMuteMenu.left }}
          className="fixed z-[10002] bg-app-card border border-app-border rounded-lg shadow-[0_8px_24px_rgba(0,0,0,0.55)] py-2 px-2 text-[10px] text-app-text w-[196px]"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="text-center text-[9px] text-app-subtext leading-none truncate">
            {tickerMuteMenu.name || '-'} · 不展示「{tickerMuteLabel(tickerMuteMenu.kind, tickerMuteMenu.dir)}」播报
          </div>
          <div className="my-1.5 h-px bg-app-border" />
          <div className="flex items-center gap-0.5 rounded-lg bg-app-input p-0.5">
            {[1, 2, 3, 5, 10].map(n => (
              <button
                key={n}
                type="button"
                onClick={() => setTickerMuteDays(n)}
                className="flex-1 px-1 py-0.5 rounded-md text-[10px] text-center whitespace-nowrap text-app-subtext hover:text-app-text hover:bg-app-card/60 transition-colors"
              >{n}天</button>
            ))}
          </div>
          <div className="my-1.5 h-px bg-app-border" />
          <button
            type="button"
            onClick={clearTickerMuteForMenu}
            className="w-full px-1 py-0.5 rounded-md text-[10px] text-center text-indigo-400 hover:bg-indigo-500/10 transition-colors"
          >恢复显示该播报</button>
        </div>,
        document.body,
      )}

      {/* 页面底部请求计数器 */}
      {showRequestStats && (
      <div
        ref={bottomBarRef}
        className={`fixed bottom-0 left-0 right-0 z-30 bg-app-card border-t border-app-border px-4 pt-0.5 ${
          bottomBarView === 'request' && showLogPanel ? 'pb-1.5' : 'pb-0.5'
        }`}
      >
        <div onClick={toggleBottomBar} className="flex items-center justify-between gap-2 h-[22px] cursor-pointer">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              title={bottomBarView === 'request' ? '单击切回盈利统计（长按进全屏）' : '单击切换到请求统计（长按进全屏盈利统计）'}
              {...barBtnLongPress.bind}
              onClick={(e) => {
                e.stopPropagation();
                // 长按已打开全屏面板：这次 click 只做收尾
                if (barBtnLongPress.swallowClick()) return;
                // 单击：在「盈利统计 / 请求统计」两个视图之间切换（请求统计为隐藏功能）
                setBottomBarView(v => (v === 'request' ? 'profit' : 'request'));
              }}
              className="flex items-center gap-2 text-[10px] text-app-subtext hover:text-app-text transition-colors shrink-0"
            >
              <BarChart3 size={14} />
              <span className="font-bold">{bottomBarView === 'request' ? '请求统计' : '盈利统计'}</span>
            </button>
            {bottomBarView === 'request' ? (
              <div className="flex items-center gap-3 text-[10px] whitespace-nowrap">
                <span className="text-app-subtext">总计: <span className="text-app-subtext font-medium">{requestStats.total}</span></span>
                <span className="text-green-400">成功: <span className="font-medium">{requestStats.success}</span></span>
                <span className="text-red-400">失败: <span className="font-medium">{requestStats.failed}</span></span>
                <span className="text-blue-400">缓存: <span className="font-medium">{requestStats.cached}</span></span>
                <span className="text-yellow-400">进行中: <span className="font-medium">{requestStats.pending}</span></span>
              </div>
            ) : (
              // 盈利统计视图：在底栏直接给出「当前选中周期」的已实现盈亏，避免整行留白
              <div className="flex items-center gap-3 text-[10px] whitespace-nowrap min-w-0">
                <span className="text-app-subtext">{profitRangeTitle} 已实现盈亏
                  <span className={`font-mono font-bold ml-1 ${profitResult.total >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                    {fmtSignedAmount(profitResult.total)}
                  </span>
                </span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {bottomBarView === 'request' ? (<>
            <button
              onClick={() => {
                const text = requestLogService.exportLogs();
                const fallback = () => {
                  const ta = document.createElement('textarea');
                  ta.value = text;
                  document.body.appendChild(ta);
                  ta.select();
                  document.execCommand('copy');
                  document.body.removeChild(ta);
                };
                if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback);
                else fallback();
              }}
              disabled={requestLogs.length === 0}
              className="flex items-center justify-center px-2 py-0.5 text-xs text-app-subtext hover:text-app-text border border-app-border rounded hover:border-app-text/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="复制全部日志"
            >
              <Copy size={12} />
            </button>
            <button
              onClick={() => {
                const csvContent = requestLogService.exportLogs();
                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `request_logs_${new Date().toISOString().slice(0, 10)}.csv`;
                link.click();
                URL.revokeObjectURL(url);
              }}
              disabled={requestLogs.length === 0}
              className="flex items-center justify-center px-2 py-0.5 text-xs text-app-subtext hover:text-app-text border border-app-border rounded hover:border-app-text/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="下载日志"
            >
              <Download size={12} />
            </button>
            <button
              onClick={() => requestLogService.reset()}
              disabled={requestLogs.length === 0}
              className="flex items-center justify-center px-2 py-0.5 text-xs text-app-subtext hover:text-red-400 border border-app-border rounded hover:border-red-400/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="重置"
            >
              <RotateCcw size={12} />
            </button>
            <button
              onClick={handleExportDefaultData}
              disabled={stocks.length === 0}
              className="flex items-center justify-center px-2 py-0.5 text-xs text-app-subtext hover:text-blue-400 border border-app-border rounded hover:border-blue-400/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title="导出内置"
            >
              <Download size={12} />
            </button>
            </>) : null}
          </div>
        </div>

        {/* 日志面板（仅请求视图） */}
        {bottomBarView === 'request' && showLogPanel && (
          <div className="mt-1 pt-1.5 border-t border-app-border max-h-48 overflow-y-auto">
            <div className="space-y-1">
              {requestLogs.length === 0 ? (
                <div className="text-xs text-app-subtext text-center py-2">暂无请求记录</div>
              ) : (() => {
                // 按触发原因分组（保持新到旧顺序），第一层级只展示原因，点开再展开请求明细
                const groups: { reason: string; batchKey: string; logs: RequestLogEntry[] }[] = [];
                const groupIndex = new Map<string, number>();
                requestLogs.slice().reverse().forEach(log => {
                  // 同一批次（同一次触发）的所有请求归为一组；无批次标识的历史/单条请求各自成组
                  const batchKey = log.batchKey || `${log.reason || '（无触发原因）'}|${log.id}`;
                  const idx = groupIndex.get(batchKey);
                  if (idx === undefined) {
                    groupIndex.set(batchKey, groups.length);
                    groups.push({ reason: log.reason || '（无触发原因）', batchKey, logs: [log] });
                  } else {
                    groups[idx].logs.push(log);
                  }
                });
                return groups.map(group => {
                  const expanded = expandedLogReasons.has(group.batchKey);
                  const triggerAt = Math.min(...group.logs.map(l => l.timestamp));
                  const success = group.logs.filter(l => l.status === 'success').length;
                  const failed = group.logs.filter(l => l.status === 'failed').length;
                  const cached = group.logs.filter(l => l.status === 'cached').length;
                  return (
                    <div key={group.batchKey} className="bg-app-input/50 rounded overflow-hidden">
                      <div
                        onClick={() => toggleLogReason(group.batchKey)}
                        className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-app-input transition-colors cursor-pointer"
                        title={expanded ? '收起本条请求明细' : '展开本条请求明细'}
                      >
                        <ChevronDown size={12} className={`shrink-0 text-app-subtext transition-transform ${expanded ? '' : '-rotate-90'}`} />
                        <span className="text-app-subtext shrink-0 font-mono text-[10px]">{new Date(triggerAt).toLocaleString('zh-CN', { hour12: false })}</span>
                        <span className={`text-indigo-400/80 ${expanded ? '' : 'truncate'} flex-1`} title={group.reason}>{group.reason}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const text = `${new Date(triggerAt).toLocaleString('zh-CN', { hour12: false })} ${group.reason}`;
                            if (navigator.clipboard?.writeText) {
                              navigator.clipboard.writeText(text).catch(() => {
                                const ta = document.createElement('textarea');
                                ta.value = text;
                                document.body.appendChild(ta);
                                ta.select();
                                document.execCommand('copy');
                                document.body.removeChild(ta);
                              });
                            } else {
                              const ta = document.createElement('textarea');
                              ta.value = text;
                              document.body.appendChild(ta);
                              ta.select();
                              document.execCommand('copy');
                              document.body.removeChild(ta);
                            }
                          }}
                          className="shrink-0 text-app-subtext hover:text-app-text transition-colors"
                          title=""
                        >
                          <Copy size={10} />
                        </button>
                        <span className="text-app-subtext shrink-0 whitespace-nowrap">
                          {group.logs.length} 条
                          {success > 0 && <span className="text-green-400"> · 成功 {success}</span>}
                          {failed > 0 && <span className="text-red-400"> · 失败 {failed}</span>}
                          {cached > 0 && <span className="text-blue-400"> · 缓存 {cached}</span>}
                        </span>
                      </div>
                      {expanded && (
                        <div className="space-y-1 px-2 pb-2">
                          {group.logs.map(log => (
                            <div key={log.id} className="flex items-center gap-2 text-xs px-2 py-1 bg-app-card/70 rounded">
                              <span className="text-app-subtext shrink-0">{new Date(log.timestamp).toLocaleTimeString('zh-CN', { hour12: false })}</span>
                              <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                log.status === 'success' ? 'bg-green-500/20 text-green-400' :
                                log.status === 'failed' ? 'bg-red-500/20 text-red-400' :
                                log.status === 'cached' ? 'bg-blue-500/20 text-blue-400' :
                                log.status === 'info' ? 'bg-app-subtext/20 text-app-subtext' :
                                'bg-yellow-500/20 text-yellow-400'
                              }`}>
                                {log.status === 'success' ? '成功' : log.status === 'failed' ? '失败' : log.status === 'cached' ? '缓存' : log.status === 'info' ? '信息' : '进行中'}
                              </span>
                              <span className="text-app-text truncate flex-1" title={log.url}>{log.url}</span>
                              {log.duration && <span className="text-app-subtext shrink-0">{log.duration}ms</span>}
                              {log.error && <span className="text-red-400 truncate" title={log.error}>{log.error}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        )}

        {/* 盈利明细面板（仅盈利视图，全屏覆盖） */}
        {bottomBarView === 'profit' && showProfitPanel && (
          <div
            ref={profitBodyRef}
            className="fixed inset-0 z-[90] bg-app-bg flex flex-col overflow-y-auto custom-scrollbar"
            style={{ overscrollBehavior: 'contain' }}
          >
            {/* 顶部关闭按钮 */}
            <div
              className="shrink-0 flex items-center gap-4 px-4 py-2 border-b border-app-border bg-app-card/80 backdrop-blur cursor-pointer"
              onClick={(e) => { if (e.target === e.currentTarget) setShowProfitPanel(false); }}
              title="点击收起 (ESC)"
            >
              <span className="text-sm font-semibold text-app-text shrink-0">盈亏统计</span>
              {/* 盈利计算模式 + 含税/免税 */}
              <div className="flex items-center gap-1">
                <div className="flex items-center rounded-md border border-app-border bg-app-input/40 p-0.5 shrink-0" title="盈利计算方式：均价盈亏 或 做T（卖出匹配最近买入）">
                  {(['dt', 'avg'] as const).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPnlCalcMode(m)}
                      className={`px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap transition-colors ${
                        pnlCalcMode === m ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                      }`}
                    >
                      {m === 'dt' ? 'T操作' : '均价盈亏'}
                    </button>
                  ))}
                </div>
                <div className="flex items-center rounded-md border border-app-border bg-app-input/40 p-0.5 shrink-0" title="盈利是否计入税费（佣金 5 元/笔、股票卖出 0.05% 印花税）">
                  <button
                    type="button"
                    onClick={() => setTaxEnabled(true)}
                    className={`px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap transition-colors ${
                      taxEnabled ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                    }`}
                  >含税</button>
                  <button
                    type="button"
                    onClick={() => setTaxEnabled(false)}
                    className={`px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap transition-colors ${
                      !taxEnabled ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                    }`}
                  >免税</button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProfitPanel(false)}
                className="ml-auto text-app-subtext hover:text-app-text transition-colors p-1 rounded"
                title="关闭 (ESC)"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 flex-1 flex flex-col min-h-0">
            {/* 汇总区（非滚动）：周期选择 + 汇总卡片 + 个股小计 + 逐日明细标题 */}
            <div className="shrink-0 space-y-2">
            {/* 周期快捷选择 */}
            <div className="flex items-center gap-1.5 flex-wrap text-xs py-0.5">
              <div className="flex items-center rounded-md border border-app-border bg-app-input/40 p-0.5 shrink-0">
                {PROFIT_RANGE_SEGS.map(seg => (
                  <button
                    key={seg.key}
                    type="button"
                    onClick={() => {
                      setProfitRangeMode(seg.key);
                      if (seg.key !== 'custom') setShowProfitPanel(true);
                    }}
                    className={`px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap transition-colors ${
                      profitRangeMode === seg.key ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                    }`}
                  >
                    {seg.label}
                  </button>
                ))}
              </div>
              {/* 自定义起止（仅在选中“自定义”时显示） */}
              {profitRangeMode === 'custom' && (
              <div className="flex items-center gap-1 shrink-0">
                {/* 最近 6 个月快捷选择 */}
                <div className="flex items-center rounded-md border border-app-border bg-app-input/40 p-0.5">
                  {(() => {
                    const now = new Date();
                    const btns: { label: string; key: string; start: string; end: string }[] = [];
                    for (let i = 0; i < 6; i++) {
                      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                      const y = d.getFullYear();
                      const m = d.getMonth() + 1;
                      const first = `${y}-${String(m).padStart(2, '0')}-01`;
                      const lastDay = new Date(y, m, 0).getDate();
                      const last = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
                      const label = `${m}月`;
                      btns.push({ label, key: first, start: first, end: last });
                    }
                    const isCustomMonth = (s: string) => btns.some(b => b.start === s);
                    return btns.map(b => (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => { setProfitCustomStart(b.start); setProfitCustomEnd(b.end); setProfitRangeMode('custom'); setShowProfitPanel(true); }}
                        className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] whitespace-nowrap transition-colors ${
                          profitCustomStart === b.start && isCustomMonth(profitCustomStart)
                            ? 'bg-app-card text-app-text font-semibold shadow-sm' : 'text-app-subtext hover:text-app-text'
                        }`}
                      >{b.label}</button>
                    ));
                  })()}
                </div>
                <div className="flex items-center gap-1 rounded-md border border-app-border bg-app-input/40 px-1 py-[3px]">
                  <input
                    type="date"
                    value={profitCustomStart}
                    onChange={e => { setProfitCustomStart(e.target.value); setProfitRangeMode('custom'); setShowProfitPanel(true); }}
                    className="w-[66px] shrink-0 bg-transparent text-[10px] text-app-text outline-none appearance-none"
                  />
                  <span className="text-app-subtext shrink-0">至</span>
                  <input
                    type="date"
                    value={profitCustomEnd}
                    onChange={e => { setProfitCustomEnd(e.target.value); setProfitRangeMode('custom'); setShowProfitPanel(true); }}
                    className="w-[66px] shrink-0 bg-transparent text-[10px] text-app-text outline-none appearance-none"
                  />
                </div>
              </div>
              )}
            </div>
            {/* 汇总卡片 + 个股小计（中间） */}
            <div className="bg-app-card/70 rounded-lg px-3 py-2 flex items-center gap-x-3 gap-y-1 border border-app-border">
              <div className="shrink-0">
                <div className="text-[10px] text-app-subtext mb-1 flex items-center gap-2">
                  <span>周期已实现盈亏</span>
                  {taxEnabled && profitResult.totalFees !== undefined && profitResult.totalFees > 0 && (
                    <span className="font-mono text-app-subtext text-[10px]" title="周期内税费合计（佣金 + 其他费 + 印花税）">
                      税 {profitResult.totalFees.toFixed(2)}
                    </span>
                  )}
                </div>
                <div className="flex items-baseline">
                  <span className={`font-mono text-xl font-bold leading-none ${profitResult.total >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                    {fmtSignedAmount(profitResult.total)}
                  </span>
                </div>
              </div>
              {Object.keys(profitResult.byStock).length > 0 && (
                <div className="flex-1 flex flex-wrap gap-1.5 justify-start">
                  {Object.keys(profitResult.byStock).map(sid => {
                    const v = profitResult.byStock[sid];
                    const hasErr = profitResult.errStockIds?.has(sid);
                    return (
                      <span key={sid} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-app-border bg-app-input/50 text-[10px]">
                        <span className="text-app-subtext">{profitStockNames[sid] || sid}</span>
                        {hasErr ? (
                          <ErrTip reason="该股票窗口内存在卖出股数超过此前买入的记录，疑似录入有误">
                            <span className="font-mono font-bold text-orange-400 cursor-default">ERR</span>
                          </ErrTip>
                        ) : (
                          <span className={`font-mono font-medium ${v >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>{fmtSignedAmount(v)}</span>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 逐日明细 */}
              <div className="flex items-center gap-2 px-1 pt-1">
                <span className="text-[10px] text-app-subtext">逐日明细</span>
                <button
                  type="button"
                  onClick={toggleAllProfitDays}
                  className="text-app-subtext hover:text-app-text transition-colors p-0.5 rounded"
                  title={allProfitDaysExpanded ? '全部收起' : '全部展开'}
                >
                  {allProfitDaysExpanded ? <FoldVertical size={12} /> : <UnfoldVertical size={12} />}
                </button>
                <div className="flex-1 h-px bg-app-border"></div>
              </div>
            </div>

            {/* 逐日明细列表（仅此区域垂直滚动） */}
            <div className="grow overflow-y-auto min-h-0 mt-2 space-y-1">
              {profitResult.byDay.length === 0 ? (
                <div className="text-xs text-app-subtext text-center py-3">所选周期内无买入/卖出记录</div>
              ) : [...profitResult.byDay].reverse().map(day => {
                const expanded = expandedProfitDays.has(day.date);
                return (
                  <div key={day.date} className="bg-app-input/50 rounded overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleProfitDay(day.date)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-app-input transition-colors"
                      title={expanded ? '收起当日明细' : '展开当日明细'}
                    >
                      <ChevronDown size={12} className={`shrink-0 text-app-subtext transition-transform ${expanded ? '' : '-rotate-90'}`} />
                      <span className="text-app-subtext shrink-0 font-mono text-[11px]">{day.date}</span>
                      {taxEnabled && day.dayFees !== undefined && day.dayFees > 0 && (
                        <span className="shrink-0 font-mono text-[10px] text-app-subtext">税 {day.dayFees.toFixed(2)}</span>
                      )}
                      {day.dayRealized !== 0 && (
                        <span className={`shrink-0 font-mono text-[11px] font-bold ${day.dayRealized >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>{fmtSignedAmount(day.dayRealized)}</span>
                      )}
                      <span className="ml-auto shrink-0 whitespace-nowrap font-mono text-[11px] text-app-subtext">买 {day.buys.length} · 卖 {day.sells.length}</span>
                    </button>
                    {expanded && (
                      <div className="space-y-1 px-2 pb-2">
                        {[...day.buys, ...day.sells]
                          .sort((a, b) => b.time - a.time)
                          .map((tx, i) => {
                            const isSell = tx.pnl !== undefined;
                            return (
                              <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs px-2 py-1 bg-app-card/70 rounded">
                                <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${isSell ? 'bg-green-500/20 text-brand-green' : 'bg-red-500/20 text-brand-red'}`}>{isSell ? '卖出' : '买入'}</span>
                                <span className="shrink-0 text-[10px] text-app-subtext">{tx.stockName}</span>
                                <span className="shrink-0 flex items-center gap-1 font-mono text-[10px] text-app-subtext">
                                  <span>{tx.price}</span>
                                  <span>×</span>
                                  <span>{Number.isInteger(tx.shares) ? tx.shares : tx.shares.toFixed(2)}</span>
                                  {taxEnabled && tx.fees && tx.fees.total > 0 && (
                                    <>
                                      <span>{isSell ? '−' : '+'}</span>
                                      <FeeTip fees={tx.fees} grossAmount={tx.grossAmount ?? tx.amount} side={isSell ? 'sell' : 'buy'}>
                                        <span>{tx.fees.total.toFixed(2)}</span>
                                      </FeeTip>
                                    </>
                                  )}
                                  <span>=</span>
                                  <span>{tx.amount.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</span>
                                </span>
                                {(() => {
                                  const sellPnl = isSell && tx.err ? (
                                    <ErrTip
                                      price={tx.price}
                                      shares={tx.shares}
                                      amount={tx.grossAmount ?? tx.amount}
                                      errShares={tx.errShares}
                                      availableShares={tx.shares - (tx.errShares ?? 0)}
                                      dateLabel={`${new Date(tx.time).getMonth() + 1}月${new Date(tx.time).getDate()}日`}
                                    >
                                      <span className="shrink-0 font-mono text-[11px] font-bold text-orange-400">ERR</span>
                                    </ErrTip>
                                  ) : isSell && tx.pnl !== 0 && (
                                    <span className={`shrink-0 font-mono text-[11px] font-bold ${(tx.pnl ?? 0) >= 0 ? 'text-brand-red' : 'text-brand-green'}`}>{fmtSignedAmount(tx.pnl!)}</span>
                                  );
                                  return tx.pairs && tx.pairs.length > 0
                                    ? <PairTip pairs={tx.pairs} fmtPrice={(v) => formatPrice(v, tx.stockName)}>{sellPnl}</PairTip>
                                    : sellPnl;
                                })()}
                                <span className="ml-auto shrink-0 font-mono text-[10px] text-app-subtext">{new Date(tx.time).toLocaleTimeString('zh-CN', { hour12: false })}</span>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 全量备份导入导出（底部，非滚动） */}
            <div className="shrink-0 mt-2 pt-2 border-t border-app-border flex items-center gap-2 px-1">
              <span className="text-[11px] text-app-subtext shrink-0">交易历史全量备份</span>
              <button
                type="button"
                onClick={() => onExportFullBackup?.()}
                disabled={!onExportFullBackup}
                className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-app-subtext hover:text-app-text border border-app-border rounded hover:border-app-text/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="导出全部股票的交易历史 + 流水账 + 设置到 JSON"
              >
                备份
              </button>
              <button
                type="button"
                onClick={() => fullBackupInputRef.current?.click()}
                disabled={!onImportFullBackup}
                className="flex items-center gap-1 px-2 py-0.5 text-[10px] text-app-subtext hover:text-app-text border border-app-border rounded hover:border-app-text/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title="从 JSON 恢复全部交易历史 + 流水账 + 设置"
              >
                恢复
              </button>
              <input
                ref={fullBackupInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) onImportFullBackup?.(f);
                  e.target.value = '';
                }}
              />
              <span className="ml-auto shrink-0 font-mono text-[10px] text-app-subtext">{profitRangeLabel}</span>
            </div>
            </div> {/* 内层 p-4 flex-1 包裹 */}
          </div>
        )}
      </div>
      )}
      {showAccountPage && (() => {
        // 记账持仓（份额 > 0），代码/名称/份额三列一一对应，供 Excel 页核对「持有数量」
        const held = stocks
          .map(s => ({ code: s.code, name: s.name, shares: calcPositionFromTrades(s.stockTrades || []).shares }))
          .filter(h => h.shares > 0);
        return (
          <StockAccountPage
            onClose={() => onCloseAccountPage?.()}
            stockCodes={stocks.map(s => s.code)}
            stockNames={stocks.map(s => s.name)}
            heldStockCodes={held.map(h => h.code)}
            heldStockNames={held.map(h => h.name)}
            heldStockShares={held.map(h => h.shares)}
            stockTradeInfo={stocks.map(s => ({ code: s.code, name: s.name, trades: s.stockTrades || [] }))}
            onCreateTradeFromExcel={handleCreateTradeFromExcel}
          />
        );
      })()}
      {backtestStock && (
        <BacktestModal stock={backtestStock} onClose={() => setBacktestStock(null)} onPresetsDirty={onBacktestPresetsDirty} tagParams={tagParams} customTags={customTags} onQuickTrade={handleChartQuickTrade} suspendEsc={!!tradeInfoStock} onPendingTradeClick={handlePendingPriceEdit} onChartPricePick={handleChartPricePick} priceProbeEnabled={!!tradeInfoStock && (tradeInfoAboveBacktest || tradeInfoStock.code === backtestStock?.code)} />
      )}
    </div>
  );
};
