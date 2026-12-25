import { useEffect, useId, useRef, type ReactNode } from 'react';

const CAN_FOCUS = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/**
 * A card over the page. While it's open the keyboard stays in it (Tab goes round, Escape closes), a screen reader is
 * told the page behind is out of reach, and when it closes you're back on whatever opened it.
 */
export function Dialog({ title, onClose, children, id }: { title: string; onClose: () => void; children: ReactNode; /** changes when the card's contents do */ id: string }) {
  const box = useRef<HTMLDivElement>(null);
  const label = useId();
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter((el) => el.offsetParent !== null);
      const first = all[0], last = all[all.length - 1], on = document.activeElement;
      if (!first) { e.preventDefault(); return; }
      if (!box.current.contains(on) || (e.shiftKey ? on === first || on === box.current : on === last)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    document.addEventListener('keydown', key, true);
    const page = document.querySelector('.app');
    page?.setAttribute('inert', '');
    document.body.classList.add('has-dialog');
    return () => {
      document.removeEventListener('keydown', key, true);
      page?.removeAttribute('inert');
      document.body.classList.remove('has-dialog');
      if (from?.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  // a new card (or the same one showing something else) is read from its top
  useEffect(() => { box.current?.focus({ preventScroll: true }); box.current?.scrollTo?.(0, 0); }, [id]);
  return (
    <div className="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={label} ref={box} tabIndex={-1}>
        <header><h2 id={label}>{title}</h2><button className="btn sm" onClick={onClose}>Close</button></header>
        <div className="body">{children}</div>
      </div>
    </div>
  );
}
