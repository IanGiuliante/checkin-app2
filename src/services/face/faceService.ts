import * as faceapi from '@vladmandic/face-api';
import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  FACE_MATCH_STATUS,
} from '../../domain/constants';
import type { FaceMatchStatus } from '../../domain/models';
import { blobToImage } from '../../utils/imageUtils';

export interface ExtractFaceDescriptorResult {
  status: 'OK' | 'NO_FACE' | 'MULTIPLE_FACES';
  faceCount: number;
  descriptor: number[] | null;
}

export interface FaceVerificationResult {
  status: FaceMatchStatus;
  distance: number | null;
}

const MODEL_URI = '/models';
let loadPromise: Promise<boolean> | null = null;
let workerInstance: Worker | null = null;
let workerDisabled = false;
let workerReqId = 0;

// Cola FIFO estricta + contador de verificaciones activas
let verificationQueue: Promise<unknown> = Promise.resolve();
let activeVerifications = 0;
const verificationCountListeners = new Set<(count: number) => void>();

function notifyVerificationCount(): void {
  for (const cb of verificationCountListeners) {
    try {
      cb(activeVerifications);
    } catch {
      // Ignorar errores de suscriptores
    }
  }
}

export function getPendingFaceChecksCount(): number {
  return activeVerifications;
}

export function subscribePendingFaceChecks(
  callback: (count: number) => void
): () => void {
  verificationCountListeners.add(callback);
  callback(activeVerifications);
  return () => {
    verificationCountListeners.delete(callback);
  };
}

export async function waitForPendingFaceChecks(timeoutMs = 8000): Promise<void> {
  if (activeVerifications === 0) return;
  await Promise.race([
    verificationQueue.then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}

function enqueueVerification<T>(task: () => Promise<T>): Promise<T> {
  activeVerifications += 1;
  notifyVerificationCount();

  const run = async () => {
    try {
      return await task();
    } finally {
      activeVerifications = Math.max(0, activeVerifications - 1);
      notifyVerificationCount();
    }
  };

  const next = verificationQueue.then(run, run);
  verificationQueue = next.catch(() => {});
  return next;
}

/**
 * Carga única de los 3 modelos livianos desde `/public/models` (100% local / offline).
 */
export async function loadFaceModels(): Promise<boolean> {
  if (!loadPromise) {
    loadPromise = (async () => {
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URI),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URI),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URI),
      ]);
      return true;
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

/**
 * Extrae el descriptor facial de 128 floats desde una foto de legajo.
 * Regla cerrada: exigir EXACTAMENTE 1 rostro claro (rechaza si detecta 0 o > 1 rostro).
 */
export async function extractFaceDescriptor(
  fileOrBlobOrImg: Blob | HTMLImageElement
): Promise<ExtractFaceDescriptorResult> {
  await loadFaceModels();
  const input =
    fileOrBlobOrImg instanceof Blob
      ? await blobToImage(fileOrBlobOrImg)
      : fileOrBlobOrImg;

  const detections = await faceapi
    .detectAllFaces(
      input,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 })
    )
    .withFaceLandmarks(true)
    .withFaceDescriptors();

  if (detections.length === 0) {
    return { status: 'NO_FACE', faceCount: 0, descriptor: null };
  }
  if (detections.length > 1) {
    return {
      status: 'MULTIPLE_FACES',
      faceCount: detections.length,
      descriptor: null,
    };
  }

  return {
    status: 'OK',
    faceCount: 1,
    descriptor: Array.from(detections[0].descriptor),
  };
}

async function runInWorker(
  blob: Blob,
  referenceDescriptor: number[],
  threshold: number
): Promise<FaceVerificationResult> {
  if (
    workerDisabled ||
    typeof Worker === 'undefined' ||
    typeof OffscreenCanvas === 'undefined'
  ) {
    throw new Error('Worker no soportado');
  }

  const img = await blobToImage(blob);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width || 320;
  canvas.height = img.naturalHeight || img.height || 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Sin contexto 2D');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  if (!workerInstance) {
    workerInstance = new Worker(new URL('./faceWorker.ts', import.meta.url), {
      type: 'module',
    });
  }

  const activeWorker = workerInstance;

  return new Promise((resolve, reject) => {
    const id = ++workerReqId;

    const cleanup = () => {
      clearTimeout(timeout);
      activeWorker.removeEventListener('message', handleMessage);
      activeWorker.removeEventListener('error', handleError);
    };

    const timeout = window.setTimeout(() => {
      cleanup();
      workerDisabled = true;
      activeWorker.terminate();
      if (workerInstance === activeWorker) workerInstance = null;
      reject(new Error('Timeout en worker facial'));
    }, 10000);

    const handleMessage = (
      event: MessageEvent<{
        id: number;
        ok: boolean;
        status?: FaceMatchStatus;
        distance?: number | null;
        error?: string;
      }>
    ) => {
      if (event.data?.id !== id) return;
      cleanup();
      if (event.data.ok && event.data.status) {
        resolve({
          status: event.data.status,
          distance: event.data.distance ?? null,
        });
      } else {
        workerDisabled = true;
        activeWorker.terminate();
        if (workerInstance === activeWorker) workerInstance = null;
        reject(new Error(event.data.error || 'Fallo en worker facial'));
      }
    };

    const handleError = (err: ErrorEvent) => {
      cleanup();
      workerDisabled = true;
      activeWorker.terminate();
      if (workerInstance === activeWorker) workerInstance = null;
      reject(err);
    };

    activeWorker.addEventListener('message', handleMessage);
    activeWorker.addEventListener('error', handleError);

    const modelUrl = new URL(MODEL_URI, window.location.origin).href;
    activeWorker.postMessage(
      {
        id,
        modelUrl,
        imageData: imgData.data.buffer,
        width: canvas.width,
        height: canvas.height,
        referenceDescriptor,
        threshold,
      },
      [imgData.data.buffer]
    );
  });
}

async function detectPrimaryDescriptorOnCanvas(
  canvas: HTMLCanvasElement
): Promise<Float32Array | null> {
  const passes = [
    { inputSize: 320, scoreThreshold: 0.35 },
    { inputSize: 416, scoreThreshold: 0.25 },
    { inputSize: 512, scoreThreshold: 0.2 },
  ];

  for (const opts of passes) {
    const detections = await faceapi
      .detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions(opts))
      .withFaceLandmarks(true)
      .withFaceDescriptors();

    if (detections.length === 0) continue;

    // Priorizar el rostro principal (mayor área ponderada por cercanía al centro)
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const maxDist = Math.hypot(centerX, centerY) || 1;

    let best = detections[0];
    let bestWeight = -1;
    for (const det of detections) {
      const box = det.detection.box;
      const area = box.width * box.height;
      const dx = box.x + box.width / 2 - centerX;
      const dy = box.y + box.height / 2 - centerY;
      const centrality = Math.max(0.25, 1 - Math.hypot(dx, dy) / maxDist);
      const weight = area * centrality;
      if (weight > bestWeight) {
        bestWeight = weight;
        best = det;
      }
    }
    return best.descriptor;
  }

  return null;
}

async function runOnMainThreadAsync(
  blob: Blob,
  referenceDescriptor: number[],
  threshold: number
): Promise<FaceVerificationResult> {
  // Ceder frame para no trabar la animación de confirmación del Kiosco
  await new Promise((r) => setTimeout(r, 40));
  await loadFaceModels();
  const img = await blobToImage(blob);

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width || 320;
  canvas.height = img.naturalHeight || img.height || 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Sin contexto 2D');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const descriptor = await detectPrimaryDescriptorOnCanvas(canvas);

  if (!descriptor) {
    return { status: FACE_MATCH_STATUS.NO_FACE, distance: null };
  }

  const distance = faceapi.euclideanDistance(
    descriptor,
    new Float32Array(referenceDescriptor)
  );
  const roundedDist = Math.round(distance * 1000) / 1000;
  const status =
    roundedDist <= threshold
      ? FACE_MATCH_STATUS.MATCH
      : FACE_MATCH_STATUS.MISMATCH;

  return { status, distance: roundedDist };
}

/**
 * Verificación facial 1:1 en segundo plano, serializada en cola FIFO.
 * Usa WebGL GPU en Web Worker (si está disponible) y cae inmediatamente a WebGL GPU
 * en hilo principal (~100-150ms por rostro) sin quedarse bloqueado en CPU lento.
 */
export async function verifyFace1to1({
  capturedBlob,
  referenceDescriptor,
  threshold = DEFAULT_FACE_MATCH_THRESHOLD,
}: {
  capturedBlob: Blob | null;
  referenceDescriptor: number[] | null;
  threshold?: number;
}): Promise<FaceVerificationResult> {
  if (!Array.isArray(referenceDescriptor) || referenceDescriptor.length !== 128) {
    return { status: FACE_MATCH_STATUS.NO_REFERENCE, distance: null };
  }
  if (!capturedBlob) {
    return { status: FACE_MATCH_STATUS.NO_FACE, distance: null };
  }

  return enqueueVerification(async () => {
    try {
      return await runInWorker(capturedBlob, referenceDescriptor, threshold);
    } catch {
      try {
        return await runOnMainThreadAsync(capturedBlob, referenceDescriptor, threshold);
      } catch (err) {
        console.warn('[faceService] No se pudo completar la verificación facial local:', err);
        return { status: FACE_MATCH_STATUS.NO_FACE, distance: null };
      }
    }
  });
}
