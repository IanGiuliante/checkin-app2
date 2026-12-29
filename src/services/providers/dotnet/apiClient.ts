/**
 * Cliente HTTP tipado para la Fase 2 (ASP.NET Core .NET 8 + PostgreSQL + Cloudflare R2).
 * Gestiona JWT Bearer, manejo de 401 y serialización JSON ISO-8601.
 */

const API_BASE_URL =
  import.meta.env.VITE_DOTNET_API_URL || 'http://localhost:5000/api/v1';

const TOKEN_STORAGE_KEY = 'checkin_dotnet_jwt';
const REFRESH_STORAGE_KEY = 'checkin_dotnet_refresh_token';

export const tokenStore = {
  getAccessToken(): string | null {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  },
  setTokens(accessToken: string, refreshToken?: string | null): void {
    if (accessToken) localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
    if (refreshToken) localStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
  },
  clear(): void {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(REFRESH_STORAGE_KEY);
  },
};

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  isFormData?: boolean;
}

export async function apiRequest<T>(
  path: string,
  { method = 'GET', body, headers = {}, isFormData = false }: ApiRequestOptions = {}
): Promise<T> {
  const token = tokenStore.getAccessToken();
  const finalHeaders: Record<string, string> = { ...headers };

  if (!isFormData) {
    finalHeaders['Content-Type'] = 'application/json';
  }
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: finalHeaders,
    body: body
      ? isFormData
        ? (body as FormData)
        : JSON.stringify(body)
      : undefined,
  });

  if (response.status === 401) {
    tokenStore.clear();
    throw new Error('Sesión expirada o no autorizada (401).');
  }

  if (!response.ok) {
    let message = `Error HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { message?: string; title?: string };
      message = errBody.message || errBody.title || message;
    } catch {
      // Respuesta sin JSON
    }
    throw new Error(message);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
