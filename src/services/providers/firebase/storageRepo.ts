import { doc, getDoc, setDoc } from 'firebase/firestore';
import { firebaseDb } from './firebaseApp';
import type { StorageRepo } from '../../contracts';
import { generateId } from '../../../domain/models';
import { blobToDataURL, compressImageFile } from '../../../utils/imageUtils';
import { nowTucumanISO } from '../../../utils/timezone';

const MEDIA_PREFIX = 'media://';
const MAX_EMPLOYEE_PHOTO_BYTES = 100 * 1024; // 100 KB máximo (base64 ~133 KB)
const MAX_PUNCH_DATAURL_CHARS = 190_000; // Margen seguro por debajo de 200.000 chars en firestore.rules

// Caché en memoria para referencias `media://{mediaId}` y deduplicación de lecturas concurrentes
const resolvedMediaCache = new Map<string, string>();
const inflightMediaRequests = new Map<string, Promise<string | null>>();

async function compressWithinLimit(
  blob: Blob,
  {
    maxWidth,
    maxHeight,
    initialQuality,
    maxBytes,
    maxDataUrlChars,
  }: {
    maxWidth: number;
    maxHeight: number;
    initialQuality: number;
    maxBytes: number;
    maxDataUrlChars: number;
  }
): Promise<string> {
  const qualitySteps = [initialQuality, 0.5, 0.4, 0.3, 0.22];
  let scale = 1;

  for (const quality of qualitySteps) {
    const compressed = await compressImageFile(blob, {
      maxWidth: Math.round(maxWidth * scale),
      maxHeight: Math.round(maxHeight * scale),
      quality,
    });
    const dataUrl = await blobToDataURL(compressed);
    if (compressed.size <= maxBytes && dataUrl.length <= maxDataUrlChars) {
      return dataUrl;
    }
    scale = Math.max(0.65, scale * 0.85);
  }

  throw new Error(
    'La imagen supera el límite de tamaño permitido incluso tras comprimirla.'
  );
}

/**
 * Implementación 100% Spark (sin Firebase Storage / sin plan Blaze):
 * - Foto de legajo: comprimida a máx. 240x240 JPEG calidad 0.65 (~15-20 KB, <= 100 KB) como data URL.
 * - Foto de fichaje: comprimida a máx. 320x240 JPEG calidad 0.55 (~15-20 KB) en
 *   `companies/{companyId}/media/{mediaId}`, devolviendo `media://{mediaId}` para no inflar
 *   consultas masivas de `punches` ni exportaciones `.xlsx`.
 */
export const storageRepo: StorageRepo = {
  async uploadEmployeePhoto(_companyId, _employeeId, blob) {
    return compressWithinLimit(blob, {
      maxWidth: 240,
      maxHeight: 240,
      initialQuality: 0.65,
      maxBytes: MAX_EMPLOYEE_PHOTO_BYTES,
      maxDataUrlChars: 140_000,
    });
  },

  async uploadPunchPhoto(companyId, _punchId, blob) {
    const dataUrl = await compressWithinLimit(blob, {
      maxWidth: 320,
      maxHeight: 240,
      initialQuality: 0.55,
      maxBytes: 140 * 1024,
      maxDataUrlChars: MAX_PUNCH_DATAURL_CHARS,
    });

    const mediaId = generateId();
    const ref = doc(firebaseDb, 'companies', companyId, 'media', mediaId);

    await setDoc(ref, {
      id: mediaId,
      companyId,
      dataUrl,
      createdAt: nowTucumanISO(),
    });

    resolvedMediaCache.set(`${companyId}:${mediaId}`, dataUrl);
    return `${MEDIA_PREFIX}${mediaId}`;
  },

  async resolvePhotoUrl(companyId, photoUrl) {
    if (!photoUrl) return null;

    if (
      photoUrl.startsWith('http://') ||
      photoUrl.startsWith('https://') ||
      photoUrl.startsWith('data:')
    ) {
      return photoUrl;
    }

    if (!photoUrl.startsWith(MEDIA_PREFIX)) {
      return photoUrl;
    }

    const mediaId = photoUrl.slice(MEDIA_PREFIX.length).trim();
    if (!mediaId || !companyId) return null;

    const cacheKey = `${companyId}:${mediaId}`;
    const cached = resolvedMediaCache.get(cacheKey);
    if (cached) return cached;

    const inflight = inflightMediaRequests.get(cacheKey);
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const snap = await getDoc(
          doc(firebaseDb, 'companies', companyId, 'media', mediaId)
        );
        if (!snap.exists()) return null;
        const dataUrl = snap.data()?.dataUrl;
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
          resolvedMediaCache.set(cacheKey, dataUrl);
          return dataUrl;
        }
        return null;
      } catch (err) {
        console.warn('No se pudo resolver imagen media://', mediaId, err);
        return null;
      } finally {
        inflightMediaRequests.delete(cacheKey);
      }
    })();

    inflightMediaRequests.set(cacheKey, promise);
    return promise;
  },
};
