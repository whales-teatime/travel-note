'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Plane } from 'lucide-react';

const motionKey = 'route-note-seasonal-effects';
export const quiet = () => document.documentElement.dataset.motion === 'off';

export function setMotion(enabled: boolean) {
  const mode = enabled ? 'on' : 'off';
  document.documentElement.dataset.motion = mode;
  try {
    localStorage.setItem(motionKey, mode);
  } catch {
    /* session only */
  }
}

export function MotionPreference() {
  useLayoutEffect(() => {
    try {
      document.documentElement.dataset.motion =
        localStorage.getItem(motionKey) === 'off' ? 'off' : 'on';
    } catch {
      /* keep default */
    }
  }, []);
  return null;
}

export function Landscape({ enabled }: { enabled: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    if (!el || !enabled || quiet() || !matchMedia('(pointer:fine)').matches)
      return;
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'mouse')
        el.style.translate = `${(0.5 - e.clientX / innerWidth) * 16}px ${(0.5 - e.clientY / innerHeight) * 12}px`;
    };
    const reset = () => {
      el.style.translate = '';
    };
    window.addEventListener('pointermove', move);
    document.addEventListener('pointerleave', reset);
    return () => {
      window.removeEventListener('pointermove', move);
      document.removeEventListener('pointerleave', reset);
      reset();
    };
  }, [enabled]);
  return <div className="home-season-wash" ref={layer} aria-hidden="true" />;
}

export function celebrate(
  origin: HTMLElement,
  style: 'burst' | 'petals' = 'burst',
) {
  if (quiet()) return;
  const r = origin.getBoundingClientRect();
  const colors = [
    '#f28e9c',
    '#ffbe58',
    '#90cfbd',
    '#fff5cf',
    '#8cace8',
    '#ef7359',
  ];
  for (let i = 0; i < 32; i++) {
    const bit = document.createElement('i');
    const x = (Math.random() - 0.5) * 245,
      y = -35 - Math.random() * 88;
    bit.style.cssText = `position:fixed;pointer-events:none;z-index:1100;left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;width:${4 + Math.random() * 5}px;height:10px;border-radius:${i % 3 ? '100% 0 100% 45%' : '2px'};background:${colors[i % 6]}`;
    bit.ariaHidden = 'true';
    document.body.appendChild(bit);
    const petals = style === 'petals';
    const anim = bit.animate(
      petals
        ? [
            { transform: 'translate(0,0) scale(.35)', opacity: 0 },
            { offset: 0.14, opacity: 1 },
            { offset: 0.48, opacity: 0.9 },
            {
              transform: `translate(${x * 1.28}px,${y}px) rotate(${x * 2}deg) scale(.8)`,
              opacity: 0,
            },
          ]
        : [
            { transform: 'scale(.3)', opacity: 0 },
            { offset: 0.1, opacity: 1 },
            {
              offset: 0.42,
              transform: `translate(${x * 0.78}px,${y}px) rotate(${x * 2}deg)`,
              opacity: 1,
            },
            {
              transform: `translate(${x}px,${y + 105}px) rotate(${x * 4}deg)`,
              opacity: 0,
            },
          ],
      {
        duration: (petals ? 1280 : 860) + Math.random() * 460,
        easing: petals
          ? 'cubic-bezier(.23,.46,.44,1)'
          : 'cubic-bezier(.15,.58,.5,1)',
      },
    );
    anim.onfinish = anim.oncancel = () => bit.remove();
  }
}

export function Flight() {
  return (
    <span aria-hidden="true" className="diary-flight">
      <Plane size={24} fill="currentColor" />
    </span>
  );
}

export function useSlidingTab(active: string) {
  const tabs = useRef<HTMLDivElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = tabs.current?.querySelector<HTMLElement>('[aria-selected=true]');
    if (!el) return;
    const { offsetLeft: x, offsetTop: y } = el,
      old = last.current;
    last.current = { x, y };
    if (old && !quiet())
      el.querySelector('.day-glider')?.animate(
        [{ translate: `${old.x - x}px ${old.y - y}px` }, { translate: '0 0' }],
        { duration: 290, easing: 'cubic-bezier(.2,.85,.32,1)' },
      );
  }, [active]);
  return tabs;
}

export function useStopMotion(order: string) {
  const list = useRef<HTMLDivElement>(null);
  const prev = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const next = new Map<string, number>();
    list.current
      ?.querySelectorAll<HTMLElement>('[data-stop-id]')
      .forEach((card) => {
        const id = card.dataset.stopId!,
          top = card.offsetTop,
          old = prev.current.get(id);
        next.set(id, top);
        if (old !== undefined && top !== old && !quiet())
          card.animate(
            [{ translate: `0 ${old - top}px` }, { translate: '0 0' }],
            { duration: 280, easing: 'cubic-bezier(.2,.85,.26,1)' },
          );
      });
    prev.current = next;
  }, [order]);
  return list;
}

export function WhaleLoader() {
  return <span aria-hidden="true" className="diary-whale" />;
}
