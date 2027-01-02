// Access token for this app's own server (SIDEKICK_PROXY_SECRET), typed in by the user in Settings.
const STORAGE_KEY = 'sidekick_proxy_secret';

export function getProxyToken(): string {
  try {
    return (localStorage.getItem(STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setProxyToken(token: string): void {
  try {
    if (token.trim()) localStorage.setItem(STORAGE_KEY, token.trim());
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** POST JSON to this app's own API with the access token attached. */
export function postToProxy(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  // Relative paths only: the token must never leave this app's own origin
  const token = path.startsWith('/') && !path.startsWith('//') ? getProxyToken() : '';
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { 'x-sidekick-auth': token } : {}) },
    body: JSON.stringify(body),
    signal,
  });
}
