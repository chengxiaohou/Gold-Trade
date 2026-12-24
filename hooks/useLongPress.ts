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
interface LongPressOptions {
  /** 长按触发前的等待时间（默认 600ms） */
  delay?: number;
  /** 允许的抖动位移（px，默认 16） */
  tolerance?: number;
  /** 按下时是否允许起表（如自动刷新已开启时不再触发） */
  enabled?: () => boolean;
}

export function useLongPress<T = void>(fire: (payload: T) => void, options: LongPressOptions = {}) {
  const { delay = 600, tolerance = 16 } = options;
  const timerRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const startedAtRef = useRef(0);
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
    fireRef.current(payloadRef.current as T);
  }, []);

  const begin = useCallback((x: number, y: number, payload: T) => {
    if (timerRef.current !== null) return;
    if (enabledRef.current && !enabledRef.current()) return;
    originRef.current = { x, y };
    startedAtRef.current = Date.now();
    payloadRef.current = payload;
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
    const pending = timerRef.current !== null && origin !== null && startedAt > 0;
    if (pending) {
      const moved = x !== null && y !== null ? Math.hypot(x - origin!.x, y - origin!.y) > tolerance : false;
      if (!moved && Date.now() - startedAt >= delay - 40) {
        fireNow();
        return;
      }
    }
    clear();
  }, [clear, delay, fireNow, tolerance]);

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

  // 长按触发后紧跟的那次 click 需要被吞掉，避免同时触发单击行为
  const swallowClick = useCallback(() => {
    if (Date.now() - firedAtRef.current < 600) {
      firedAtRef.current = 0;
      return true;
    }
    return false;
  }, []);

  // 立即触发（供 contextmenu 等第二条路径使用；与定时器触发互斥，先到者生效）
  // 可显式传入 payload：contextmenu 未必紧随本元素的 pointerdown，避免用到上一行的遗留值
  const trigger = useCallback((payload?: T) => {
    clear();
    const now = Date.now();
    if (now - firedAtRef.current < 300) return;
    firedAtRef.current = now;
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

  return { bindWith, bind: bindWith(undefined as T), clear, trigger, swallowClick };
}
