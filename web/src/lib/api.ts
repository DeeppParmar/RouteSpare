export interface ApiEnvelope<T> {
  data: T;
  meta: Record<string, unknown> | null;
  requestId: string;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

const TOKEN_STORAGE_KEY = 'routesphere_access_token';
const REFRESH_STORAGE_KEY = 'routesphere_refresh_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredTokens(accessToken: string | null, refreshToken?: string | null): void {
  if (typeof window === 'undefined') return;
  if (accessToken) {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
  } else {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
  if (refreshToken !== undefined) {
    if (refreshToken) window.localStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
    else window.localStorage.removeItem(REFRESH_STORAGE_KEY);
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<ApiEnvelope<T>> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  if (token && !headers.has('authorization')) {
    headers.set('authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (payload as { error?: { code?: string; message?: string; requestId?: string } }).error;
    throw new ApiClientError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? 'Something went wrong. Please try again.',
      err?.requestId
    );
  }

  return payload as ApiEnvelope<T>;
}
