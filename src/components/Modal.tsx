import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title?: string;
  children: React.ReactNode;
  closeOnBackdrop?: boolean;
  maxWidthClass?: string;
  hideHeader?: boolean;
  dark?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  closeOnBackdrop = true,
  maxWidthClass = 'max-w-xl',
  hideHeader = false,
  dark = false,
}: ModalProps) {
  useEffect(() => {
    if (!open || !closeOnBackdrop) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, closeOnBackdrop, onClose]);

  if (!open) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 backdrop-blur-md sm:p-4 ${
        dark ? 'kiosk-stage-backdrop bg-slate-950/75' : 'bg-slate-900/70'
      }`}
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose?.();
        }
      }}
    >
      <div
        className={`relative flex max-h-[95vh] w-full flex-col overflow-hidden rounded-2xl shadow-2xl ${
          dark
            ? 'kiosk-stage-spotlight border border-slate-700/80 bg-slate-900 text-slate-100 ring-1 ring-white/10 [color-scheme:dark]'
            : 'bg-white'
        } ${maxWidthClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        {!hideHeader && (
          <div
            className={`flex items-center justify-between border-b px-5 py-4 ${
              dark ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <h3
              className={`text-lg font-semibold ${
                dark ? 'text-white' : 'text-slate-900'
              }`}
            >
              {title}
            </h3>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className={`rounded-lg p-1.5 transition ${
                  dark
                    ? 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                }`}
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
