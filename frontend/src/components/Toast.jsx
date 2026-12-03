import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import React, { createContext, useCallback, useContext, useState } from 'react';

const ToastContext = createContext(null);

const TONES = {
  success: { icon: CheckCircle2, cls: 'border-risk-low/30 text-risk-low' },
  error: { icon: AlertTriangle, cls: 'border-risk-critical/30 text-risk-critical' },
  info: { icon: Info, cls: 'border-accent/30 text-accent' },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const push = useCallback((message, tone = 'info', ttl = 3500) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ttl);
  }, []);

  const dismiss = (id) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] w-[min(20rem,calc(100vw-2rem))] space-y-2" aria-live="polite" aria-relevant="additions">
        {toasts.map((t) => {
          const { icon: Icon, cls } = TONES[t.tone] || TONES.info;
          return (
            <div key={t.id} className={`card px-3.5 py-3 flex items-start gap-2.5 border ${cls}`}>
              <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1 break-words text-sm text-gray-300">{t.message}</div>
              <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="text-gray-500 hover:text-white"><X size={14} aria-hidden="true" /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext) || (() => {});
}
