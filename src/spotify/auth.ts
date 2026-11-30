import { codeChallenge, randomString } from './pkce';
import { getSettings } from '../ui/settingsStore';

/** Logowanie do Spotify: Authorization Code + PKCE, bez backendu. */
export const SCOPES = [
  'user-read-private',
  'user-read-email',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-library-read',
  'playlist-modify-private',
  'playlist-modify-public',
  'streaming',
  'user-read-playback-state',
  'user-modify-playback-state',
];

const TOKEN_KEY = 'djb88.spotify.token';
const VERIFIER_KEY = 'djb88.spotify.verifier';
const STATE_KEY = 'djb88.spotify.state';
export const NATIVE_REDIRECT = 'com.baniak88.deejayb88://callback';

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
  scope?: string;
}

export function clientId(): string {
  return (getSettings().spotifyClientId || import.meta.env.VITE_SPOTIFY_CLIENT_ID || '').trim();
}

let nativeCache: boolean | null = null;
export async function isNative(): Promise<boolean> {
  if (nativeCache === null) {
    const { Capacitor } = await import('@capacitor/core');
    nativeCache = Capacitor.isNativePlatform();
  }
  return nativeCache;
}

/** Redirect URI dla przeglądarki: adres aplikacji (np. https://baniak88.github.io/deejayB88/). */
export function webRedirectUri(): string {
  return new URL(import.meta.env.BASE_URL, location.origin).toString();
}

export async function redirectUri(): Promise<string> {
  return (await isNative()) ? NATIVE_REDIRECT : webRedirectUri();
}

export function loadToken(): TokenSet | null {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as TokenSet | null;
  } catch {
    return null;
  }
}

function saveToken(t: TokenSet | null): void {
  if (t) localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
  else localStorage.removeItem(TOKEN_KEY);
}

export async function startLogin(): Promise<void> {
  const id = clientId();
  if (!id) throw new Error('no client id');
  const verifier = randomString(64);
  const state = randomString(16);
  localStorage.setItem(VERIFIER_KEY, verifier);
  localStorage.setItem(STATE_KEY, state);
  const params = new URLSearchParams({
    client_id: id,
    response_type: 'code',
    redirect_uri: await redirectUri(),
    code_challenge_method: 'S256',
    code_challenge: await codeChallenge(verifier),
    scope: SCOPES.join(' '),
    state,
  });
  const url = `https://accounts.spotify.com/authorize?${params}`;
  // W aplikacji Android nawigacja do obcej domeny otwiera przeglądarkę systemową,
  // a powrót następuje przez schemat com.baniak88.deejayb88://callback.
  location.href = url;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenSet> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${await res.text()}`);
  const j = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
  const prev = loadToken();
  const t: TokenSet = {
    access_token: j.access_token,
    refresh_token: j.refresh_token ?? prev?.refresh_token,
    expires_at: Date.now() + (j.expires_in - 60) * 1000,
    scope: j.scope,
  };
  saveToken(t);
  return t;
}

/** Obsługuje powrót z logowania (?code=…&state=…) w podanym URL. Zwraca true, jeśli zalogowano. */
export async function handleRedirect(url: string): Promise<boolean> {
  const u = new URL(url);
  const code = u.searchParams.get('code');
  const state = u.searchParams.get('state');
  const error = u.searchParams.get('error');
  if (!code && !error) return false;
  const expected = localStorage.getItem(STATE_KEY);
  const verifier = localStorage.getItem(VERIFIER_KEY);
  localStorage.removeItem(STATE_KEY);
  localStorage.removeItem(VERIFIER_KEY);
  if (error) throw new Error(error);
  if (!verifier || !state || state !== expected) throw new Error('state mismatch');
  await tokenRequest({
    client_id: clientId(),
    grant_type: 'authorization_code',
    code: code!,
    redirect_uri: await redirectUri(),
    code_verifier: verifier,
  });
  return true;
}

let refreshing: Promise<TokenSet> | null = null;
/** Ważny token dostępu (odświeżany automatycznie) lub null, gdy niezalogowany. */
export async function accessToken(): Promise<string | null> {
  const t = loadToken();
  if (!t) return null;
  if (Date.now() < t.expires_at) return t.access_token;
  if (!t.refresh_token) {
    saveToken(null);
    return null;
  }
  refreshing ??= tokenRequest({ client_id: clientId(), grant_type: 'refresh_token', refresh_token: t.refresh_token }).finally(() => (refreshing = null));
  try {
    return (await refreshing).access_token;
  } catch {
    saveToken(null);
    return null;
  }
}

export function logout(): void {
  saveToken(null);
}

export function isLoggedIn(): boolean {
  return !!loadToken();
}
