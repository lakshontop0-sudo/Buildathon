import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, X, XCircle } from "lucide-react";

const ToastContext = createContext(null);

const ICONS = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const STYLES = {
  success: "text-mint-600 bg-mint-500/10 ring-mint-500/20",
  error: "text-red-600 bg-red-500/10 ring-red-500/20",
  warning: "text-amber-600 bg-amber-500/10 ring-amber-500/20",
  info: "text-brand-600 bg-brand-500/10 ring-brand-500/20",
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((message, { tone = "info", title, timeout = 4200 } = {}) => {
    const id = ++counter.current;
    setToasts((t) => [...t.slice(-3), { id, message, tone, title }]);
    if (timeout) setTimeout(() => dismiss(id), timeout);
    return id;
  }, [dismiss]);

  const value = useMemo(() => ({
    toast: push,
    success: (m, o) => push(m, { tone: "success", ...o }),
    error: (m, o) => push(m, { tone: "error", timeout: 6500, ...o }),
    warning: (m, o) => push(m, { tone: "warning", ...o }),
    info: (m, o) => push(m, { tone: "info", ...o }),
    dismiss,
  }), [push, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-5 right-5 z-[100] flex w-full max-w-sm flex-col gap-2" aria-live="polite">
        {toasts.map((t) => {
          const Icon = ICONS[t.tone] ?? Info;
          return (
            <div
              key={t.id}
              className="card animate-fade-up flex items-start gap-3 p-3.5 shadow-lift"
              role="status"
            >
              <span className={`mt-0.5 rounded-lg p-1.5 ring-1 ${STYLES[t.tone]}`}>
                <Icon size={16} strokeWidth={2.2} />
              </span>
              <div className="min-w-0 flex-1">
                {t.title && <p className="text-sm font-semibold text-navy-950">{t.title}</p>}
                <p className="text-sm leading-snug text-navy-600">{t.message}</p>
              </div>
              <button onClick={() => dismiss(t.id)} className="rounded-md p-1 text-navy-300 hover:bg-navy-50 hover:text-navy-600" aria-label="Dismiss">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
