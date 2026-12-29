/// <reference lib="webworker" />
import * as faceapi from '@vladmandic/face-api';

interface FaceWorkerRequest {
  id: number;
  modelUrl: string;
  imageData: ArrayBuffer;
  width: number;
  height: number;
  referenceDescriptor: number[];
  threshold: number;
}

interface TfBackendRuntime {
  setBackend?: (name: string) => Promise<boolean>;
  getBackend?: () => string;
  ready?: () => Promise<void>;
}

let workerEnvConfigured = false;
let modelsLoadPromise: Promise<void> | null = null;
let processingChain: Promise<void> = Promise.resolve();

class WorkerDummyImage {}
class WorkerDummyVideo {}

function configureWorkerEnv(): void {
  if (workerEnvConfigured) return;
  if (typeof OffscreenCanvas === 'undefined') {
    throw new Error('OffscreenCanvas no disponible en worker');
  }
  // En un Web Worker `window` y `document` no existen, por lo que face-api
  // requiere inicializar su entorno explícitamente con `setEnv`.
  // `Image` y `Video` usan clases dummy distintas de `OffscreenCanvas` para que
  // `getMediaDimensions(canvas)` lea `width`/`height` y no `naturalWidth` (undefined).
  faceapi.env.setEnv({
    Canvas: OffscreenCanvas as unknown as typeof HTMLCanvasElement,
    CanvasRenderingContext2D:
      OffscreenCanvasRenderingContext2D as unknown as typeof CanvasRenderingContext2D,
    Image: WorkerDummyImage as unknown as typeof HTMLImageElement,
    ImageData: ImageData,
    Video: WorkerDummyVideo as unknown as typeof HTMLVideoElement,
    createCanvasElement: () =>
      new OffscreenCanvas(1, 1) as unknown as HTMLCanvasElement,
    createImageElement: () =>
      new OffscreenCanvas(1, 1) as unknown as HTMLImageElement,
    createVideoElement: () =>
      new OffscreenCanvas(1, 1) as unknown as HTMLVideoElement,
    fetch: self.fetch.bind(self),
    readFile: () => {
      throw new Error('readFile no soportado en navegador');
    },
  });
  workerEnvConfigured = true;
}

async function ensureModels(modelUrl: string): Promise<void> {
  configureWorkerEnv();
  if (!modelsLoadPromise) {
    modelsLoadPromise = (async () => {
      const tfRuntime = faceapi.tf as unknown as TfBackendRuntime;
      // Intentar WebGL GPU en el worker primero (~120ms vs ~6s en CPU puro).
      // Si el worker no soporta WebGL, lanzar error para delegar al hilo principal con WebGL GPU.
      let webglReady = false;
      if (typeof tfRuntime.setBackend === 'function') {
        try {
          webglReady = Boolean(await tfRuntime.setBackend('webgl'));
        } catch {
          webglReady = false;
        }
      }
      if (typeof tfRuntime.ready === 'function') {
        await tfRuntime.ready();
      }
      if (!webglReady && tfRuntime.getBackend?.() !== 'webgl') {
        throw new Error('WebGL no disponible en Web Worker; delegando a WebGL principal');
      }
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelUrl),
        faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
      ]);
    })().catch((err) => {
      modelsLoadPromise = null;
      throw err;
    });
  }
  return modelsLoadPromise;
}

async function detectPrimaryDescriptor(
  canvas: OffscreenCanvas,
  width: number,
  height: number
): Promise<Float32Array | null> {
  const passes = [
    { inputSize: 320, scoreThreshold: 0.35 },
    { inputSize: 416, scoreThreshold: 0.25 },
    { inputSize: 512, scoreThreshold: 0.2 },
  ];

  for (const opts of passes) {
    const detections = await faceapi
      .detectAllFaces(
        canvas as unknown as HTMLCanvasElement,
        new faceapi.TinyFaceDetectorOptions(opts)
      )
      .withFaceLandmarks(true)
      .withFaceDescriptors();

    if (detections.length === 0) continue;

    // Seleccionar el rostro principal (mayor área ponderada por cercanía al centro del cuadro)
    const centerX = width / 2;
    const centerY = height / 2;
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

async function processRequest(data: FaceWorkerRequest): Promise<void> {
  const { id, modelUrl, imageData, width, height, referenceDescriptor, threshold } =
    data;
  try {
    await ensureModels(modelUrl);

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Contexto 2D no disponible en worker');

    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(imageData), width, height),
      0,
      0
    );

    const descriptor = await detectPrimaryDescriptor(canvas, width, height);

    if (!descriptor) {
      self.postMessage({ id, ok: true, status: 'NO_FACE', distance: null });
      return;
    }

    const distance = faceapi.euclideanDistance(
      descriptor,
      new Float32Array(referenceDescriptor)
    );
    const roundedDist = Math.round(distance * 1000) / 1000;
    const status = roundedDist <= threshold ? 'MATCH' : 'MISMATCH';

    self.postMessage({ id, ok: true, status, distance: roundedDist });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker error',
    });
  }
}

// Serializar estrictamente las peticiones para evitar concurrencia de tensores TFJS
self.onmessage = (event: MessageEvent<FaceWorkerRequest>) => {
  const payload = event.data;
  processingChain = processingChain
    .then(() => processRequest(payload))
    .catch(() => {
      // processRequest ya informa errores vía postMessage
    });
};
