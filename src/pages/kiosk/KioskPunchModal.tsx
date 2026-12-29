import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Delete,
  AlertTriangle,
  User,
  X,
  Clock,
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
import { formatTucumanTime, nowTucumanISO } from '../../utils/timezone';
import { applyPunchPatch, enqueuePunch } from '../../services/offline/syncWorker';
import { verifyFace1to1 } from '../../services/face/faceService';

interface KioskPunchModalProps {
  employee: CachedEmployee;
  branch: Branch;
  company: Company;
  shiftInfo: OpenShiftDetectionResult;
  onClose: () => void;
  onPunchRegistered?: (punch: Punch) => void;
}

export function KioskPunchModal({
  employee,
  branch,
  company,
  shiftInfo,
  onClose,
  onPunchRegistered,
}: KioskPunchModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [forceNewIn, setForceNewIn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(KIOSK_MODAL_TIMEOUT_SECONDS);
  const [feedback, setFeedback] = useState<{
    type: PunchType;
    firstName: string;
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

  const handleDigit = (digit: string) => {
    setPinError('');
    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
    if (pin.length < 4) {
      setPin((prev) => prev + digit);
    }
  };

  const handleBackspace = () => {
    setPinError('');
    setSecondsLeft(KIOSK_MODAL_TIMEOUT_SECONDS);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setPinError('');
    setPin('');
  };

  const handleConfirm = async () => {
    if (submitting) return;
    if (pin.length !== 4) {
      setPinError('Ingresá tu PIN de 4 dígitos.');
      return;
    }

    setSubmitting(true);
    setPinError('');

    try {
      const validPin = await verifyEmployeePin(pin, employee.id, employee.pinHash);
      if (!validPin) {
        setPinError('PIN incorrecto. Intentá nuevamente.');
        setPin('');
        setSubmitting(false);
        return;
      }

      const nowISO = nowTucumanISO();

      // 1. Capturar frame nítido 480x360 para reconocimiento facial preciso
      // (`storageRepo.uploadPunchPhoto` luego lo comprime a 320x240 calidad 0.55 ~15-20 KB para Firestore)
      const photoBlob = await captureVideoFrameBlob(videoRef.current, {
        width: 480,
        height: 360,
        quality: 0.8,
      });

      // 2. Determinar shiftId y marcar turnos huérfanos/vencidos como INCOMPLETE_SHIFT
      let shiftId = generateId();
      let openInISO: string | null = null;

      if (effectiveType === PUNCH_TYPES.OUT && shiftInfo.openInPunch) {
        // Permite cerrar salida en sucursal distinta dentro del mismo día operativo y <= 16 hs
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

      // Marcar automáticamente cualquier entrada vencida (cruce 03:00 AM o > 16h)
      for (const expired of shiftInfo.expiredOrphanInPunches) {
        if (!(expired.flags || []).includes(PUNCH_FLAGS.INCOMPLETE_SHIFT)) {
          const nextFlags = Array.from(
            new Set<PunchFlag>([...(expired.flags || []), PUNCH_FLAGS.INCOMPLETE_SHIFT])
          );
          void applyPunchPatch(company.id, expired.id, {
            flags: nextFlags,
            alertResolved: false,
          });
        }
      }

      // 3. Evaluar grilla horaria semanal del empleado (hereda Branch.scheduleRef si es null)
      const scheduleFlags = evaluateScheduleFlags({
        type: effectiveType,
        punchISO: nowISO,
        openInISO,
        weeklySchedule: employee.weeklySchedule,
        scheduleRef: branch.scheduleRef,
      });

      const hasRefDescriptor =
        Array.isArray(employee.faceDescriptor) && employee.faceDescriptor.length === 128;

      const initialFlags = new Set<PunchFlag>(scheduleFlags);
      // Regla cerrada: si el empleado no tiene foto/legajo facial, SÍ genera alerta pendiente (NO_REFERENCE)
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
            console.warn('Error en verificación facial en segundo plano:', faceErr);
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

      // 6. Feedback grande 1.5s y retorno a la grilla
      const firstName = employee.fullName.split(' ')[0];
      setFeedback({
        type: effectiveType,
        firstName,
        timeStr: formatTucumanTime(nowISO),
      });

      window.setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err) {
      setPinError(
        err instanceof Error ? err.message : 'Error al registrar el fichaje.'
      );
      setSubmitting(false);
    }
  };

  const photoSrc = employee.cachedPhotoDataUrl || employee.photoUrl;
  const openInOtherBranch =
    shiftInfo.hasOpenShift &&
    shiftInfo.openInPunch &&
    shiftInfo.openInPunch.branchId !== branch.id;

  return (
    /* Stage the Focus: fondo desenfocado detrás + spotlight nítido solo sobre la vista de cámara y teclado (NO cierra al tocar fuera) */
    <div className="kiosk-touch kiosk-stage-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-md">
      <div className="kiosk-stage-spotlight relative w-full max-w-2xl overflow-hidden rounded-3xl bg-slate-900/95 text-white shadow-[0_32px_90px_rgba(0,0,0,0.8)] ring-1 ring-white/15">
        {feedback ? (
          <div
            className={`flex min-h-[420px] flex-col items-center justify-center p-8 text-center ${
              feedback.type === PUNCH_TYPES.IN ? 'bg-emerald-600' : 'bg-rose-600'
            }`}
          >
            <CheckCircle2 className="h-24 w-24 text-white drop-shadow" />
            <h2 className="mt-5 text-3xl font-extrabold sm:text-4xl">
              ¡{feedback.type === PUNCH_TYPES.IN ? 'Entrada' : 'Salida'} registrada,{' '}
              {feedback.firstName}!
            </h2>
            <p className="mt-3 text-5xl font-black tracking-wider">{feedback.timeStr}</p>
          </div>
        ) : (
          <div className="p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-3">
                {photoSrc ? (
                  <img
                    src={photoSrc}
                    alt={employee.fullName}
                    className="h-14 w-14 rounded-2xl border-2 border-slate-600 object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800 text-slate-400">
                    <User className="h-7 w-7" />
                  </div>
                )}
                <div>
                  <h2 className="text-xl font-bold leading-tight">{employee.fullName}</h2>
                  <p className="text-xs text-slate-400">
                    DNI {employee.dni} ·{' '}
                    {shiftInfo.hasOpenShift && shiftInfo.openInPunch
                      ? `Entrada abierta desde ${formatTucumanTime(
                          getPunchTimestamp(shiftInfo.openInPunch)
                        )}${
                          openInOtherBranch
                            ? ` (${shiftInfo.openInPunch.branchName})`
                            : ''
                        }`
                      : 'Sin turno abierto'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-300">
                  <Clock className="h-3.5 w-3.5" />
                  {secondsLeft}s
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-slate-700"
                >
                  <X className="h-4 w-4" />
                  Cancelar
                </button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col items-center justify-between gap-3">
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black ring-2 ring-slate-700">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="h-full w-full scale-x-[-1] object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-40 w-32 rounded-full border-2 border-dashed border-sky-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
                  </div>
                  {!cameraReady && !cameraError && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 text-xs text-slate-300">
                      <Camera className="mr-2 h-4 w-4 animate-pulse" />
                      Iniciando cámara...
                    </div>
                  )}
                  {cameraError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 p-4 text-center text-xs text-amber-300">
                      <AlertTriangle className="mb-1 h-5 w-5" />
                      {cameraError}
                    </div>
                  )}
                </div>

                <div className="w-full rounded-2xl bg-slate-800/80 p-3 text-center">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Ingresá tu PIN de 4 dígitos
                  </p>
                  <div className="mt-2 flex justify-center gap-3">
                    {[0, 1, 2, 3].map((idx) => (
                      <div
                        key={idx}
                        className={`flex h-12 w-12 items-center justify-center rounded-xl border-2 text-2xl font-bold ${
                          pin.length > idx
                            ? 'border-sky-400 bg-sky-500/20 text-white'
                            : 'border-slate-600 bg-slate-900 text-slate-600'
                        }`}
                      >
                        {pin.length > idx ? '●' : ''}
                      </div>
                    ))}
                  </div>
                  {pinError && (
                    <p className="mt-2 text-xs font-semibold text-rose-400">{pinError}</p>
                  )}
                </div>
              </div>

              <div className="flex flex-col justify-between gap-3">
                <div className="grid grid-cols-3 gap-2.5">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleDigit(d)}
                      className="flex h-16 items-center justify-center rounded-2xl bg-slate-800 text-2xl font-bold text-white shadow active:scale-95 active:bg-slate-700"
                    >
                      {d}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleClear}
                    className="flex h-16 items-center justify-center rounded-2xl bg-slate-800/70 text-sm font-bold text-slate-300 active:scale-95 active:bg-slate-700"
                  >
                    Borrar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDigit('0')}
                    className="flex h-16 items-center justify-center rounded-2xl bg-slate-800 text-2xl font-bold text-white shadow active:scale-95 active:bg-slate-700"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={handleBackspace}
                    aria-label="Retroceder"
                    className="flex h-16 items-center justify-center rounded-2xl bg-slate-800/70 text-slate-200 active:scale-95 active:bg-slate-700"
                  >
                    <Delete className="h-6 w-6" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={submitting || pin.length !== 4}
                  onClick={() => void handleConfirm()}
                  className={`mt-1 w-full rounded-2xl py-4 text-lg font-extrabold tracking-wide text-white shadow-lg transition active:scale-[0.99] disabled:opacity-45 ${
                    effectiveType === PUNCH_TYPES.IN
                      ? 'bg-emerald-500 hover:bg-emerald-400'
                      : 'bg-rose-600 hover:bg-rose-500'
                  }`}
                >
                  {submitting
                    ? 'REGISTRANDO...'
                    : effectiveType === PUNCH_TYPES.IN
                    ? 'CONFIRMAR ENTRADA'
                    : 'CONFIRMAR SALIDA'}
                </button>

                {shiftInfo.hasOpenShift && !forceNewIn && (
                  <button
                    type="button"
                    onClick={() => setForceNewIn(true)}
                    className="text-center text-xs font-medium text-amber-300 underline underline-offset-2 hover:text-amber-200"
                  >
                    ¿Olvidaste fichar la salida anterior? Marcar nueva Entrada
                  </button>
                )}

                {forceNewIn && (
                  <button
                    type="button"
                    onClick={() => setForceNewIn(false)}
                    className="text-center text-xs font-medium text-slate-400 underline"
                  >
                    Volver a marcar Salida del turno anterior
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
