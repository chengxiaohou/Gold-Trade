import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';

// 统一的长按判定：
//   起表：pointerdown / touchstart / mousedown 三族都监听（先到者起表，其余被忽略）
//   取消：位移超过 tolerance，或在页面任何位置抬手（window 级监听）
//   刻意不监听 pointercancel / touchcancel / pointerleave / mouseleave：
//   移动端长按时浏览器常会先派发这些事件（文字选择、手势识别、滚动预判、重渲染导致的元素替换），
//   一旦据此清表，表现就是「按住半天毫无反应」。真正的滚动/抬手由位移与 window 抬手事件兜住。
//   兜底：抬手时若已按住足够久（定时器可能被移动端节流、或元件中途被重渲染），就在抬手瞬间补触发一次，
//   保证「按住不放再松手」一定能生效。
//   另：需要「自定义协议跳转」等必须发生在用户手势里的动作，用 fireOnRelease —— 定时器只武装，动作在抬手事件里执行。
interface LongPressOptions {
  /** 长按触发前的等待时间（默认 600ms） */
  delay?: number;
  /** 允许的抖动位移（px，默认 16） */
  tolerance?: number;
  /** 按下时是否允许起表（如自动刷新已开启时不再触发） */
  enabled?: () => boolean;
  /**
   * 抬手补触发：专给「自定义协议跳转」这类必须发生在可信用户手势里的动作。
   * 到点照常触发一次（电脑上按住到点即生效，与旧行为一致）；
   * 移动端在 setTimeout 里发起的跳转会被静默拦截，此时页面仍可见、仍聚焦，
   * 于是在抬手事件（可信手势）里再补一次；若跳转已生效，页面被挂起/失焦，就不再补。
   */
  retryOnRelease?: boolean;
}

export function useLongPress<T = void>(fire: (payload: T) => void, options: LongPressOptions = {}) {
  const { delay = 600, tolerance = 16, retryOnRelease = false } = options;
  const timerRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const startedAtRef = useRef(0);
  /** 本次按住是否已经补跳过（同一次长按只补一次，避免连发唤起弹窗） */
  const retriedRef = useRef(false);
  /** 长按已触发、等待松手后吞掉第一次 click 的时刻（0 = 未挂起） */
  const swallowArmedRef = useRef(0);
  const payloadRef = useRef<T | null>(null);
  const firedAtRef = useRef(0);
  const fireRef = useRef(fire);
  fireRef.current = fire;
  const enabledRef = useRef(options.enabled);
  enabledRef.current = options.enabled;

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    originRef.current = null;
    startedAtRef.current = 0;
  }, []);

  const fireNow = useCallback(() => {
    // 先掐掉还没跑完的定时器：抬手补触发与定时器触发只会生效一次
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    originRef.current = null;
    startedAtRef.current = 0;
    firedAtRef.current = Date.now();
    swallowArmedRef.current = firedAtRef.current; // 松手后要吞掉那一次 click
    fireRef.current(payloadRef.current as T);
  }, []);

  const begin = useCallback((x: number, y: number, payload: T) => {
    if (timerRef.current !== null) return;
    if (enabledRef.current && !enabledRef.current()) return;
    originRef.current = { x, y };
    startedAtRef.current = Date.now();
    payloadRef.current = payload;
    retriedRef.current = false;
    swallowArmedRef.current = 0; // 新的一次按下：清掉上一次残留的待吞标记
    timerRef.current = window.setTimeout(fireNow, delay);
  }, [delay, fireNow]);

  const move = useCallback((x: number, y: number) => {
    const origin = originRef.current;
    if (!origin) return;
    if (Math.hypot(x - origin.x, y - origin.y) > tolerance) clear();
  }, [clear, tolerance]);

  // 抬手（window 级：按住期间元件被重渲染/替换也能收到）
  // 坐标用于复核位移；已按住达到 delay 但定时器还没跑（被节流/清掉），补触发一次。
  const finish = useCallback((x: number | null, y: number | null) => {
    const origin = originRef.current;
    const startedAt = startedAtRef.current;

    // retryOnRelease：到点已触发过，判断那次触发是否真的生效（协议跳转会静默失败）
    // 页面仍可见且仍聚焦 → 说明没跳走，趁此刻仍在可信手势里补一次；已跳走则不补。
    if (retryOnRelease && !retriedRef.current && firedAtRef.current > 0) {
      retriedRef.current = true;
      const withinWindow = Date.now() - firedAtRef.current <= 3000;
      const pageStillHere = typeof document === 'undefined'
        || (document.visibilityState === 'visible' && document.hasFocus());
      clear();
      if (!withinWindow) return;
      if (!pageStillHere) return; // 已跳走：保留 firedAtRef，供随后的 click 收尾
      firedAtRef.current = Date.now();
      swallowArmedRef.current = firedAtRef.current;
      fireRef.current(payloadRef.current as T);
      return;
    }

    const pending = timerRef.current !== null && origin !== null && startedAt > 0;
    if (pending) {
      const moved = x !== null && y !== null ? Math.hypot(x - origin!.x, y - origin!.y) > tolerance : false;
      if (!moved && Date.now() - startedAt >= delay - 40) {
        fireNow();
        return;
      }
    }
    clear();
  }, [clear, delay, fireNow, retryOnRelease, tolerance]);

  useEffect(() => {
    const onPointerUp = (e: PointerEvent) => finish(e.clientX, e.clientY);
    const onTouchEnd = (e: TouchEvent) => {
      const t = e.changedTouches?.[0];
      finish(t ? t.clientX : null, t ? t.clientY : null);
    };
    const onMouseUp = (e: MouseEvent) => finish(e.clientX, e.clientY);
    // 手势被系统接管（如翻页/来电）：不补触发，直接清表
    const onCancel = () => clear();
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('touchcancel', onCancel);
    return () => {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('touchcancel', onCancel);
      clear();
    };
  }, [clear, finish]);

  // 长按触发后紧跟的那次 click 需要被吞掉，避免同时触发单击行为。
  // 不能只按「触发后 600ms」判定：用户按住到点后常继续按很久才松手，松手那次 click 会漏出去。
  // 因此触发时先挂「待吞」标记，松手后第一次 click 一律吞掉（3 秒兜底，下次按下时重置）。
  const swallowClick = useCallback(() => {
    const armed = swallowArmedRef.current;
    if (armed && Date.now() - armed < 3000) {
      swallowArmedRef.current = 0;
      firedAtRef.current = 0;
      return true;
    }
    if (Date.now() - firedAtRef.current < 600) {
      firedAtRef.current = 0;
      return true;
    }
    return false;
  }, []);

  // 只查询不消费：长按刚触发过的这段时间里，触屏补发的兼容性鼠标事件（mouseenter 等）
  // 也会被当成真实悬停，需要调用方自行忽略（如徽标悬停打开的面板）
  const firedRecently = useCallback((ms = 800) => Date.now() - firedAtRef.current < ms, []);

  // 立即触发（供 contextmenu 等第二条路径使用；与定时器触发互斥，先到者生效）
  // 可显式传入 payload：contextmenu 未必紧随本元素的 pointerdown，避免用到上一行的遗留值
  const trigger = useCallback((payload?: T) => {
    clear();
    const now = Date.now();
    if (now - firedAtRef.current < 300) return;
    firedAtRef.current = now;
    swallowArmedRef.current = now;
    fireRef.current((payload !== undefined ? payload : payloadRef.current) as T);
  }, [clear]);

  // 通用事件绑定：bindWith(payload) 把「当前按的是哪一行/哪只股票」一起带进触发回调
  const bindWith = (payload: T) => ({
    onPointerDown: (e: React.PointerEvent) => begin(e.clientX, e.clientY, payload),
    onPointerMove: (e: React.PointerEvent) => move(e.clientX, e.clientY),
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (t) begin(t.clientX, t.clientY, payload);
    },
    onTouchMove: (e: React.TouchEvent) => {
      const t = e.touches[0];
      if (t) move(t.clientX, t.clientY);
    },
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button === 0) begin(e.clientX, e.clientY, payload);
    },
    onMouseMove: (e: React.MouseEvent) => move(e.clientX, e.clientY),
  });

  return { bindWith, bind: bindWith(undefined as T), clear, trigger, swallowClick, firedRecently };
}
