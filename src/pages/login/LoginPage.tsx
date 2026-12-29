import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff, Lock, LogIn, Mail } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { roleHomePath } from '../../components/ProtectedRoute';
import { BACKEND_PROVIDER } from '../../services';

export function LoginPage() {
  const { user, login, loading } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!loading && user) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const profile = await login(email, password);
      navigate(roleHomePath(profile.role), { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(
        msg.includes('auth/invalid-credential') ||
          msg.includes('auth/wrong-password') ||
          msg.includes('auth/user-not-found')
          ? 'Email o contraseña incorrectos.'
          : msg || 'No se pudo iniciar sesión.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 p-4 text-slate-100 [color-scheme:dark]">
      {/* Fondo ambiental sutil en estética Kiosk / Admin para refracción cristal */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="absolute -left-24 -top-24 h-[440px] w-[440px] rounded-full bg-sky-500/[0.14] blur-[110px]" />
        <div className="absolute -right-24 top-[22%] h-[400px] w-[400px] rounded-full bg-indigo-500/[0.12] blur-[120px]" />
        <div className="absolute bottom-[-120px] left-[32%] h-[360px] w-[360px] rounded-full bg-emerald-500/[0.09] blur-[115px]" />
      </div>

      {/* Modal de acceso en estilo Glassmorphism cristal oscuro */}
      <div className="admin-glass-card relative z-10 w-full max-w-md rounded-3xl p-7 sm:p-9">
        {/* Logo LABORO superior */}
        <div className="mb-7 flex flex-col items-center text-center">
          <img
            src="/icons/laboro-logo-white.png"
            alt="LABORO"
            draggable={false}
            className="pointer-events-none h-12 w-auto select-none object-contain sm:h-14"
          />
          <p className="mt-3 text-xs font-medium tracking-wide text-slate-400">
            Control de Presentismo Multi-Empresa
          </p>
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/15 px-3.5 py-3 text-xs font-medium text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
            >
              Correo electrónico
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@empresa.com"
                className="login-input w-full rounded-2xl border border-white/15 bg-slate-950/65 py-3 pl-10 pr-3.5 text-sm text-white placeholder-slate-500 outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
            >
              Contraseña
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="login-input w-full rounded-2xl border border-white/15 bg-slate-950/65 py-3 pl-10 pr-11 text-sm text-white placeholder-slate-500 outline-none transition focus:border-sky-400/70 focus:ring-2 focus:ring-sky-400/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                className="absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-xl text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="login-extruded-btn inline-flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-sm font-extrabold tracking-wide text-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              {submitting ? 'Ingresando...' : 'Iniciar sesión'}
            </button>
          </div>
        </form>

        <div className="mt-7 border-t border-white/10 pt-4 text-center text-[11px] text-slate-500">
          Zona horaria operativa: Tucumán (UTC-3) · Proveedor: {BACKEND_PROVIDER}
        </div>
      </div>
    </div>
  );
}
