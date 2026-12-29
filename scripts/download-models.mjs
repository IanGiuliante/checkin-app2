/**
 * Descarga (o copia desde node_modules/@vladmandic/face-api/model) los modelos livianos
 * necesarios para verificación facial 1:1 100% offline en public/models/.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const TARGET_DIR = path.join(FRONTEND_ROOT, 'public', 'models');
const LOCAL_NODE_MODELS_DIR = path.join(
  FRONTEND_ROOT,
  'node_modules',
  '@vladmandic',
  'face-api',
  'model'
);

const REMOTE_BASE_URL =
  'https://raw.githubusercontent.com/vladmandic/face-api/master/model';

const REQUIRED_FILES = [
  'tiny_face_detector_model-weights_manifest.json',
  'tiny_face_detector_model.bin',
  'face_landmark_68_tiny_model-weights_manifest.json',
  'face_landmark_68_tiny_model.bin',
  'face_recognition_model-weights_manifest.json',
  'face_recognition_model.bin',
];

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function copyOrDownload(filename) {
  const destPath = path.join(TARGET_DIR, filename);
  const localSrc = path.join(LOCAL_NODE_MODELS_DIR, filename);

  if (await fileExists(localSrc)) {
    await fs.copyFile(localSrc, destPath);
    console.log(`[OK][local] ${filename}`);
    return;
  }

  const url = `${REMOTE_BASE_URL}/${filename}`;
  console.log(`[DL] Descargando ${url} ...`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Error descargando ${filename}: HTTP ${res.status}`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(destPath, buffer);
  console.log(`[OK][remote] ${filename} (${(buffer.length / 1024).toFixed(1)} KB)`);
}

async function main() {
  await fs.mkdir(TARGET_DIR, { recursive: true });
  console.log(`Preparando modelos de @vladmandic/face-api en ${TARGET_DIR}...`);

  for (const file of REQUIRED_FILES) {
    await copyOrDownload(file);
  }

  console.log('Modelos listos para uso 100% offline.');
}

main().catch((err) => {
  console.error('Error al preparar modelos faciales:', err);
  process.exit(1);
});
