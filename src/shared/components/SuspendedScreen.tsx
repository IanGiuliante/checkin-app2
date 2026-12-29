import { ShieldAlert, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export function SuspendedScreen({ companyName }: { companyName?: string }) {
  const { logout } = useAuth();

  return (
    <div className="flex min-h-screen items-center justify-center bg-prussian p-6 text-white">
      <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-prussian-light p-8 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
          <ShieldAlert className="h-9 w-9" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Servicio suspendido</h1>
        <p className="mt-3 text-sm text-slate-300">
          La cuenta de{' '}
          <span className="font-semibold text-white">
            {companyName || 'tu empresa'}
          </span>{' '}
          se encuentra temporalmente suspendida. Comunicate con soporte para regularizar el
          acceso.
        </p>
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}
