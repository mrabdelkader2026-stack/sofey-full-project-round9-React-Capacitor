/**
 * Gmail connector (stage 7). Separate from the app's Google Calendar/Contacts
 * sign-in so nothing already working is touched: it asks Google for its own
 * access token with Gmail read + send scopes. The token lives in memory (and
 * sessionStorage so a reload keeps it) - never in the code, never sent
 * anywhere but googleapis.com.
 *
 * Web builds use the Google Identity Services token client. Native builds use
 * the Capacitor social-login plugin, the same path the Calendar sync uses.
 */
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';

const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

const GOOGLE_WEB_CLIENT_ID =
  (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env
    ['VITE_GOOGLE_WEB_CLIENT_ID']?.trim() ||
  '811292580686-5hdq8ldhno98r8765pp86p9hq6f7dp66.apps.googleusercontent.com';

const TOKEN_KEY = 'sofey_gmail_token_v1';

export interface GmailEmail {
  id: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
}

let memoryToken: string | null = null;

function readStoredToken(): string | null {
  if (memoryToken) return memoryToken;
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function storeToken(token: string | null) {
  memoryToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // private mode; memory copy still works
  }
}

let gisLoading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if ((window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google?.accounts
    ?.oauth2) {
    return Promise.resolve();
  }
  gisLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in.'));
    document.head.appendChild(s);
  });
  return gisLoading;
}

function requestTokenWeb(): Promise<string> {
  return new Promise((resolve, reject) => {
    const google = (window as unknown as { google?: any }).google;
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: GMAIL_SCOPES.join(' '),
      callback: (resp: { access_token?: string; error?: string }) =>
        resp?.access_token
          ? resolve(resp.access_token)
          : reject(new Error(resp?.error || 'Google access was not granted.')),
      error_callback: (err: { message?: string }) =>
        reject(new Error(err?.message || 'Google access was cancelled.')),
    });
    client.requestAccessToken();
  });
}

async function requestTokenNative(): Promise<string> {
  await SocialLogin.initialize({
    google: { webClientId: GOOGLE_WEB_CLIENT_ID, mode: 'online' },
  });
  const res = await SocialLogin.login({
    provider: 'google',
    options: { scopes: GMAIL_SCOPES, forcePrompt: false },
  });
  const token = (res.result as { accessToken?: { token?: string } | null })?.accessToken?.token;
  if (!token) throw new Error('Google did not return Gmail access. Please try again.');
  return token;
}

export function isGmailConnected(): boolean {
  return !!readStoredToken();
}

/** Asks the user for Gmail access. Returns the token. */
export async function connectGmail(): Promise<string> {
  const token = Capacitor.isNativePlatform()
    ? await requestTokenNative()
    : (await loadGis().then(requestTokenWeb));
  storeToken(token);
  return token;
}

export function disconnectGmail(): void {
  const token = readStoredToken();
  storeToken(null);
  try {
    const google = (window as unknown as { google?: any }).google;
    if (token && google?.accounts?.oauth2?.revoke) google.accounts.oauth2.revoke(token, () => undefined);
  } catch {
    // revoking is best-effort; the local copy is already gone
  }
}

async function gmailFetch(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = readStoredToken();
  if (!token) throw new Error('Gmail is not connected.');
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  if (res.status === 401) {
    storeToken(null);
    throw new Error('Gmail access expired. Connect again.');
  }
  if (!res.ok) throw new Error(`Gmail request failed (${res.status})`);
  return res.json();
}

/** The connected Gmail address, for the status line. */
export async function getGmailAddress(): Promise<string> {
  const data = (await gmailFetch('/profile')) as { emailAddress?: string };
  return String(data.emailAddress || '');
}

/** Latest inbox messages (metadata only: from, subject, date, snippet). */
export async function listRecentEmails(maxResults = 6): Promise<GmailEmail[]> {
  const list = (await gmailFetch(`/messages?maxResults=${maxResults}&labelIds=INBOX`)) as {
    messages?: Array<{ id: string }>;
  };
  const ids = (list.messages || []).map((m) => m.id);
  const out: GmailEmail[] = [];
  for (const id of ids) {
    try {
      const msg = (await gmailFetch(
        `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`
      )) as {
        id: string;
        snippet?: string;
        payload?: { headers?: Array<{ name: string; value: string }> };
      };
      const header = (n: string) =>
        msg.payload?.headers?.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value || '';
      out.push({
        id: msg.id,
        from: header('From'),
        subject: header('Subject') || '(no subject)',
        date: header('Date'),
        snippet: String(msg.snippet || ''),
      });
    } catch {
      // skip a message that failed; keep the rest
    }
  }
  return out;
}

function base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Sends an email as the connected account. */
export async function sendEmail(to: string, subject: string, body: string): Promise<void> {
  const raw = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    body,
  ].join('\r\n');
  await gmailFetch('/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: base64Url(raw) }),
  });
}
