// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Trash2, XCircle } from 'lucide-react';
import { getGeminiKey, maskKey, onGeminiKeyChange, setGeminiKey } from '../lib/geminiKey';
import {
  GROQ_BASE_URL,
  GROQ_MODEL,
  getGroqKey,
  getOnlineProvider,
  onProviderChange,
  providerLabel,
  setGroqKey,
  setOnlineProvider,
  type OnlineProvider,
} from '../lib/aiProvider';
import { hasServer, isDirectMode } from '../lib/backend';
import { onlineModeOn, refreshConnection } from '../lib/connectivity';
import { ONLINE_FALLBACK_EVENT, isOnlineFallbackEnabled, setOnlineFallbackEnabled } from '../lib/onlineBudget';
import {
  ONLINE_PAYLOAD_EVENT,
  describeLastRequest,
  isContextSharingEnabled,
  lastOnlineRequest,
  setContextSharingEnabled,
} from '../lib/onlinePayload';

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';

/** Lets the user run Sofey's online AI with their own Gemini key, with no server. */
export const GeminiKeyCard: React.FC = () => {
  const [saved, setSaved] = useState(getGeminiKey());
  const [provider, setProvider] = useState<OnlineProvider>(getOnlineProvider());
  const [groqSaved, setGroqSaved] = useState(getGroqKey());
  const [onlineFallback, setOnlineFallback] = useState(isOnlineFallbackEnabled());
  const [shareContext, setShareContext] = useState(isContextSharingEnabled());
  const [lastSent, setLastSent] = useState(() => lastOnlineRequest());
  const [modeOn, setModeOn] = useState(() => onlineModeOn());
  const [draft, setDraft] = useState('');
  const [show, setShow] = useState(false);
  const [status, setStatus] = useState<{ kind: 'idle' | 'testing' | 'ok' | 'error'; text?: string }>({ kind: 'idle' });

  useEffect(() => onGeminiKeyChange(() => setSaved(getGeminiKey())), []);
  useEffect(
    () =>
      onProviderChange(() => {
        setProvider(getOnlineProvider());
        setGroqSaved(getGroqKey());
      }),
    []
  );
  // One place that tells the truth about what leaves the phone, kept in sync with the two
  // switches and with the record every online request writes.
  useEffect(() => {
    const refresh = () => {
      setModeOn(onlineModeOn());
      setShareContext(isContextSharingEnabled());
      setLastSent(lastOnlineRequest());
    };
    refresh();
    window.addEventListener(ONLINE_FALLBACK_EVENT, refresh);
    window.addEventListener(ONLINE_PAYLOAD_EVENT, refresh);
    return () => {
      window.removeEventListener(ONLINE_FALLBACK_EVENT, refresh);
      window.removeEventListener(ONLINE_PAYLOAD_EVENT, refresh);
    };
  }, []);

  const test = async (key: string) => {
    setStatus({ kind: 'testing' });
    if (provider === 'groq') {
      try {
        const res = await fetch(`${GROQ_BASE_URL}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify({ model: GROQ_MODEL, messages: [{ role: 'user', content: 'Reply with the single word OK.' }], max_tokens: 8 }),
        });
        if (res.ok) return true;
        const text = await res.text().catch(() => '');
        setStatus({
          kind: 'error',
          text:
            res.status === 401 || res.status === 403
              ? 'Groq did not accept this key. Check that you copied all of it (it starts with gsk_).'
              : `Groq answered HTTP ${res.status}. ${text.slice(0, 160)}`,
        });
        return false;
      } catch {
        setStatus({ kind: 'error', text: 'No internet connection. The key is saved; it will be used when you are online.' });
        return null;
      }
    }
    try {
      const { makeAIClient, parseGeminiError } = await import('../lib/claraCore');
      const ai = makeAIClient(key);
      try {
        await ai.models.generateContent({ model: 'gemini-3.1-flash-lite', contents: 'Reply with the single word OK.' });
        return true;
      } catch (err) {
        const msg = String((err as Error)?.message || '');
        if (/failed to fetch|network|load failed/i.test(msg)) {
          setStatus({ kind: 'error', text: 'No internet connection. The key is saved; it will be used when you are online.' });
          return null;
        }
        const parsed = parseGeminiError(err);
        setStatus({
          kind: 'error',
          text: parsed.status === 403 || parsed.status === 400
            ? 'Google did not accept this key. Check that you copied all of it (AI Studio keys start with AIza or AQ.) and try again.'
            : parsed.message,
        });
        return false;
      }
    } catch {
      setStatus({ kind: 'error', text: 'Could not test the key.' });
      return false;
    }
  };

  const save = async () => {
    const key = draft.trim();
    if (!key) return;
    // Save first, then test: a key that fails the check is still kept so he can
    // fix or replace it instead of losing what he pasted.
    const ok = await test(key);
    if (provider === 'groq') setGroqKey(key);
    else setGeminiKey(key);
    setDraft('');
    refreshConnection();
    if (ok === false) {
      setStatus({
        kind: 'error',
        text: 'Saved, but it did not work yet. Fix or replace it below and press Test.',
      });
      return;
    }
    if (ok) {
      setStatus({
        kind: 'ok',
        text:
          provider === 'groq'
            ? 'Connected. Text chat now runs on Groq; voices, books and live calls still need a Google key.'
            : 'Connected. Chat, voices, activities, books and live calls now use Gemini.',
      });
    }
  };

  const remove = () => {
    if (provider === 'groq') setGroqKey('');
    else setGeminiKey('');
    refreshConnection();
    setStatus({ kind: 'idle' });
  };

  const activeKey = provider === 'groq' ? groqSaved : saved;

  const usingServer = hasServer() && !isDirectMode() && !saved;

  return (
    <section className={card} aria-labelledby="gk-h">
      <h3 id="gk-h" className="font-display font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
        <KeyRound className="w-5 h-5 text-indigo-500" /> Online AI (your API key)
      </h3>

      <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-950 p-1" role="group" aria-label="Online provider">
        {(['google', 'groq'] as OnlineProvider[]).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={provider === p}
            onClick={() => {
              setOnlineProvider(p);
              setStatus({ kind: 'idle' });
              setDraft('');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-semibold ${provider === p ? 'bg-amber-500 text-[#2a1707]' : 'text-slate-600 dark:text-slate-300'}`}
          >
            {p === 'google' ? 'Google Gemini' : 'Groq'}
          </button>
        ))}
      </div>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        {provider === 'groq'
          ? 'Paste your own Groq API key and Sofey talks to Groq straight from this phone. No server needed. Get a free key at '
          : 'Paste your own Gemini API key and Sofey talks to Gemini straight from this phone. No server needed. Get a free key at '}{' '}
        <a
          href={provider === 'groq' ? 'https://console.groq.com/keys' : 'https://aistudio.google.com/apikey'}
          target="_blank"
          rel="noreferrer"
          className="text-indigo-600 dark:text-indigo-400 underline"
        >
          {provider === 'groq' ? 'console.groq.com/keys' : 'aistudio.google.com/apikey'}
        </a>
        .
      </p>

      <label className="mt-3 flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={onlineFallback}
          onChange={(e) => {
            const enabled = e.target.checked;
            setOnlineFallback(enabled);
            setOnlineFallbackEnabled(enabled);
          }}
          className="mt-1 h-4 w-4 accent-indigo-600"
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium">Allow online AI fallback</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">Off by default. When enabled, Sofey may send a chat request online only if the local AI is not loaded. The device guard allows up to 8 requests per day, at least 30 seconds apart; this is a request limit, not a token quota.</span>
        </span>
      </label>

      <label className="mt-3 flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3 cursor-pointer">
        <input
          type="checkbox"
          checked={shareContext}
          onChange={(e) => {
            const enabled = e.target.checked;
            setShareContext(enabled);
            setContextSharingEnabled(enabled);
          }}
          className="mt-1 h-4 w-4 accent-indigo-600"
        />
        <span className="min-w-0">
          <span className="block text-sm font-medium">Include calendar and contacts in online requests</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">Off by default, and only matters when online mode is on. When enabled, an online chat request also carries your calendar event titles and times (up to 15) and contact names, email addresses and phone numbers (up to 50). Off means they are never sent.</span>
        </span>
      </label>

      <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3" aria-live="polite">
        <p className="text-sm font-medium">What leaves this phone</p>
        <ul className="mt-1 space-y-0.5 text-xs text-slate-600 dark:text-slate-300">
          <li>Online mode: <strong>{modeOn ? 'on' : 'off'}</strong>{modeOn ? '' : ' - nothing is sent unless you turn it on or tap a feature that needs it'}</li>
          <li>Calendar and contacts in chat requests: <strong>{shareContext ? 'on' : 'off'}</strong></li>
          <li>Last request: {describeLastRequest(lastSent)}</li>
        </ul>
      </div>

      {activeKey ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 text-xs font-medium">
            <CheckCircle2 className="w-4 h-4" /> Key saved: {maskKey(activeKey)}
          </span>
          <button
            type="button"
            onClick={() => void test(activeKey).then((ok) => ok && setStatus({ kind: 'ok', text: 'The key works.' }))}
            className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
          >
            Test
          </button>
          <button type="button" onClick={remove} className="min-h-[40px] px-3 rounded-xl text-sm text-rose-600 inline-flex items-center gap-1">
            <Trash2 className="w-4 h-4" /> Remove
          </button>
        </div>
      ) : (
        <form
          className="mt-3 flex flex-col sm:flex-row gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="relative flex-1 min-w-0">
            <input
              type={show ? 'text' : 'password'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={provider === 'groq' ? 'gsk_...' : 'AIza... or AQ...'}
              autoComplete="off"
              spellCheck={false}
              aria-label={provider === 'groq' ? 'Groq API key' : 'Gemini API key'}
              className="w-full min-h-[44px] pl-3 pr-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono"
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? 'Hide key' : 'Show key'}
              className="absolute right-1 top-1 w-9 h-9 grid place-items-center text-slate-500"
            >
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={!draft.trim() || status.kind === 'testing'}
            className="min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            {status.kind === 'testing' && <Loader2 className="w-4 h-4 animate-spin" />} Save and test
          </button>
        </form>
      )}

      {status.kind === 'ok' && <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400">{status.text}</p>}
      {status.kind === 'error' && (
        <p className="mt-2 text-sm text-rose-700 dark:text-rose-400 flex items-start gap-1.5">
          <XCircle className="w-4 h-4 mt-0.5 shrink-0" /> {status.text}
        </p>
      )}
      {usingServer && <p className="mt-2 text-xs text-slate-500">This build already uses a Sofey server; a key here would only be needed without it.</p>}
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        {provider === 'groq'
          ? 'The key stays on this phone and is sent only to Groq. Groq runs text chat only: voices, books, transcription and live calls still need a Google Gemini key.'
          : 'The key stays on this phone and is sent only to Google. Use pay-as-you-go limits or a budget alert in Google AI Studio, and remove the key here if you lend or sell the phone.'}
      </p>
    </section>
  );
};
