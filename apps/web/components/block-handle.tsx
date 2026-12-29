import { GripVertical } from 'lucide-react';
import { useEffect, useRef, type PointerEvent } from 'react';

export function reorder<T>(items: T[], from: number, to: number) {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// Pointer capture also supports dragging a handle on touch screens without disabling page scrolling.
export function BlockHandle({ group, index, count, label, move }: {
  group: string; index: number; count: number; label: string; move: (target: number) => void;
}) {
  const drag = useRef<{ source: HTMLElement; target?: HTMLElement; frame: number; x: number; y: number } | null>(null);
  useEffect(() => () => {
    const state = drag.current;
    if (!state) return;
    cancelAnimationFrame(state.frame);
    if (state.target) delete state.target.dataset.drop;
    delete state.source.dataset.moving;
    drag.current = null;
  }, []);
  if (count < 2) return null;

  function locate(x: number, y: number) {
    const state = drag.current;
    if (!state) return;
    const selector = '[data-group="' + group + '"]';
    // A vertical drag often stays in the gutter beside the content.
    const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>(selector) ??
      document.elementFromPoint(x + 25, y)?.closest<HTMLElement>(selector);
    const target = hit && hit !== state.source ? hit : undefined;
    if (target === state.target) return;
    if (state.target) delete state.target.dataset.drop;
    state.target = target;
    if (target) target.dataset.drop = Number(target.dataset.position) < index ? 'before' : 'after';
  }

  function update() {
    const state = drag.current;
    if (!state) return;
    const { x, y } = state;
    if (y < 96 || y > innerHeight - 64) window.scrollBy(0, y < 96 ? -10 : 10);
    locate(x, y);
    state.frame = requestAnimationFrame(update);
  }

  function finish(commit: boolean) {
    const state = drag.current;
    if (!state) return;
    cancelAnimationFrame(state.frame);
    drag.current = null;
    delete state.source.dataset.moving;
    if (state.target) {
      delete state.target.dataset.drop;
      if (commit) move(Number(state.target.dataset.position));
    }
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    const source = event.currentTarget.closest<HTMLElement>('[data-group]');
    if (!source || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    source.dataset.moving = 'true';
    drag.current = { source, frame: 0, x: event.clientX, y: event.clientY };
    update();
  }
  return <button type="button" className="block-handle" aria-label={'Reorder ' + label} title="Drag to move · Alt + ↑ or ↓"
    onPointerDown={start} onPointerMove={event => {
      if (drag.current) Object.assign(drag.current, { x: event.clientX, y: event.clientY });
    }} onLostPointerCapture={() => finish(false)} onPointerUp={event => {
      locate(event.clientX, event.clientY);
      finish(true);
    }}
    onKeyDown={event => {
      if (event.key === 'Escape') finish(false);
      if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const target = index + (event.key === 'ArrowUp' ? -1 : 1);
      if (target < 0 || target >= count) return;
      move(target);
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(
        '[data-group="' + group + '"][data-position="' + target + '"] .block-handle')?.focus());
    }}><GripVertical size={17}/></button>;
}
