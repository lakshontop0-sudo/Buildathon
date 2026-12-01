import { useEffect, useRef } from "react";
import { X } from "lucide-react";

export function Modal({ open, onClose, title, description, children, footer, size = "md" }) {
  const panel = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  const widths = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-navy-950/45 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        className={`relative w-full ${widths[size]} animate-fade-up overflow-hidden rounded-t-2xl bg-white shadow-lift outline-none sm:rounded-2xl`}
      >
        {(title || description) && (
          <div className="border-b border-navy-900/[0.06] px-6 py-5">
            <div className="flex items-start justify-between gap-6">
              <div>
                {title && <h3 className="text-lg font-semibold text-navy-950">{title}</h3>}
                {description && <p className="mt-1 text-sm text-navy-500">{description}</p>}
              </div>
              <button onClick={onClose} className="rounded-lg p-1.5 text-navy-300 hover:bg-navy-50 hover:text-navy-700" aria-label="Close">
                <X size={18} />
              </button>
            </div>
          </div>
        )}
        <div className="max-h-[70vh] overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-navy-900/[0.06] bg-navy-50/40 px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open, onClose, onConfirm, title, message, confirmLabel = "Confirm",
  cancelLabel = "Cancel", tone = "danger", busy = false, children,
}) {
  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose} disabled={busy}>{cancelLabel}</button>
          <button className={tone === "danger" ? "btn-danger" : "btn-primary"} onClick={onConfirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-navy-600">{message}</p>
      {children}
    </Modal>
  );
}
