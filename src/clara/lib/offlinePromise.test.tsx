import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

/**
 * The offline promise, proved where it can be proved without a phone:
 *  - nothing dials out while the user's online switch is off,
 *  - the chat request does not carry contacts or the calendar unless they opt in,
 *  - the weather card falls back to the cached reading instead of spinning,
 *  - an activity with no local model says exactly that.
 */

// The probe attaches a session token before it fetches; in a test there is no session, so
// give it one. Everything else about the probe (its gates) is the real code.
// The weather call is the thing under test, so it is a spy: the point is whether the card
// even asks for it, not what the network would answer.
const getWeatherSpy = vi.hoisted(() => vi.fn(async () => null));
vi.mock('../lib/rhythm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/rhythm')>();
  return { ...actual, getWeather: getWeatherSpy };
});

vi.mock('../lib/cloudAuth', () => ({
  getIdToken: async () => 'test-token',
  hasSession: async () => true,
  getAccessToken: () => null,
  initAuth: () => () => undefined,
  googleSignIn: async () => null,
  logout: async () => undefined,
}));

import { onlineFeaturesAllowed, onlineModeOn, refreshConnection } from '../lib/connectivity';
import { buildChatPayload, describeChatPayload } from '../lib/chatPayload';
import {
  describeLastRequest,
  isContextSharingEnabled,
  lastOnlineRequest,
  recordOnlineRequest,
  setContextSharingEnabled,
} from '../lib/onlinePayload';
import { noModelMessage } from '../lib/offlineActivity';
import { loadRhythm, weatherAgeLabel } from '../lib/rhythm';
import { HerDayCard } from '../components/HerDayCard';

const FALLBACK_KEY = 'clara_online_fallback_enabled_v1';
const ROUTING_KEY = 'sofey_engine_routing_v1';
const WEATHER_KEY = 'clara_weather_v1';
const LAST_KEY = 'sofey_online_last_request_v1';

const fetchMock = vi.fn();

function onlineOff() {
  localStorage.setItem(FALLBACK_KEY, '0');
  localStorage.setItem(ROUTING_KEY, 'auto');
}
function onlineOn() {
  localStorage.setItem(FALLBACK_KEY, '1');
  localStorage.setItem(ROUTING_KEY, 'auto');
}

beforeEach(() => {
  localStorage.clear();
  getWeatherSpy.mockClear();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: 'ok' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('nothing dials out with online mode off', () => {
  it('the health probe never runs while the switch is off', async () => {
    onlineOff();
    expect(onlineModeOn()).toBe(false);
    expect(onlineFeaturesAllowed()).toBe(false);

    refreshConnection();
    await new Promise((r) => setTimeout(r, 30));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('control: with the switch on, the probe does run', async () => {
    onlineOn();
    expect(onlineFeaturesAllowed()).toBe(true);

    refreshConnection();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('/api/health');
  });

  it('a card with online mode off shows the cached weather and never fetches', async () => {
    onlineOff();
    localStorage.setItem(
      WEATHER_KEY,
      JSON.stringify({ temp: 21, high: 24, low: 15, code: 1, text: 'Mostly clear', unit: 'C', fetchedAt: new Date(Date.now() - 2 * 3600_000).toISOString() })
    );
    render(
      <HerDayCard
        personaName="Sofey"
        nick=""
        tasks={[]}
        online={false}
        herLine="thinking of you"
        rhythm={loadRhythm()}
        onRhythmChange={() => undefined}
        requestActivity={async () => ({ title: '', body: '' })}
        onSpeak={() => undefined}
        onStopSpeech={() => undefined}
        playingId={null}
        onChatActivity={() => undefined}
        onEarn={() => undefined}
      />
    );
    await new Promise((r) => setTimeout(r, 40));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getWeatherSpy).not.toHaveBeenCalled(); // it did not even ask
    expect(screen.getByText(/21°C/)).toBeTruthy();
    expect(screen.getByText('2 h ago')).toBeTruthy(); // the cache is labelled with its age
    expect(document.querySelector('.animate-spin')).toBeNull(); // and nothing spins
  });

  it('with no cache at all it still does not spin', async () => {
    onlineOff();
    render(
      <HerDayCard
        personaName="Sofey"
        nick=""
        tasks={[]}
        online={false}
        herLine=""
        rhythm={loadRhythm()}
        onRhythmChange={() => undefined}
        requestActivity={async () => ({ title: '', body: '' })}
        onSpeak={() => undefined}
        onStopSpeech={() => undefined}
        playingId={null}
        onChatActivity={() => undefined}
        onEarn={() => undefined}
      />
    );
    await new Promise((r) => setTimeout(r, 40));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getWeatherSpy).not.toHaveBeenCalled();
    expect(document.querySelector('.animate-spin')).toBeNull();
  });

  it('control: with online mode on, a stale cache does trigger the weather call', async () => {
    onlineOn();
    refreshConnection();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled()); // the probe brought us online
    localStorage.setItem(
      WEATHER_KEY,
      JSON.stringify({ temp: 8, high: 9, low: 2, code: 3, text: 'Cloudy', unit: 'C', fetchedAt: new Date(Date.now() - 5 * 3600_000).toISOString() })
    );
    render(
      <HerDayCard
        personaName="Sofey"
        nick=""
        tasks={[]}
        online={true}
        herLine=""
        rhythm={loadRhythm()}
        onRhythmChange={() => undefined}
        requestActivity={async () => ({ title: '', body: '' })}
        onSpeak={() => undefined}
        onStopSpeech={() => undefined}
        playingId={null}
        onChatActivity={() => undefined}
        onEarn={() => undefined}
      />
    );
    await waitFor(() => expect(getWeatherSpy).toHaveBeenCalled());
  });
});

describe('the chat request does not carry contacts or the calendar by default', () => {
  const base = { message: 'hi', history: [{ role: 'user', text: 'hi' }], memory: 'she knows you' };
  const context = {
    calendar: [{ summary: 'Dentist', start: '2026-12-11T09:00:00' }],
    contacts: [{ name: 'Sam', email: 'sam@example.com', phone: '+1 555 0100' }],
  };

  it('is absent when the user has not opted in', () => {
    const payload = buildChatPayload(base, context, false);
    expect('calendarSummary' in payload).toBe(false);
    expect('contactsSummary' in payload).toBe(false);
    expect(JSON.stringify(payload)).not.toContain('sam@example.com');
    expect(JSON.stringify(payload)).not.toContain('Dentist');
    expect(describeChatPayload(payload)).not.toContain('contact names, emails and phones');
  });

  it('is present only when the user turned it on', () => {
    expect(isContextSharingEnabled()).toBe(false);
    const payload = buildChatPayload(base, context, true);
    expect(payload['calendarSummary']).toEqual(context.calendar);
    expect(payload['contactsSummary']).toEqual(context.contacts);
    expect(describeChatPayload(payload)).toContain('contact names, emails and phones');
  });

  it('the toggle is off by default and survives a round trip', () => {
    expect(isContextSharingEnabled()).toBe(false);
    setContextSharingEnabled(true);
    expect(isContextSharingEnabled()).toBe(true);
    setContextSharingEnabled(false);
    expect(isContextSharingEnabled()).toBe(false);
  });
});

describe('the indicator tells the truth about the last request', () => {
  it('records what was sent and describes it', () => {
    expect(lastOnlineRequest()).toBeNull();
    recordOnlineRequest({ kind: 'chat', sent: ['your message (5 chars)', 'her memory of you'] });
    const rec = lastOnlineRequest();
    expect(rec?.kind).toBe('chat');
    expect(rec?.sent).toEqual(['your message (5 chars)', 'her memory of you']);
    expect(describeLastRequest(rec)).toContain('chat');
    expect(describeLastRequest(null)).toBe('Nothing has been sent since this was installed.');
    localStorage.removeItem(LAST_KEY);
    expect(lastOnlineRequest()).toBeNull();
  });
});

describe('an activity with no local model says so plainly', () => {
  it('names the on-device model instead of sending the user to a cloud key', () => {
    const msg = noModelMessage('story');
    expect(msg).toMatch(/on-device model/i);
    expect(msg).not.toMatch(/gemini/i);
    expect(msg).not.toMatch(/online ai/i);
  });
});

describe('weather age label', () => {
  it('describes the cached reading', () => {
    const now = new Date().toISOString();
    expect(weatherAgeLabel(null)).toBe('No reading yet');
    expect(weatherAgeLabel({ temp: 1, high: 2, low: 0, code: 0, text: 'x', unit: 'C', fetchedAt: now })).toBe('Just now');
    expect(
      weatherAgeLabel({ temp: 1, high: 2, low: 0, code: 0, text: 'x', unit: 'C', fetchedAt: new Date(Date.now() - 25 * 60_000).toISOString() })
    ).toBe('25 min ago');
  });
});
