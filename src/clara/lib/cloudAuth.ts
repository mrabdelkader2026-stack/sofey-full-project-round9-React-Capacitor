// @ts-nocheck -- replaces the original Firebase sign-in module with Lovable Cloud
/**
 * Sign-in for Clara on Lovable Cloud.
 * - The Cloud session (Google) authenticates calls to Clara's /api routes.
 * - Google Calendar / Contacts use a separate Google access token, requested with
 *   the same Web OAuth client the original app used. It is kept in memory only.
 */
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import { supabase, SUPABASE_CONFIGURED } from '@/integrations/supabase/client';
import { lovable } from '@/integrations/lovable/index';
import { GoogleCalendarEvent, GoogleContact } from '../types';

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  isAnonymous: false;
}

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/userinfo.email',
];

const GOOGLE_WEB_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID?.trim() ||
  '811292580686-5hdq8ldhno98r8765pp86p9hq6f7dp66.apps.googleusercontent.com';
const isNative = () => Capacitor.isNativePlatform();

let cachedAccessToken: string | null = null;
let socialLoginReady: Promise<void> | null = null;
const ensureSocialLogin = () => {
  socialLoginReady ||= SocialLogin.initialize({ google: { webClientId: GOOGLE_WEB_CLIENT_ID, mode: 'online' } });
  return socialLoginReady;
};

function toUser(u: any): User | null {
  if (!u) return null;
  const m = u.user_metadata || {};
  return {
    uid: u.id,
    email: u.email ?? null,
    displayName: m.full_name || m.name || null,
    photoURL: m.avatar_url || m.picture || null,
    isAnonymous: false,
  };
}

/** Cloud access token for Clara's /api routes; throws when nobody is signed in. */
export const getIdToken = async (forceRefresh = false): Promise<string> => {
  if (!SUPABASE_CONFIGURED) throw new Error('Cloud sign-in is not configured. Offline Clara remains available.');
  if (forceRefresh) await supabase.auth.refreshSession().catch(() => undefined);
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign-in required.');
  return token;
};

export const hasSession = async (): Promise<boolean> => {
  if (!SUPABASE_CONFIGURED) return false;
  const { data } = await supabase.auth.getSession();
  return !!data.session;
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
) => {
  // Do not instantiate the Supabase proxy when running without cloud credentials.
  // This is the normal state for a standalone offline-first Android installation.
  if (!SUPABASE_CONFIGURED) {
    onAuthFailure?.(null);
    return () => undefined;
  }
  const emit = (raw: any) => {
    const user = toUser(raw);
    if (user && cachedAccessToken) onAuthSuccess?.(user, cachedAccessToken);
    else onAuthFailure?.(user);
  };
  supabase.auth.getUser().then(({ data }) => emit(data.user));
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'USER_UPDATED') return;
    if (event === 'SIGNED_OUT') cachedAccessToken = null;
    emit(session?.user ?? null);
  });
  return () => data.subscription.unsubscribe();
};

let gisLoading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if ((window as any).google?.accounts?.oauth2) return Promise.resolve();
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

function requestWorkspaceToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = (window as any).google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_WEB_CLIENT_ID,
      scope: SCOPES.join(' '),
      callback: (resp: any) => (resp?.access_token ? resolve(resp.access_token) : reject(new Error(resp?.error || 'Google access was not granted.'))),
      error_callback: (err: any) => reject(new Error(err?.message || 'Google access was cancelled.')),
    });
    client.requestAccessToken();
  });
}

/**
 * Signs in to Clara with Google (Cloud session), then asks Google for Calendar and
 * Contacts access. Returns null when the browser is redirecting to Google.
 */
export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  if (!SUPABASE_CONFIGURED) {
    throw new Error('Google Calendar and Contacts sync requires a configured Supabase project. Clara offline features do not require it.');
  }
  if (isNative()) {
    await ensureSocialLogin();
    const res = await SocialLogin.login({ provider: 'google', options: { scopes: SCOPES, forcePrompt: false } });
    const g = res.result as { accessToken?: { token?: string } | null; idToken?: string | null };
    const accessToken = g.accessToken?.token;
    if (!g.idToken || !accessToken) throw new Error('Google sign-in did not return the required tokens. Please try again.');
    if (!(await hasSession())) {
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: g.idToken });
      if (error) console.warn('Clara account sign-in failed:', error.message);
    }
    cachedAccessToken = accessToken;
    const { data } = await supabase.auth.getUser();
    const user = toUser(data.user) || { uid: '', email: null, displayName: null, photoURL: null, isAnonymous: false };
    return { user, accessToken };
  }

  if (!(await hasSession())) {
    const result = await lovable.auth.signInWithOAuth('google', { redirect_uri: window.location.origin });
    if (result.error) throw result.error instanceof Error ? result.error : new Error(String(result.error));
    if (result.redirected) return null;
  }
  const { data } = await supabase.auth.getUser();
  const user = toUser(data.user);
  if (!user) throw new Error('Sign-in did not complete. Please try again.');
  await loadGis();
  cachedAccessToken = await requestWorkspaceToken();
  return { user, accessToken: cachedAccessToken };
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const logout = async () => {
  if (isNative()) {
    try {
      await ensureSocialLogin();
      await SocialLogin.logout({ provider: 'google' });
    } catch {
      // native session may already be gone
    }
  }
  if (cachedAccessToken && (window as any).google?.accounts?.oauth2) {
    (window as any).google.accounts.oauth2.revoke(cachedAccessToken, () => undefined);
  }
  cachedAccessToken = null;
  if (SUPABASE_CONFIGURED) await supabase.auth.signOut();
};
export const fetchCalendarEvents = async (token: string): Promise<GoogleCalendarEvent[]> => {
  const timeMin = new Date().toISOString();
  const params = new URLSearchParams({
    timeMin,
    maxResults: '15',
    singleEvents: 'true',
    orderBy: 'startTime',
  });

  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar request failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return (data.items || []) as GoogleCalendarEvent[];
};

export const createCalendarEvent = async (
  token: string,
  payload: {
    summary: string;
    startIso: string;
    endIso: string;
    description?: string;
    location?: string;
    attendeeEmail?: string;
  }
): Promise<GoogleCalendarEvent> => {
  const body: Record<string, unknown> = {
    summary: payload.summary,
    description: payload.description || undefined,
    location: payload.location || undefined,
    start: { dateTime: payload.startIso },
    end: { dateTime: payload.endIso },
  };
  if (payload.attendeeEmail) {
    body.attendees = [{ email: payload.attendeeEmail }];
  }

  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Failed to create event (${res.status}): ${errText}`);
  }
  return (await res.json()) as GoogleCalendarEvent;
};

export const deleteCalendarEvent = async (token: string, eventId: string): Promise<void> => {
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok && res.status !== 204) {
    const errText = await res.text();
    throw new Error(`Failed to delete event (${res.status}): ${errText}`);
  }
};

export const fetchGoogleContacts = async (token: string): Promise<GoogleContact[]> => {
  const params = new URLSearchParams({
    personFields: 'names,emailAddresses,phoneNumbers,photos',
    pageSize: '50',
    sortOrder: 'FIRST_NAME_ASCENDING',
  });

  const res = await fetch(
    `https://people.googleapis.com/v1/people/me/connections?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Contacts request failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const connections = (data.connections || []) as Array<Record<string, unknown>>;
  return connections
    .map((person) => {
      const names = (person.names as Array<{ displayName?: string }>) || [];
      const emails = (person.emailAddresses as Array<{ value?: string }>) || [];
      const phones = (person.phoneNumbers as Array<{ value?: string }>) || [];
      const photos = (person.photos as Array<{ url?: string }>) || [];
      return {
        resourceName: String(person.resourceName || ''),
        name: names[0]?.displayName || emails[0]?.value || 'Unnamed Contact',
        email: emails[0]?.value || '',
        phone: phones[0]?.value || '',
        photoUrl: photos[0]?.url,
      };
    })
    .filter((c) => c.name || c.email || c.phone);
};
