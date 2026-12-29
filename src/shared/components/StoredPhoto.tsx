import { useEffect, useRef, useState, type ReactNode } from 'react';
import { storageRepo } from '../../services';

interface StoredPhotoProps {
  companyId: string;
  src?: string | null;
  alt: string;
  className?: string;
  fallback?: ReactNode;
  loadingFallback?: ReactNode;
}

/**
 * Carga diferida (IntersectionObserver) para fotos almacenadas en HTTP/data URLs
 * o referencias `media://{mediaId}` en Firestore (Spark).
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
    <img src={resolvedUrl} alt={alt} loading="lazy" className={className} />
  );
}
