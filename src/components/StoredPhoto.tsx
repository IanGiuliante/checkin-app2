import React, { useEffect, useRef, useState } from 'react';
import { storageRepo } from '../services';

interface StoredPhotoProps {
  companyId: string;
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: React.ReactNode;
  loadingFallback?: React.ReactNode;
}

/**
 * Componente liviano con carga diferida (IntersectionObserver) para mostrar fotos
 * almacenadas tanto en HTTP/data URLs como en referencias `media://{mediaId}` de Firestore.
 */
export function StoredPhoto({
  companyId,
  src,
  alt,
  className = '',
  fallback = null,
  loadingFallback = null,
}: StoredPhotoProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState<boolean>(() => {
    if (!src) return false;
    // URLs directas (http/data) no requieren lectura diferida a Firestore
    return (
      src.startsWith('data:') ||
      src.startsWith('http://') ||
      src.startsWith('https://')
    );
  });
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!src) return null;
    if (
      src.startsWith('data:') ||
      src.startsWith('http://') ||
      src.startsWith('https://')
    ) {
      return src;
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(
    Boolean(src && src.startsWith('media://'))
  );

  // Observar visibilidad para no descargar documentos `media/{id}` fuera de pantalla
  useEffect(() => {
    if (!src || !src.startsWith('media://')) return;
    if (inView) return;

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [src, inView]);

  // Resolver `media://{id}` mediante `storageRepo.resolvePhotoUrl` (con caché en memoria)
  useEffect(() => {
    let active = true;

    if (!src) {
      setResolvedUrl(null);
      setLoading(false);
      return;
    }

    if (
      src.startsWith('data:') ||
      src.startsWith('http://') ||
      src.startsWith('https://')
    ) {
      setResolvedUrl(src);
      setLoading(false);
      return;
    }

    if (!inView) return;

    setLoading(true);
    void storageRepo
      .resolvePhotoUrl(companyId, src)
      .then((url) => {
        if (!active) return;
        setResolvedUrl(url);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setResolvedUrl(null);
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [companyId, src, inView]);

  if (!src) {
    return <>{fallback}</>;
  }

  if (loading || (!resolvedUrl && src.startsWith('media://'))) {
    return (
      <div ref={containerRef} className={className}>
        {loadingFallback ?? (
          <div className="flex h-full w-full animate-pulse items-center justify-center rounded-xl bg-slate-200/80 text-[11px] text-slate-500">
            Cargando...
          </div>
        )}
      </div>
    );
  }

  if (!resolvedUrl) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      loading="lazy"
      className={className}
    />
  );
}
