/**
 * API client. Talks to the NestJS API through the Next rewrite (/api → API).
 * Unwraps the { data, meta } envelope. Access token is held in memory (see
 * auth store); the refresh token is an httpOnly cookie the browser sends.
 */
const BASE = '/api';

let accessToken: string | null = null;
export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const getAccessToken = () => accessToken;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

let refreshing: Promise<void> | undefined;
async function request<T>(
  path: string,
  opts: RequestInit & { auth?: boolean; retried?: boolean } = {},
): Promise<T> {
  const headers = new Headers(opts.headers);
  if (opts.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (opts.auth !== false && accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers,
    credentials: 'include',
  });
  if (
    res.status === 401 &&
    accessToken &&
    opts.auth !== false &&
    !opts.retried
  ) {
    refreshing ??= request<{ accessToken: string }>('/v1/auth/refresh', {
      method: 'POST',
      auth: false,
      body: '{}',
    })
      .then((r) => setAccessToken(r.accessToken))
      .finally(() => {
        refreshing = undefined;
      });
    await refreshing;
    return request<T>(path, { ...opts, retried: true });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      (json as any)?.detail ?? res.statusText,
      json,
    );
  }
  return (json as any).data as T;
}

export const api = {
  get: <T>(p: string, auth = true) => request<T>(p, { method: 'GET', auth }),
  post: <T>(p: string, body?: unknown, auth = true, headers?: HeadersInit) =>
    request<T>(p, {
      method: 'POST',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      auth,
    }),
  patch: <T>(p: string, body?: unknown) =>
    request<T>(p, {
      method: 'PATCH',
      body: body ? JSON.stringify(body) : undefined,
    }),
};
