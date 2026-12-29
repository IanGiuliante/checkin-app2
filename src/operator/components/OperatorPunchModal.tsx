import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Delete,
  LogIn,
  LogOut,
  User,
  X,
} from 'lucide-react';
import {
  FACE_MATCH_STATUS,
  KIOSK_MODAL_TIMEOUT_SECONDS,
  PUNCH_FLAGS,
  PUNCH_TYPES,
} from '../../domain/constants';
import {
  createPunchDTO,
  generateId,
  type Branch,
  type CachedEmployee,
  type Company,
  type Punch,
  type PunchFlag,
  type PunchType,
} from '../../domain/models';
import {
  evaluateScheduleFlags,
  getPunchTimestamp,
  type OpenShiftDetectionResult,
} from '../../domain/shiftDetector';
import { verifyEmployeePin } from '../../utils/cryptoUtils';
import { captureVideoFrameBlob } from '../../utils/imageUtils';
import {
  formatTucumanDate,
  formatTucumanTime,
  nowTucumanISO,
} from '../../utils/timezone';
import { applyPunchPatch, enqueuePunch } from '../../services/offline/syncWorker';
import { verifyFace1to1 } from '../../services/face/faceService';

interface OperatorPunchModalProps {
  employee: CachedEmployee;
  homeBranchName: string;
  branch: Branch;
  company: Company;
  shiftInfo: OpenShiftDetectionResult;
  onClose: () => void;
  onPunchRegistered?: (punch: Punch) => void;
}

export function OperatorPunchModal({
  employee,
  homeBranchName,
  branch,
  company,
  shiftInfo,
  onClose,
  onPunchRegistered,
}: OperatorPunchModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [forceNewIn, setForceNewIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(KIOSK_MODAL_TIMEOUT_SECONDS);
  const [feedback, setFeedback] = useState<{
    type: PunchType;
    fullName: string;
    dateStr: string;
    timeStr: string;
  } | null>(null);

  const effectiveType: PunchType =
    shiftInfo.hasOpenShift && !forceNewIn ? PUNCH_TYPES.OUT : PUNCH_TYPES.IN;

  // Timeout automático de 45s para no dejar el modal colgado
  useEffect(() => {
    if (feedback) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onClose();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [onClose, feedback]);

  // Cierre automático del comprobante de éxito tras 1.8s
  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => onClose(), 1800);
    return () => clearTimeout(t);
  }, [feedback, onClose]);

  // Pre-encendido INMEDIATO de cámara frontal al abrir el modal
  useEffect(() => {
    let cancelled = false;
    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError('Cámara no disponible en este navegador.');
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setCameraReady(true);
        }
      } catch {
        if (!cancelled) {
          setCameraError('No se pudo acceder a la cámara frontal.');
        }
      }
    }
    void startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const submitPin = async (enteredPin: string) => {
    if (submitting || enteredPin.length !== 4) return;
    setSubmitting(true);
    setPinError('');

    try {
      const validPin = await verifyEmployeePin(
        enteredPin,
        employee.id,
        employee.pinHash
      );
      if (!validPin) {
        setPinError('PIN incorrecto. Intentá nuevamente.');
        setPin('');
        setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
        setSubmitting(false);
        pinInputRef.current?.focus();
        return;
      }

      const nowISO = nowTucumanISO();

      // Si el usuario tecleó muy rápido mientras la cámara aún encendía, esperar hasta 1.2s por el primer frame real
      if (!cameraError && videoRef.current && videoRef.current.readyState < 2) {
        const deadline = Date.now() + 1200;
        while (
          videoRef.current &&
          videoRef.current.readyState < 2 &&
          Date.now() < deadline
        ) {
          await new Promise((resolve) => window.setTimeout(resolve, 80));
        }
      }

      // 1. Capturar frame nítido 480x360 para reconocimiento facial preciso
      const photoBlob = await captureVideoFrameBlob(videoRef.current, {
        width: 480,
        height: 360,
        quality: 0.8,
      });

      // 2. Determinar shiftId y marcar turnos huérfanos/vencidos como INCOMPLETE_SHIFT
      let shiftId = generateId();
      let openInISO: string | null = null;

      if (effectiveType === PUNCH_TYPES.OUT && shiftInfo.openInPunch) {
        shiftId = shiftInfo.openInPunch.shiftId;
        openInISO = getPunchTimestamp(shiftInfo.openInPunch);
      } else if (forceNewIn && shiftInfo.openInPunch) {
        const prevFlags = Array.from(
          new Set<PunchFlag>([
            ...(shiftInfo.openInPunch.flags || []),
            PUNCH_FLAGS.INCOMPLETE_SHIFT,
          ])
        );
        void applyPunchPatch(company.id, shiftInfo.openInPunch.id, {
          flags: prevFlags,
          alertResolved: false,
        });
      }

      for (const expired of shiftInfo.expiredOrphanInPunches) {
        if (!(expired.flags || []).includes(PUNCH_FLAGS.INCOMPLETE_SHIFT)) {
          const nextFlags = Array.from(
            new Set<PunchFlag>([
              ...(expired.flags || []),
              PUNCH_FLAGS.INCOMPLETE_SHIFT,
            ])
          );
          void applyPunchPatch(company.id, expired.id, {
            flags: nextFlags,
            alertResolved: false,
          });
        }
      }

      // 3. Evaluar grilla horaria semanal del empleado (hereda Branch.scheduleRef si null)
      const scheduleFlags = evaluateScheduleFlags({
        type: effectiveType,
        punchISO: nowISO,
        openInISO,
        weeklySchedule: employee.weeklySchedule,
        scheduleRef: branch.scheduleRef,
      });

      const hasRefDescriptor =
        Array.isArray(employee.faceDescriptor) &&
        employee.faceDescriptor.length === 128;

      const initialFlags = new Set<PunchFlag>(scheduleFlags);
      if (!hasRefDescriptor) {
        initialFlags.add(PUNCH_FLAGS.NO_REFERENCE);
      }

      const punchDTO = createPunchDTO({
        companyId: company.id,
        branchId: branch.id,
        branchName: branch.name,
        employeeId: employee.id,
        employeeName: employee.fullName,
        shiftId,
        type: effectiveType,
        deviceTimestamp: nowISO,
        effectiveTimestamp: nowISO,
        offlineSync: !navigator.onLine,
        photoPending: Boolean(photoBlob),
        faceMatchStatus: hasRefDescriptor
          ? FACE_MATCH_STATUS.PENDING
          : FACE_MATCH_STATUS.NO_REFERENCE,
        flags: Array.from(initialFlags),
        alertResolved: false,
        payrollSnapshot: employee.payrollRules,
      });

      // 4. Guardar inmediatamente en Dexie + disparar syncWorker (cero fricción)
      const savedLocal = await enqueuePunch({
        companyId: company.id,
        punch: punchDTO,
        photoBlob,
      });

      onPunchRegistered?.(savedLocal);

      // 5. Verificación facial 1:1 en segundo plano (NUNCA bloquea al empleado)
      if (hasRefDescriptor) {
        const threshold = company.faceMatchThreshold ?? 0.55;
        void verifyFace1to1({
          capturedBlob: photoBlob,
          referenceDescriptor: employee.faceDescriptor,
          threshold,
        })
          .then(async (res) => {
            const nextFlags = new Set<PunchFlag>(savedLocal.flags || []);
            let alertResolved = savedLocal.alertResolved;

            if (res.status === FACE_MATCH_STATUS.NO_FACE) {
              nextFlags.add(PUNCH_FLAGS.NO_FACE);
              alertResolved = false;
            } else if (res.status === FACE_MATCH_STATUS.MISMATCH) {
              nextFlags.add(PUNCH_FLAGS.FACE_MISMATCH);
              alertResolved = false;
            }

            await applyPunchPatch(company.id, savedLocal.clientPunchId, {
              faceMatchStatus: res.status,
              faceMatchDistance: res.distance,
              flags: Array.from(nextFlags),
              alertResolved,
            });
          })
          .catch(async (faceErr) => {
            console.warn(
              'Error en verificación facial en segundo plano:',
              faceErr
            );
            const nextFlags = new Set<PunchFlag>(savedLocal.flags || []);
            nextFlags.add(PUNCH_FLAGS.NO_FACE);
            await applyPunchPatch(company.id, savedLocal.clientPunchId, {
              faceMatchStatus: FACE_MATCH_STATUS.NO_FACE,
              faceMatchDistance: null,
              flags: Array.from(nextFlags),
              alertResolved: false,
            });
          });
      }

      // 6. Mostrar comprobante "Registrado"
      setFeedback({
        type: effectiveType,
        fullName: employee.fullName,
        dateStr: formatTucumanDate(nowISO),
        timeStr: formatTucumanTime(nowISO),
      });
    } catch (err) {
      setPinError(
        err instanceof Error ? err.message : 'Error al registrar el fichaje.'
      );
      setPin('');
      setSubmitting(false);
    }
  };

  const handlePinValueChange = (raw: string) => {
    if (submitting) return;
    const numeric = raw.replace(/\D/g, '').slice(0, 4);
    // Defensa extra contra gestores de contraseñas / autofill que inyectan 4 dígitos de golpe sin interacción del operario
    if (pin.length === 0 && numeric.length > 1) {
      return;
    }
    setPinError('');
    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
    setPin(numeric);
    if (numeric.length === 4) {
      void submitPin(numeric);
    }
  };

  const handleDigitTap = (digit: string) => {
    if (submitting || pin.length >= 4) return;
    const next = (pin + digit).slice(0, 4);
    setPinError('');
    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
    setPin(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (submitting) return;
    setPinError('');
    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (submitting) return;
    setPinError('');
    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
    setPin('');
  };

  const photoSrc = employee.cachedPhotoDataUrl || employee.photoUrl;
  const openInOtherBranch =
    shiftInfo.hasOpenShift &&
    shiftInfo.openInPunch &&
    shiftInfo.openInPunch.branchId !== branch.id;

  return (
    /* CRÍTICO: NO cerrar al tocar fuera del cuadro (solo botón Cancelar o timeout 45s) */
    <div className="kiosk-touch fixed inset-0 z-50 flex items-center justify-center bg-prussian/75 backdrop-blur-[2px] p-3 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-2xl bg-white border border-border rounded-3xl shadow-2xl overflow-hidden text-prussian"
      >
        {feedback ? (
          <div className="p-8 sm:p-12 flex flex-col items-center text-center gap-4">
            <p className="text-2xl font-bold text-prussian">
              {feedback.fullName}
            </p>

            <div
              className={`w-20 h-20 rounded-full border flex items-center justify-center my-2 ${
                feedback.type === PUNCH_TYPES.IN
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                  : 'bg-rose-50 border-rose-200 text-rose-600'
              }`}
            >
              <CheckCircle2 className="w-12 h-12" />
            </div>

            <h3 className="text-3xl font-bold text-prussian tracking-tight">
              {feedback.type === PUNCH_TYPES.IN
                ? 'Entrada registrada'
                : 'Salida registrada'}
            </h3>

            <div className="mt-1 text-slate-600 flex flex-col gap-0.5">
              <span className="text-base font-medium capitalize">
                {feedback.dateStr}
              </span>
              <span className="text-3xl font-bold text-prussian tabular-nums">
                {feedback.timeStr}
              </span>
            </div>

            <div className="mt-1 px-3.5 py-2 rounded-xl bg-accent-soft border border-border text-xs text-prussian">
              Registrado en <span className="font-semibold">{branch.name}</span>
              {homeBranchName && homeBranchName !== branch.name && (
                <span className="text-slate-500">
                  {' '}
                  · (origen: {homeBranchName})
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="mt-3 px-6 py-2.5 rounded-xl bg-prussian hover:bg-prussian-light text-white text-sm font-medium transition cursor-pointer"
            >
              Listo
            </button>
          </div>
        ) : (
          <div className="p-5 sm:p-6 flex flex-col gap-4">
            {/* Header del modal */}
            <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-border bg-accent-soft flex items-center justify-center">
                  {photoSrc ? (
                    <img
                      src={photoSrc}
                      alt={employee.fullName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <User className="h-6 w-6 text-slate-400" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg sm:text-xl font-bold text-prussian uppercase tracking-wide truncate">
                    {employee.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    DNI {employee.dni}
                    {homeBranchName && homeBranchName !== branch.name
                      ? ` · Origen: ${homeBranchName}`
                      : ''}
                    {shiftInfo.hasOpenShift && shiftInfo.openInPunch
                      ? ` · Entrada ${formatTucumanTime(
                          getPunchTimestamp(shiftInfo.openInPunch)
                        )}${
                          openInOtherBranch
                            ? ` (${shiftInfo.openInPunch.branchName})`
                            : ''
                        }`
                      : ' · Sin turno abierto'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft border border-border px-2.5 py-1 text-xs font-semibold text-prussian tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  {secondsLeft}s
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 rounded-xl border border-border bg-white px-3 py-2 text-xs font-semibold text-prussian hover:bg-slate-50 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  Cancelar
                </button>
              </div>
            </div>

            {/* Banner claro de acción: ENTRADA vs SALIDA + enlace turno olvidado */}
            <div
              className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
                effectiveType === PUNCH_TYPES.IN
                  ? forceNewIn
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {effectiveType === PUNCH_TYPES.IN ? (
                  <LogIn className="w-4 h-4 shrink-0" />
                ) : (
                  <LogOut className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {effectiveType === PUNCH_TYPES.IN
                    ? forceNewIn
                      ? 'Registrando NUEVA ENTRADA (turno anterior quedará incompleto)'
                      : 'Registrando ENTRADA'
                    : 'Registrando SALIDA'}
                </span>
              </div>

              {shiftInfo.hasOpenShift && !forceNewIn && (
                <button
                  type="button"
                  onClick={() => {
                    setForceNewIn(true);
                    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
                  }}
                  className="text-xs font-semibold underline underline-offset-2 text-rose-800 hover:text-rose-950 cursor-pointer"
                >
                  ¿Olvidaste fichar la salida anterior? Marcar nueva Entrada
                </button>
              )}

              {forceNewIn && (
                <button
                  type="button"
                  onClick={() => {
                    setForceNewIn(false);
                    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
                  }}
                  className="text-xs font-semibold underline underline-offset-2 text-amber-900 hover:text-prussian cursor-pointer"
                >
                  Volver a marcar Salida
                </button>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2 items-start">
              {/* Visor real de cámara con óvalo guía */}
              <div className="flex flex-col gap-3">
                <div className="relative aspect-[4/3] w-full rounded-2xl bg-prussian border border-prussian-light flex items-center justify-center overflow-hidden">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="h-full w-full scale-x-[-1] object-cover"
                  />

                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-36 h-44 rounded-[50%] border-2 border-dashed border-white/60 shadow-[0_0_0_9999px_rgba(32,44,57,0.28)]" />
                  </div>

                  {!cameraReady && !cameraError && (
                    <div className="absolute inset-0 bg-prussian/85 flex items-center justify-center gap-2 text-xs text-white/90">
                      <Camera className="w-4 h-4 animate-pulse" />
                      Iniciando cámara...
                    </div>
                  )}

                  {cameraError && (
                    <div className="absolute inset-0 bg-prussian/90 flex flex-col items-center justify-center p-4 text-center text-xs text-amber-300">
                      <AlertTriangle className="w-5 h-5 mb-1" />
                      {cameraError}
                    </div>
                  )}

                  {cameraReady && !cameraError && (
                    <p className="absolute bottom-2.5 text-[11px] font-medium text-white/90 bg-prussian/70 px-3 py-1 rounded-full">
                      {submitting
                        ? 'Registrando fichaje...'
                        : 'Cámara lista · Mirá al frente'}
                    </p>
                  )}

                  {submitting && (
                    <div className="absolute inset-0 bg-prussian/60 flex items-center justify-center">
                      <div className="w-10 h-10 rounded-full border-3 border-white/25 border-t-white animate-spin" />
                    </div>
                  )}
                </div>

                {/* Input directo de PIN de 4 dígitos (auto-ficha al 4.º dígito) */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`operator-pin-${employee.id}`}
                    className="text-xs font-semibold text-slate-600 text-center uppercase tracking-wider"
                  >
                    Ingresá tu PIN de 4 dígitos
                  </label>
                  <div className="relative">
                    <input
                      ref={pinInputRef}
                      id={`operator-pin-${employee.id}`}
                      name={`kiosk_pin_${employee.id}`}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      maxLength={4}
                      autoFocus
                      disabled={submitting}
                      value={pin}
                      onChange={(e) => handlePinValueChange(e.target.value)}
                      aria-label="PIN de 4 dígitos"
                      className="w-full h-14 rounded-xl bg-canvas border-2 border-border text-transparent caret-transparent selection:bg-transparent focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-3">
                      {[0, 1, 2, 3].map((idx) => (
                        <span
                          key={idx}
                          className={`flex h-9 w-9 items-center justify-center rounded-lg border text-xl font-bold transition ${
                            pin.length > idx
                              ? 'border-prussian bg-prussian text-white'
                              : 'border-border bg-white text-slate-300'
                          }`}
                        >
                          {pin.length > idx ? '●' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                  {pinError && (
                    <p className="text-xs font-semibold text-rose-600 text-center">
                      {pinError}
                    </p>
                  )}
                </div>
              </div>

              {/* Teclado táctil grande para tablets (también auto-ficha al 4.º dígito) */}
              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <button
                    key={d}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDigitTap(d)}
                    className="flex h-14 sm:h-16 items-center justify-center rounded-2xl bg-canvas border border-border text-2xl font-bold text-prussian shadow-xs hover:bg-accent-soft active:scale-95 transition disabled:opacity-50 cursor-pointer"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleClear}
                  className="flex h-14 sm:h-16 items-center justify-center rounded-2xl bg-slate-100 border border-border text-xs font-bold text-slate-600 hover:bg-slate-200 active:scale-95 transition disabled:opacity-50 cursor-pointer"
                >
                  Borrar
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDigitTap('0')}
                  className="flex h-14 sm:h-16 items-center justify-center rounded-2xl bg-canvas border border-border text-2xl font-bold text-prussian shadow-xs hover:bg-accent-soft active:scale-95 transition disabled:opacity-50 cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleBackspace}
                  aria-label="Retroceder"
                  className="flex h-14 sm:h-16 items-center justify-center rounded-2xl bg-slate-100 border border-border text-prussian hover:bg-slate-200 active:scale-95 transition disabled:opacity-50 cursor-pointer"
                >
                  <Delete className="h-6 w-6" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
