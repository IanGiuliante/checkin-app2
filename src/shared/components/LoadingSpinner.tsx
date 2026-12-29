interface LoadingSpinnerProps {
  label?: string;
  fullScreen?: boolean;
}

export function LoadingSpinner({
  label = 'Cargando...',
  fullScreen = false,
}: LoadingSpinnerProps) {
  const wrapper = fullScreen
    ? 'flex min-h-screen flex-col items-center justify-center bg-canvas text-prussian p-6'
    : 'flex flex-col items-center justify-center py-12 text-slate-500';

  return (
    <div className={wrapper}>
      <div className="h-9 w-9 animate-spin rounded-full border-4 border-prussian/20 border-t-prussian" />
      <p className="mt-3 text-sm font-medium">{label}</p>
    </div>
  );
}
