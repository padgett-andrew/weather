"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

interface SheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly subtitle?: string;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}

/**
 * Native <dialog> Sanctuary Sheet: bottom drawer on mobile with drag-down
 * dismissal, centered modal card on desktop.
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: SheetProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const startYRef = useRef<number | null>(null);
  const deltaYRef = useRef<number>(0);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    startYRef.current = e.clientY;
    deltaYRef.current = 0;
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (startYRef.current === null || !dialogRef.current) return;
    const dy = Math.max(0, e.clientY - startYRef.current);
    deltaYRef.current = dy;
    if (dy > 4) {
      dialogRef.current.style.transform = `translateY(${dy}px)`;
    }
  }

  function handlePointerUp() {
    if (startYRef.current === null || !dialogRef.current) return;
    const dy = deltaYRef.current;
    startYRef.current = null;
    deltaYRef.current = 0;
    dialogRef.current.style.transform = "";
    if (dy > 90) {
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="sanctuary-sheet"
    >
      <div className="flex max-h-[90dvh] flex-col sm:max-h-[86dvh]">
        {/* Mobile drag handle + header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="shrink-0 touch-none border-b border-border px-5 pb-3.5 pt-2.5 sm:pt-4"
        >
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-border-strong sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold tracking-tight text-text">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-xs text-muted">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sheet"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-surface-elevated text-text-secondary transition hover:bg-surface-hover hover:text-text"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>

        {footer && (
          <div
            className="shrink-0 border-t border-border bg-surface-calm/70 px-5 py-3"
            style={{ paddingBottom: "calc(0.75rem + var(--safe-bottom))" }}
          >
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}
