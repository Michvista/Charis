// Use relative URL so Next.js proxy rewrites handle CORS transparently.
// next.config.ts rewrites /api/* → http://localhost:8000/api/*
const IS_SERVER = typeof window === 'undefined';
const BACKEND_URL = IS_SERVER
  ? (process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:8000/api')
  : '/api';
const STYLING_URL = IS_SERVER
  ? (process.env.NEXT_PUBLIC_STYLING_URL ?? 'http://localhost:3300')
  : '/styling-api';

const TOKEN_KEY = 'charis.access_token';
const REFRESH_KEY = 'charis.refresh_token';
const USER_KEY = 'charis.user';

export type JsonPrimitive = string | number | boolean | null;

export class ApiError extends Error {
  status: number;
  payload?: unknown;

  constructor(message: string, status: number, payload?: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

type FetchOptions = Omit<RequestInit, 'body'> & {
  body?: Record<string, unknown> | FormData | string | null;
  token?: string | null;
};

function makeUrl(base: string, path: string) {
  const cleanBase = base.replace(/\/+$/, '');
  let cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!cleanPath.endsWith('/') && !cleanPath.includes('?') && !cleanPath.includes('.')) {
    cleanPath += '/';
  }
  return `${cleanBase}${cleanPath}`;
}

function friendlyMessage(status: number, message: string, payload: unknown): string {
  if (status === 401) {
    const obj = (typeof payload === "object" && payload !== null ? payload : {}) as Record<string, unknown>;
    const text = `${obj.detail ?? obj.code ?? message}`.toLowerCase();
    const isLoginAttempt = /no active account|invalid password|credentials|password|register/i.test(text);
    // Only rewrite genuine token/session failures — leave login errors readable.
    if (!isLoginAttempt && /token|session|auth|expired|signature|jwt|bearer/i.test(text)) {
      return "Your session has expired. Please sign in again.";
    }
    return message;
  }
  // Errors with a code were written for people to read, so show them as they are.
  if (typeof payload === 'object' && payload !== null && 'code' in payload && 'detail' in payload) {
    return message;
  }
  if (status === 403) {
    return "You don't have permission to do that.";
  }
  if (status === 404) {
    return "We couldn't find what you were looking for.";
  }
  if (status === 429) {
    return "Too many requests. Please try again in a moment.";
  }
  if (status >= 500) {
    return "Something went wrong on our end. Please try again.";
  }
  return message;
}

async function parseResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    let message = response.statusText || 'Request failed';
    if (typeof payload === 'object' && payload !== null) {
      const obj = payload as Record<string, unknown>;
      if ('detail' in obj && typeof obj.detail === 'string') {
        message = obj.detail;
      } else if ('message' in obj && typeof obj.message === 'string') {
        message = obj.message;
      } else {
        const errors = Object.entries(obj)
          .map(([key, val]) => `${key}: ${Array.isArray(val) ? val.join(', ') : val}`)
          .join(' | ');
        if (errors) message = errors;
      }
    } else if (typeof payload === 'string' && payload) {
      message = payload;
    }

    message = friendlyMessage(response.status, message, payload);

    if (response.status === 401 && typeof window !== 'undefined') {
      clearSession();
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }

    throw new ApiError(message, response.status, payload);
  }

  return payload as T;
}

/** Seconds since the epoch when a JWT stops working, or 0 if it can't be read. */
function expiresAt(token: string): number {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return Number(JSON.parse(atob(payload)).exp) || 0;
  } catch {
    return 0;
  }
}

async function refreshAccessToken(rejected: string): Promise<string | null> {
  const current = window.localStorage.getItem(TOKEN_KEY);
  // Another request or tab may have renewed it while we waited our turn.
  if (current && current !== rejected) return current;

  const refresh = window.localStorage.getItem(REFRESH_KEY);
  if (!refresh) return null;

  const response = await fetch(makeUrl(BACKEND_URL, '/auth/token/refresh/'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  });
  // Only a rejected refresh token ends the session. A sleeping or failing
  // server should not sign anyone out.
  if (response.status === 401) return null;
  if (!response.ok) throw new ApiError('Something went wrong on our end. Please try again.', response.status);

  const tokens: { access: string; refresh?: string } = await response.json();
  window.localStorage.setItem(TOKEN_KEY, tokens.access);
  if (tokens.refresh) window.localStorage.setItem(REFRESH_KEY, tokens.refresh);
  return tokens.access;
}

let refreshing: Promise<string | null> | null = null;

// Refresh tokens work once, so requests in this tab share one renewal and the
// lock keeps other tabs from spending the same token.
function renewSession(rejected: string): Promise<string | null> {
  if (!refreshing) {
    const run = () => refreshAccessToken(rejected);
    const renewal = async () => (navigator.locks ? navigator.locks.request('charis.refresh', run) : run());
    refreshing = renewal().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function request<T>(base: string, path: string, options: FetchOptions): Promise<T> {
  const { token, body: rawBody, ...init } = options;
  const headers = new Headers(init.headers);

  let body: BodyInit | undefined;
  if (rawBody instanceof FormData) {
    body = rawBody;
  } else if (rawBody) {
    body = typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody);
    headers.set('Content-Type', 'application/json');
  }

  const send = (accessToken?: string | null) => {
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(makeUrl(base, path), { ...init, headers, body });
  };

  if (!token || IS_SERVER) return parseResponse<T>(await send(token));

  // Pages hold the token they started with. The stored one may be newer.
  let accessToken = window.localStorage.getItem(TOKEN_KEY) ?? token;
  if (expiresAt(accessToken) < Date.now() / 1000 + 30) {
    accessToken = (await renewSession(accessToken)) ?? accessToken;
  }

  let response = await send(accessToken);
  if (response.status === 401) {
    const renewed = await renewSession(accessToken);
    if (renewed && renewed !== accessToken) response = await send(renewed);
  }
  return parseResponse<T>(response);
}

export function requestBackend<T>(path: string, options: FetchOptions = {}) {
  return request<T>(BACKEND_URL, path, options);
}

export function requestStyling<T>(path: string, options: FetchOptions = {}) {
  return request<T>(STYLING_URL, path, options);
}

/** Read every page of a paginated list, or a plain list as it is. */
export async function requestAll<T>(path: string, token: string): Promise<T[]> {
  const results: T[] = [];
  for (let page = 1; ; page += 1) {
    const res = await requestBackend<T[] | { results?: T[]; next?: string | null }>(
      `${path}?page_size=100&page=${page}`,
      { token },
    );
    if (Array.isArray(res)) return res;
    results.push(...(res?.results ?? []));
    if (!res?.next) return results;
  }
}

export function getStoredSession() {
  if (typeof window === 'undefined') {
    return null;
  }

  const accessToken = window.localStorage.getItem(TOKEN_KEY);
  const refreshToken = window.localStorage.getItem(REFRESH_KEY);
  const userRaw = window.localStorage.getItem(USER_KEY);

  if (!accessToken || !refreshToken || !userRaw) {
    return null;
  }

  try {
    return {
      accessToken,
      refreshToken,
      user: JSON.parse(userRaw),
    };
  } catch {
    return null;
  }
}

export function storeSession(session: { accessToken: string; refreshToken: string; user: unknown }) {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(TOKEN_KEY, session.accessToken);
  window.localStorage.setItem(REFRESH_KEY, session.refreshToken);
  window.localStorage.setItem(USER_KEY, JSON.stringify(session.user));
}

export function clearSession() {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  window.localStorage.removeItem(USER_KEY);
}
