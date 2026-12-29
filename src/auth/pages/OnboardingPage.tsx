import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, Check, Eye, EyeOff } from 'lucide-react';
import { invitationRepo } from '../../services';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../shared/components/ToastProvider';
import type { Invitation } from '../../domain/models';
import { loadSuperAdminDefaults } from '../../utils/superAdminDefaults';

interface OnboardingFormData {
  businessName: string;
  adminName: string;
  email: string;
  password: string;
  confirmPassword: string;
  acceptTerms: boolean;
}

type ValidationStatus = 'loading' | 'valid' | 'invalid';

function OnboardingPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { refreshSession } = useAuth();
  const { showToast } = useToast();

  const [status, setStatus] = useState<ValidationStatus>('loading');
  const [invalidReason, setInvalidReason] = useState(
    'Este enlace ya fue utilizado, expiró o no existe. Pedile un nuevo enlace al administrador de plataforma.'
  );
  const [invite, setInvite] = useState<Invitation | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<OnboardingFormData>({
    defaultValues: {
      businessName: '',
      adminName: '',
      email: '',
      password: '',
      confirmPassword: '',
      acceptTerms: false,
    },
  });

  const passwordValue = watch('password');

  useEffect(() => {
    let isMounted = true;

    const validateToken = async () => {
      setStatus('loading');
      if (!token || token.trim().length < 20) {
        if (isMounted) setStatus('invalid');
        return;
      }

      try {
        const found = await invitationRepo.getByToken(token.trim());
        if (!isMounted) return;

        if (!found) {
          setInvalidReason(
            'El enlace de invitación no existe o fue eliminado.'
          );
          setStatus('invalid');
          return;
        }

        if (found.status !== 'pending') {
          setInvalidReason(
            found.status === 'used'
              ? 'Esta invitación ya fue utilizada para dar de alta una cuenta.'
              : 'Esta invitación fue revocada por el administrador.'
          );
          setStatus('invalid');
          return;
        }

        if (
          found.expiresAt &&
          new Date(found.expiresAt).getTime() < Date.now()
        ) {
          setInvalidReason(
            'Este enlace de invitación venció. Solicitá uno nuevo al administrador.'
          );
          setStatus('invalid');
          return;
        }

        setInvite(found);
        if (found.suggestedBusinessName) {
          setValue('businessName', found.suggestedBusinessName);
        }
        if (found.suggestedEmail) {
          setValue('email', found.suggestedEmail);
        }
        setStatus('valid');
      } catch {
        if (isMounted) setStatus('invalid');
      }
    };

    void validateToken();
    return () => {
      isMounted = false;
    };
  }, [token, setValue]);

  const getPasswordStrength = (pwd: string) => {
    if (!pwd) return null;
    if (pwd.length >= 8 && /[A-Z]/.test(pwd) && /\d/.test(pwd)) {
      return { label: 'Fuerte (8+ caracteres)', color: 'text-emerald-600' };
    }
    if (pwd.length >= 6) {
      return { label: 'Media', color: 'text-amber-600' };
    }
    return { label: 'Débil (mín. 8 caracteres)', color: 'text-red-500' };
  };

  const passwordStrength = getPasswordStrength(passwordValue);

  const onValid = async (formData: OnboardingFormData) => {
    if (!token || !invite) return;
    setSubmitError('');
    setIsSubmitting(true);

    try {
      await invitationRepo.completeOnboarding({
        token: invite.token,
        businessName: formData.businessName.trim(),
        adminName: formData.adminName.trim(),
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        defaults: loadSuperAdminDefaults(),
      });

      await refreshSession();
      showToast('¡Negocio creado! Bienvenido a LABORO.', 'success');
      navigate('/admin', { replace: true });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('auth/email-already-in-use')) {
        setSubmitError(
          'Ese correo electrónico ya se encuentra registrado. Usá otro correo o iniciá sesión.'
        );
      } else if (msg.includes('auth/weak-password')) {
        setSubmitError('La contraseña debe tener al menos 8 caracteres seguros.');
      } else {
        setSubmitError(
          msg || 'No se pudo completar el alta del negocio. Intentá nuevamente.'
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-canvas text-prussian p-6">
        <div className="w-8 h-8 rounded-full border-2 border-prussian/20 border-t-prussian animate-spin mb-3" />
        <p className="text-sm text-slate-600">Validando tu invitación...</p>
      </div>
    );
  }

  if (status === 'invalid' || !invite) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas p-6">
        <div className="w-full max-w-md bg-white border border-border rounded-2xl p-8 text-center shadow-sm">
          <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-prussian">
            Invitación inválida o expirada
          </h1>
          <p className="text-sm text-slate-500 mt-2">{invalidReason}</p>
          <Link
            to="/login"
            className="inline-flex items-center justify-center mt-6 px-5 py-2.5 rounded-lg bg-prussian hover:bg-prussian-light text-white text-sm font-medium transition"
          >
            Ir al inicio de sesión
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-canvas">
      <aside className="lg:col-span-5 bg-prussian text-white p-8 sm:p-12 flex flex-col justify-between gap-10">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 shrink-0 flex items-center justify-center font-black text-lg">
            L
          </div>
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-wide">LABORO</p>
            <p className="text-xs text-slate-400">Tu operación, bajo control</p>
          </div>
        </div>

        <div className="flex flex-col gap-6 max-w-md">
          <div>
            <span className="inline-block px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[10px] font-semibold tracking-wider uppercase text-slate-300 mb-4">
              Invitación exclusiva
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold leading-tight tracking-tight">
              ¡Hola! Estás a un paso de comenzar.
            </h1>
            <p className="text-sm text-slate-300 mt-3 leading-relaxed">
              Tu invitación para activar tu cuenta de negocio en el plan{' '}
              <span className="font-semibold text-white">{invite.planName}</span>{' '}
              (hasta {invite.plan.maxBranches}{' '}
              {invite.plan.maxBranches === 1 ? 'sucursal' : 'sucursales'} y{' '}
              {invite.plan.maxEmployees} operarios) ya está lista. Configurá tu
              espacio en menos de 2 minutos.
            </p>
          </div>

          <div className="bg-prussian-light border border-white/10 rounded-xl p-5">
            <p className="text-sm font-semibold text-white mb-3">
              Plan {invite.planName} asignado
            </p>
            <ul className="flex flex-col gap-2 text-xs text-slate-300">
              {invite.trialDays > 0 && (
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  {invite.trialDays} días de Prueba Gratis
                  {invite.monthlyPriceLabel
                    ? ` (luego ${invite.monthlyPriceLabel})`
                    : ''}
                </li>
              )}
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Hasta {invite.plan.maxBranches}{' '}
                {invite.plan.maxBranches === 1 ? 'sucursal' : 'sucursales'} con
                terminal Kiosco
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Hasta {invite.plan.maxEmployees} operarios registrados
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Reconocimiento facial local, modo offline y liquidación Excel
              </li>
              <li className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                Panel de administración, alertas y auditoría de fichajes
              </li>
            </ul>
          </div>
        </div>

        <p className="text-xs text-slate-400 max-w-md">
          Zona horaria operativa: América/Argentina/Tucumán (UTC-3).
        </p>
      </aside>

      <main className="lg:col-span-7 flex flex-col items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md bg-white border border-border rounded-2xl shadow-sm p-6 sm:p-8">
          <div className="text-center mb-6">
            <h2 className="text-xl font-bold text-prussian">
              Completá el alta de tu negocio
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Creá tu cuenta de administrador para comenzar a operar.
            </p>
            <span className="inline-flex items-center gap-1.5 mt-3 px-3 py-1 rounded-full bg-accent-soft border border-border text-xs font-medium text-prussian">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Invitación válida · Plan {invite.planName}
            </span>
          </div>

          <form
            onSubmit={handleSubmit(onValid)}
            className="flex flex-col gap-4"
          >
            <div className="flex flex-col gap-1">
              <label
                htmlFor="businessName"
                className="text-xs font-semibold text-prussian"
              >
                Nombre del Negocio
              </label>
              <input
                id="businessName"
                type="text"
                placeholder="Distribuidora Norte"
                className={`w-full border rounded-lg px-3.5 py-2.5 text-sm bg-white text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent ${
                  errors.businessName ? 'border-red-400' : 'border-border'
                }`}
                {...register('businessName', {
                  required: 'El nombre del negocio es obligatorio',
                  minLength: {
                    value: 2,
                    message: 'Ingresá al menos 2 caracteres',
                  },
                })}
              />
              {errors.businessName ? (
                <p className="text-xs text-red-500">
                  {errors.businessName.message}
                </p>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Ej: Distribuidora Norte SRL
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="adminName"
                className="text-xs font-semibold text-prussian"
              >
                Tu Nombre Completo (Admin)
              </label>
              <input
                id="adminName"
                type="text"
                placeholder="Juan Pérez"
                className={`w-full border rounded-lg px-3.5 py-2.5 text-sm bg-white text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent ${
                  errors.adminName ? 'border-red-400' : 'border-border'
                }`}
                {...register('adminName', {
                  required: 'Tu nombre es obligatorio',
                })}
              />
              {errors.adminName && (
                <p className="text-xs text-red-500">
                  {errors.adminName.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="email"
                className="text-xs font-semibold text-prussian"
              >
                Correo Electrónico
              </label>
              <input
                id="email"
                type="email"
                placeholder="juan@norte.com"
                autoComplete="email"
                className={`w-full border rounded-lg px-3.5 py-2.5 text-sm bg-white text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent ${
                  errors.email ? 'border-red-400' : 'border-border'
                }`}
                {...register('email', {
                  required: 'El correo electrónico es obligatorio',
                  pattern: {
                    value: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                    message: 'Ingresá un correo válido',
                  },
                })}
              />
              {errors.email && (
                <p className="text-xs text-red-500">{errors.email.message}</p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="password"
                  className="text-xs font-semibold text-prussian"
                >
                  Contraseña
                </label>
                {passwordStrength && (
                  <span
                    className={`text-[11px] font-medium ${passwordStrength.color}`}
                  >
                    {passwordStrength.label}
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  autoComplete="new-password"
                  className={`w-full border rounded-lg pl-3.5 pr-10 py-2.5 text-sm bg-white text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent ${
                    errors.password ? 'border-red-400' : 'border-border'
                  }`}
                  {...register('password', {
                    required: 'La contraseña es obligatoria',
                    minLength: {
                      value: 8,
                      message: 'Debe tener al menos 8 caracteres',
                    },
                  })}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'
                  }
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-prussian cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-red-500">
                  {errors.password.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="confirmPassword"
                className="text-xs font-semibold text-prussian"
              >
                Confirmar Contraseña
              </label>
              <input
                id="confirmPassword"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                autoComplete="new-password"
                className={`w-full border rounded-lg px-3.5 py-2.5 text-sm bg-white text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/20 focus:border-accent ${
                  errors.confirmPassword ? 'border-red-400' : 'border-border'
                }`}
                {...register('confirmPassword', {
                  required: 'Confirmá tu contraseña',
                  validate: (value) =>
                    value === passwordValue || 'Las contraseñas no coinciden',
                })}
              />
              {errors.confirmPassword && (
                <p className="text-xs text-red-500">
                  {errors.confirmPassword.message}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="flex items-start gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5 rounded border-border accent-prussian"
                  {...register('acceptTerms', {
                    required: 'Debés aceptar los términos para continuar',
                  })}
                />
                <span>
                  Acepto los Términos de Servicio y la Política de Privacidad de
                  LABORO.
                </span>
              </label>
              {errors.acceptTerms && (
                <p className="text-xs text-red-500">
                  {errors.acceptTerms.message}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full mt-1 py-2.5 px-4 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-medium shadow-sm transition cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                'Creando cuenta...'
              ) : (
                <>
                  <span>Crear cuenta y comenzar</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {submitError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-600 text-center">
                {submitError}
              </div>
            )}
          </form>

          <div className="mt-5 text-center flex flex-col gap-1">
            <p className="text-xs text-slate-500">
              ¿Ya tenés una cuenta?{' '}
              <Link
                to="/login"
                className="font-semibold text-prussian hover:underline"
              >
                Iniciá sesión
              </Link>
            </p>
            <p className="text-[11px] text-slate-400">
              No se requiere tarjeta de crédito para iniciar.
            </p>
          </div>
        </div>

        <p className="text-[11px] text-slate-400 text-center mt-4 max-w-sm">
          Se creará tu espacio de trabajo único de forma inmediata. Podrás crear
          sucursales, cuentas Kiosco y cargar operarios al instante.
        </p>
      </main>
    </div>
  );
}

export default OnboardingPage;
