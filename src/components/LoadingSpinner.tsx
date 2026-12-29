import { Loader2 } from 'lucide-react';

interface LoadingSpinnerProps {
  label?: string;
  fullScreen?: boolean;
  dark?: boolean;
}

export function LoadingSpinner({
  label = 'Cargando...',
  fullScreen = false,
  dark = false,
}: LoadingSpinnerProps) {
  const content = (
    <div
      className={`flex flex-col items-center justify-center gap-3 ${
        dark ? 'text-slate-300' : 'text-slate-600'
      }`}
    >
      <Loader2
        className={`h-8 w-8 animate-spin ${dark ? 'text-sky-400' : 'text-blue-600'}`}
      />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );

  if (fullScreen) {
    return (
      <div
        className={`flex min-h-screen w-full items-center justify-center ${
          dark ? 'bg-slate-950' : 'bg-slate-50'
        }`}
      >
        {content}
      </div>
    );
  }
  return <div className="py-12">{content}</div>;
}
