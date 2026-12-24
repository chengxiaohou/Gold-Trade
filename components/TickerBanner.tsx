// 滚动播报条：把「持仓买入单涨跌提醒」做成广告牌式横向循环滚动。
// 数据由 services/tradeTicker.buildTickerItems 统一计算（与交易弹窗做T浮盈同源），本组件只负责展示与动画。
// 动画用 rAF 手动推进 transform（合成层），不触发重排：
//   · 鼠标移入暂停，移出继续（从当前位置续播，不回到开头）；
//   · 滚轮/触控板可手动横向拨动（触控板双指左右 = deltaX，普通鼠标滚轮 = deltaY，统一换算成横向位移），
//     拨动后位置会被归一化到 [−内容宽, 0]，循环依旧无缝。
import React, { useEffect, useRef, useState } from 'react';
import type { TickerItem, TickerLot, TickerKind } from '../services/tradeTicker';
import { formatPrice } from '../services/indicators';
import { useLongPress } from '../hooks/useLongPress';

const SCROLL_SPEED = 55; // 像素/秒
const RESUME_DELAY_MS = 500; // 暂停解除后等待多久才继续滚动（毫秒）

const formatDay = (ts: number): string => {
  if (!ts) return '-';
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const fmtAmount = (v: number): string => `¥${Math.abs(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// 价格展示统一走 formatPrice：股票 2 位小数、ETF 3 位小数（如 16.9 → 16.90），不可自定义
// 涨跌幅展示与列表「涨跌幅」列同口径：带正负号，如 +5.23% / -3.10%
const formatPct = (v: number): string => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(2)}%`;

function TickerGroup({ items, groupKey, trailingSeparator, onLotClick, onItemLongPress }: {
  items: TickerItem[];
  groupKey?: string;
  trailingSeparator?: boolean;
  onLotClick?: (stockId: string, anchor: HTMLElement, lot?: TickerLot) => void;
  onItemLongPress?: (stockId: string, kind: TickerKind, dir: 'up' | 'down', anchor: HTMLElement) => void;
}) {
  // 长按某条播报：弹出「该股该类型 N 天内不再播报」的小面板。
  // 触发回调需要"被按的那个元素"（用来定位面板），而长按判定只带坐标，
  // 所以用可变 holder 把元素挂在按下时捕获（payload 在 down 阶段被 hook 保存引用）。
  const holdersRef = useRef(new Map<string, { stockId: string; kind: TickerKind; dir: 'up' | 'down'; el: HTMLElement | null }>());
  const itemLongPress = useLongPress<{ stockId: string; kind: TickerKind; dir: 'up' | 'down'; el: HTMLElement | null }>((p) => {
    if (p.el) onItemLongPress?.(p.stockId, p.kind, p.dir, p.el);
  });
  const longPressProps = (item: TickerItem) => {
    if (!onItemLongPress) return {};
    const key = `${item.stockId}::${item.kind}::${item.dir}`;
    let holder = holdersRef.current.get(key);
    if (!holder) {
      holder = { stockId: item.stockId, kind: item.kind, dir: item.dir, el: null };
      holdersRef.current.set(key, holder);
    }
    const h = holder;
    const base = itemLongPress.bindWith(h);
    return {
      ...base,
      onPointerDown: (e: React.PointerEvent) => { h.el = e.currentTarget as HTMLElement; base.onPointerDown(e); },
      onTouchStart: (e: React.TouchEvent) => { h.el = e.currentTarget as HTMLElement; base.onTouchStart(e); },
      onMouseDown: (e: React.MouseEvent) => { h.el = e.currentTarget as HTMLElement; base.onMouseDown(e); },
    };
  };
  // 长按已处理：吞掉紧随其后的 click，避免同时打开交易弹窗
  const swallow = () => itemLongPress.swallowClick();
  // 兜底：以「按下 → 松手时那次 click」的时长判定长按。
  // 定时器在移动端可能被节流/被浏览器手势打断，而 click 一定会来；
  // 只要按住超过 LONG_PRESS_CLICK_MS 就按长按处理，避免退化成一打开交易弹窗。
  const LONG_PRESS_CLICK_MS = 450;
  const pressRef = useRef<{ key: string; at: number; el: HTMLElement | null } | null>(null);
  const lastOpenAtRef = useRef(0);
  const keyOf = (item: TickerItem) => `${item.stockId}::${item.kind}::${item.dir}`;
  const handleClick = (item: TickerItem, e: React.MouseEvent<HTMLElement>): boolean => {
    const press = pressRef.current;
    pressRef.current = null;
    const isLongHold = !!press && press.key === keyOf(item) && Date.now() - press.at >= LONG_PRESS_CLICK_MS;
    if (!isLongHold) return swallow(); // 定时器已触发过也吞掉这次 click
    if (Date.now() - lastOpenAtRef.current < 500) return true; // 定时器已开过面板，不重复开
    lastOpenAtRef.current = Date.now();
    onItemLongPress?.(item.stockId, item.kind, item.dir, press!.el ?? e.currentTarget);
    return true;
  };
  // 悬停某一笔播报时，只给该笔里的着色文字加下划线。
  // 用下边框而不是 text-decoration：flex 行内盒子的 text-decoration 常被行高裁掉，看起来断续。
  const U = 'border-b border-transparent group-hover/lot:border-current';
  // 循环滚动会渲染两份内容（第二份用于首尾衔接）。两份都必须可点：
  // 之前只让第一份可点，导致可视区域滑到第二份时点击毫无反应（移动端尤其明显）。
  const clickable = !!onLotClick;
  const open = (stockId: string, e: React.MouseEvent<HTMLElement>, lot?: TickerLot) => {
    if (clickable) onLotClick?.(stockId, e.currentTarget as HTMLElement, lot);
  };
  return (
    <div className="flex items-center shrink-0" aria-hidden={groupKey ? true : undefined}>
      {items.map((item, i) => {
        // 挂单条目统一用交易列的「挂单橙」（text-orange-400）；持仓买入与买回提示仍按涨红跌绿
        const isPending = item.kind === 'nearFill' || item.kind === 'expiring';
        const color = isPending ? 'text-orange-400' : item.dir === 'up' ? 'text-brand-red' : 'text-brand-green';
        return (
          <span key={`${groupKey ?? ''}${item.stockId}-${item.dir}-${item.kind}`} className="flex items-baseline whitespace-nowrap text-[11px] font-semibold leading-none" {...longPressProps(item)}
            onPointerDownCapture={(e) => { pressRef.current = { key: keyOf(item), at: Date.now(), el: e.currentTarget as HTMLElement }; }}
          >
            {/* 股票之间只留间距，不再画分隔符 */}
            {i > 0 && <span className="mx-2" />}
            {/* 股票名（标题）后可跟该股现价；名字与价格都可点开交易弹窗 */}
            <span
              onClick={(e) => { if (handleClick(item, e)) { e.stopPropagation(); return; } open(item.stockId, e); }}
              className={`${color}${clickable ? ' cursor-pointer' : ''}`}
            >【{item.stockName}{item.price > 0 ? <span className="font-mono">｜{formatPrice(item.price, item.stockName)}</span> : null}】</span>
            {item.lots.map((lot, j) => (
              // 按交易单区分点击区域：整笔（含灰色文字）可点，下划线只出现在该笔的着色文字上
              <button
                key={j}
                type="button"
                disabled={!clickable}
                onClick={(e) => { if (handleClick(item, e)) { e.stopPropagation(); return; } if (clickable) onLotClick?.(item.stockId, e.currentTarget, lot); }}
                className={`inline-flex items-baseline bg-transparent border-0 p-0 m-0 text-left font-semibold group/lot${clickable ? ' cursor-pointer' : ''}`}
              >
                {/* 同一只股票不同单子之间保留分隔符，间距收紧到最小 */}
                {j > 0 && <span className="text-app-border mx-0.5">｜</span>}
                <span className="text-app-subtext font-mono">{formatDay(lot.date)}</span>
                {/* 整行统一字号/字重，只用颜色区分主次与涨跌 */}
                <span className={`${color} mx-1 ${U}`}>{lot.statusLabel}</span>
                {/* 挂单条目：先给挂单价格，再跟上与现价的价差 */}
                {item.kind !== 'rebuy' && lot.orderPrice != null && (
                  <span className="font-mono text-app-subtext">{formatPrice(lot.orderPrice, item.stockName)}</span>
                )}
                {/* 买回条目：卖出（日期 + 标签 + 价格）→ 回落到买点（同样带日期/标签/价格）+ 现价距买点的百分比 */}
                {item.kind === 'rebuy' ? (
                  <>
                    {lot.sellPrice != null && (
                      <span className={`font-mono text-brand-green ${U}`}>{formatPrice(lot.sellPrice, item.stockName)}</span>
                    )}
                    <span className="text-app-subtext mx-1">，已回落到</span>
                    {lot.buyDate != null && (
                      <span className="font-mono text-app-subtext">{formatDay(lot.buyDate)}</span>
                    )}
                    <span className={`text-brand-red mx-1 ${U}`}>{lot.buyLabel ?? '买入'}</span>
                    {lot.buyPrice != null && (
                      <span className={`font-mono text-brand-red ${U}`}>{formatPrice(lot.buyPrice, item.stockName)}</span>
                    )}
                    {lot.pct != null && (
                      <>
                        {/* 先标方向（现价在买点上方/下方），再给差价：
                            正数（还在买点上方）用中性灰，负数（已跌破买点）才用绿 */}
                        <span className="text-app-subtext ml-1">{lot.pct >= 0 ? '上方' : '下方'}</span>
                        <span className={`font-mono ml-1 ${lot.pct >= 0 ? 'text-app-subtext' : `text-brand-green ${U}`}`}>{formatPct(lot.pct)}</span>
                        <span className="text-app-subtext">位置</span>
                      </>
                    )}
                    {/* 现价相对卖出点的差距（恒为负，表示已从卖出点回落多少） */}
                    {lot.sellGapPct != null && (
                      <>
                        <span className="text-app-subtext ml-1">距卖出</span>
                        <span className={`font-mono text-brand-green ml-1 ${U}`}>{formatPct(lot.sellGapPct)}</span>
                      </>
                    )}
                  </>
                ) : lot.pct != null && (
                  // 涨跌幅与列表涨跌幅列一致：正负号 + 数字整体着色（红涨绿跌）
                  <span className={`font-mono ${color} ${U}`}>{formatPct(lot.pct)}</span>
                )}
                {lot.amount != null && (
                  <>
                    <span className="text-app-subtext ml-1">获利</span>
                    <span className={`font-mono text-brand-red ml-1 ${U}`}>{fmtAmount(lot.amount)}</span>
                  </>
                )}
                {/* 下跌条目：股息网格差距（该笔买入价股息率 与 现价股息率之差），与交易弹窗同一套计算。
                    股息率本身中性灰，后面的差值随该笔涨跌着色 */}
                {lot.divText && (() => {
                  const bar = lot.divText.indexOf('｜');
                  const rate = bar >= 0 ? lot.divText.slice(0, bar) : lot.divText;
                  const gap = bar >= 0 ? lot.divText.slice(bar + 1) : '';
                  return (
                    <>
                      <span className="text-app-subtext ml-1">股息</span>
                      <span className="font-mono text-app-subtext ml-1">{rate}</span>
                      {gap && <span className={`font-mono ${color} ml-1 ${U}`}>{gap}</span>}
                    </>
                  );
                })()}
                {/* 挂单价差：着色规则与列表「交易」列一致 —— 只有已到价（可能已成交）才橙，
                    未到价保持普通行文字灰；「即将成交 / 当日过期」等说明文字一律中性灰 */}
                {lot.gapPct != null && (
                  <span className={`font-mono ml-1 ${lot.likelyFill ? `text-orange-400 ${U}` : 'text-app-rowtext'}`}>{formatPct(lot.gapPct)}</span>
                )}
                {lot.note && <span className="text-app-subtext ml-1">{lot.note}</span>}
              </button>
            ))}
            {item.hiddenCount > 0 && <span className="text-app-subtext ml-1">等 {item.hiddenCount} 单</span>}
          </span>
        );
      })}
      {/* 两份内容首尾相接时，用与股票间相同的间距保证两组宽度完全一致（循环位移无接缝） */}
      {trailingSeparator && <span className="mx-2" />}
    </div>
  );
}

export default function TickerBanner({ items, emptyText, onLotClick, onItemLongPress }: {
  items: TickerItem[];
  emptyText?: string;
  onLotClick?: (stockId: string, anchor: HTMLElement, lot?: TickerLot) => void;
  // 长按某条播报（股票 + 类型）：交给页面弹出「N 天内不播报该类型」的小面板
  onItemLongPress?: (stockId: string, kind: TickerKind, dir: 'up' | 'down', anchor: HTMLElement) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  // 位移与内容宽度放在 ref 里：动画/滚轮都直接写 transform，不触发 React 重渲染
  const offsetRef = useRef(0);
  const contentWidthRef = useRef(0);
  const pausedRef = useRef(false);
  // 恢复滚动的等待截止时间（performance.now 口径）：暂停解除后需等待 RESUME_DELAY_MS 才继续滚动
  const resumeAtRef = useRef(0);
  const pauseAuto = () => { pausedRef.current = true; };
  const resumeAuto = () => {
    pausedRef.current = false;
    resumeAtRef.current = performance.now() + RESUME_DELAY_MS;
  };

  const applyTransform = () => {
    const el = trackRef.current;
    if (el) el.style.transform = `translate3d(${offsetRef.current}px, 0, 0)`;
  };
  // 位移归一化到 (-内容宽, 0]：手动拨动越界后仍能无缝循环
  const normalize = () => {
    const w = contentWidthRef.current;
    if (!(w > 0)) return;
    while (offsetRef.current <= -w) offsetRef.current += w;
    while (offsetRef.current > 0) offsetRef.current -= w;
  };

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const apply = () => setReduceMotion(mq.matches);
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, []);

  // 内容比容器宽才滚动。
  // 只做「测量 + 归一化」，绝不重置位移：价格刷新/BOLL 拉取等后台动作导致的重渲染
  // 会让 items 引用变化、ResizeObserver 触发，如果这里归零就会表现为「滚动顿一下」。
  const hasItems = items.length > 0;
  useEffect(() => {
    const wrap = wrapRef.current;
    const group = groupRef.current;
    if (!wrap || !group) return;
    const measure = () => {
      const w = group.scrollWidth;
      contentWidthRef.current = w;
      const need = w > wrap.clientWidth + 4;
      setScrollable(prev => (prev === need ? prev : need));
      normalize();
      applyTransform();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    ro.observe(group);
    return () => ro.disconnect();
  }, [hasItems]);

  const animate = scrollable && !reduceMotion;

  // rAF 推进：暂停时只保留当前位移，不前进（滚轮仍可改 offset）
  // 恢复滚动统一走 resumeAuto()：解除暂停后再等 0.5 秒才继续，避免刚松手/刚移出就突然动起来
  useEffect(() => {
    if (!animate) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (!pausedRef.current && now >= resumeAtRef.current) {
        offsetRef.current -= (SCROLL_SPEED * dt) / 1000;
        normalize();
      }
      applyTransform();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animate]);

  // 滚轮 / 触控板横向拨动：主轴是 deltaX（双指左右）就用 deltaX，否则用 deltaY（鼠标滚轮竖向）换算成横向
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap || !scrollable) return;
    const onWheel = (e: WheelEvent) => {
      if (!(contentWidthRef.current > 0)) return;
      e.preventDefault();
      // 横向手势（触控板双指左右，deltaX 占主导）保持原有方向；
      // 其余（鼠标滚轮 / 纵向滚动）统一取反。
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? -e.deltaX : -e.deltaY;
      offsetRef.current += delta;
      normalize();
      applyTransform();
    };
    wrap.addEventListener('wheel', onWheel, { passive: false });
    return () => wrap.removeEventListener('wheel', onWheel);
  }, [scrollable]);

  // 触屏 / 指针拖动：手指按下即暂停滚动，横向拖动直接跟手移动内容；纵向滑动则让给页面滚动。
  // 用原生 pointer 事件（而非 React 合成事件）直接写 transform，减少一层事件派发与批处理延迟。
  const suppressClickRef = useRef(false);
  // 指针（手指/笔）是否仍按在屏幕上：用于屏蔽 iOS 在触摸期间合成的 mouseleave，
  // 避免手指滑出热区就被误判为「悬停结束」而恢复自动滚动。
  const pointerActiveRef = useRef(false);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    let drag: { x: number; y: number; lastX: number; moved: number; locked: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, lastX: e.clientX, moved: 0, locked: false };
      pointerActiveRef.current = true;
      pauseAuto();
      // 不在按下时捕获指针：捕获会把后续 click 重定向到本容器，导致单子的「点击打开交易弹窗」失效。
      // 等真正横向拖动锁定时再捕获（见 onMove），那时已经不需要点击了。
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      if (!drag.locked) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        // 纵向意图更明显（且超过阈值）时放弃横向拖动，交给页面纵向滚动
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
          drag = null;
          pointerActiveRef.current = false;
          resumeAuto();
          return;
        }
        if (Math.abs(dx) < 4) return;
        drag.locked = true;
        drag.lastX = e.clientX;
        // 锁定为横向拖动后再捕获：手指滑出热区仍能持续收到 move 事件（与原生可滚动控件一致）
        try { wrap.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
        return;
      }
      const step = e.clientX - drag.lastX;
      drag.lastX = e.clientX;
      drag.moved += Math.abs(step);
      if (!(contentWidthRef.current > 0)) return;
      offsetRef.current += step; // 1:1 跟手，不取反
      normalize();
      applyTransform();
    };
    const onUp = (e: PointerEvent) => {
      const d = drag;
      drag = null;
      pointerActiveRef.current = false;
      if (d && d.moved > 8) {
        // 拖动后抬手不应触发播报条的点击（打开交易弹窗）
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      }
      // 鼠标抬起时若仍悬停在播报条内，保持暂停（等 mouseleave 再恢复），
      // 否则「点一下」后鼠标没移开就立刻又滚起来
      if (e.pointerType === 'mouse') {
        const r = wrap.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (inside) return;
      }
      resumeAuto();
    };
    wrap.addEventListener('pointerdown', onDown);
    wrap.addEventListener('pointermove', onMove);
    wrap.addEventListener('pointerup', onUp);
    wrap.addEventListener('pointercancel', onUp);
    return () => {
      wrap.removeEventListener('pointerdown', onDown);
      wrap.removeEventListener('pointermove', onMove);
      wrap.removeEventListener('pointerup', onUp);
      wrap.removeEventListener('pointercancel', onUp);
    };
  }, []);

  if (items.length === 0) {
    return (
      <div className="flex-1 min-w-0 h-5 flex items-center text-[11px] font-semibold text-app-subtext whitespace-nowrap truncate">
        {emptyText ?? '暂无触发播报的持仓'}
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className="flex-1 min-w-0 h-5 flex items-center overflow-hidden select-none"
      // 横向手势由本组件接管，纵向仍交给页面滚动
      style={{ touchAction: 'pan-y' }}
      onMouseEnter={() => { pauseAuto(); }}
      onMouseLeave={() => { if (!pointerActiveRef.current) resumeAuto(); }}
      onClickCapture={(e) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div ref={trackRef} className="flex w-max items-center will-change-transform">
        <div ref={groupRef} className="shrink-0">
          <TickerGroup items={items} trailingSeparator={animate} onLotClick={onLotClick} onItemLongPress={onItemLongPress} />
        </div>
        {animate && <TickerGroup items={items} groupKey="dup-" trailingSeparator onLotClick={onLotClick} onItemLongPress={onItemLongPress} />}
      </div>
    </div>
  );
}
