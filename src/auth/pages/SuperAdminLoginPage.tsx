import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import Button from '../../shared/components/Button';
import { useAuth } from '../../context/AuthContext';
import { ROLES } from '../../domain/constants';
import {
  DevQuickCredentials,
  saveDevCredential,
} from '../components/DevQuickCredentials';

interface SuperAdminFormData {
  email: string;
  password: string;
}

function SuperAdminLoginPage() {
  const { user, loading, login, logout } = useAuth();
  const navigate = useNavigate();

  const [errorMessage, setErrorMessage] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<SuperAdminFormData>({
    defaultValues: { email: '', password: '' },
  });

  useEffect(() => {
    if (!loading && user?.role === ROLES.SUPERADMIN) {
      navigate('/super-admin', { replace: true });
    }
  }, [loading, user, navigate]);

  const onValid = async (formData: SuperAdminFormData) => {
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const profile = await login(formData.email.trim(), formData.password);

      if (profile.role !== ROLES.SUPERADMIN) {
        await logout();
        setErrorMessage('Acceso denegado: la cuenta no tiene rol SuperAdmin.');
        return;
      }

      if (import.meta.env.DEV) {
        saveDevCredential('superadmin', {
          label: 'Super Admin',
          email: formData.email.trim(),
          password: formData.password,
        });
      }

      navigate('/super-admin', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (
        msg.includes('auth/invalid-credential') ||
        msg.includes('auth/wrong-password') ||
        msg.includes('auth/user-not-found')
      ) {
        setErrorMessage('Credenciales inválidas.');
      } else {
        setErrorMessage(msg || 'No se pudo verificar el acceso.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-prussian px-4">
      <div className="w-full max-w-sm bg-prussian-light border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-white">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="leading-tight">
            <h1 className="text-base font-bold text-white tracking-wide">
              Acceso restringido
            </h1>
            <p className="text-xs text-slate-400">Consola interna SuperAdmin</p>
          </div>
        </div>

        <form onSubmit={handleSubmit(onValid)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="sa-email" className="text-xs text-slate-300">
              Correo
            </label>
            <input
              id="sa-email"
              type="email"
              autoComplete="username"
              className="w-full rounded-lg px-3.5 py-2.5 text-sm bg-prussian border border-white/15 text-white placeholder-slate-500 focus:outline-none focus:border-white/40"
              {...register('email', { required: 'Obligatorio' })}
            />
            {errors.email && (
              <p className="text-xs text-red-400">{errors.email.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="sa-password" className="text-xs text-slate-300">
              Contraseña
            </label>
            <div className="relative">
              <input
                id="sa-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className="w-full rounded-lg pl-3.5 pr-10 py-2.5 text-sm bg-prussian border border-white/15 text-white placeholder-slate-500 focus:outline-none focus:border-white/40"
                {...register('password', { required: 'Obligatorio' })}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-red-400">{errors.password.message}</p>
            )}
          </div>

          <Button
            type="submit"
            disabled={isSubmitting}
            className="w-full mt-1 bg-white text-prussian hover:bg-slate-200"
          >
            {isSubmitting ? 'Verificando...' : 'Entrar'}
          </Button>

          {errorMessage && (
            <p className="text-xs text-red-400 text-center">{errorMessage}</p>
          )}

          <DevQuickCredentials
            scope="superadmin"
            variant="dark"
            onSelect={(email, password) => {
              setValue('email', email, { shouldValidate: true });
              setValue('password', password, { shouldValidate: true });
            }}
          />
        </form>
      </div>
    </div>
  );
}

export default SuperAdminLoginPage;
