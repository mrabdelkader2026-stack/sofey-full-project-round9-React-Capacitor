// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Plus, Trash2, XCircle } from 'lucide-react';
import {
  PRESETS,
  addProvider,
  defaultLabel,
  listProviders,
  moveProvider,
  onProviderChange,
  presetFor,
  removeProvider,
  updateProvider,
  type ProviderEntry,
  type ProviderKind,
} from '../lib/aiProvider';
import { hasServer, isDirectMode } from '../lib/backend';
import { onlineModeOn, refreshConnection } from '../lib/connectivity';
import { ONLINE_FALLBACK_EVENT, isOnlineFallbackEnabled, quotaLine, setOnlineFallbackEnabled } from '../lib/onlineBudget';
import {
  ONLINE_PAYLOAD_EVENT,
  describeLastRequest,
  isContextSharingEnabled,
  lastOnlineRequest,
  setContextSharingEnabled,
} from '../lib/onlinePayload';

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';
const row = 'rounded-xl border border-slate-200 dark:border-slate-700 p-3 min-w-0';
const input = 'w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm';
const mask = (key: string) => (key.length <= 10 ? key : `${key.slice(0, 5)}...${key.slice(-4)}`);

/**
 * Lets him connect his own AI providers. Nothing is built in: the list starts
 * empty, he adds each provider with its own key, and Sofey tries them top to
 * bottom so one provider's limit never stops the conversation.
 */
export const GeminiKeyCard: React.FC = () => {
  const [providers, setProviders] = useState<ProviderEntry[]>(() => listProviders());
  const [onlineFallback, setOnlineFallback] = useState(isOnlineFallbackEnabled());
  const [shareContext, setShareContext] = useState(isContextSharingEnabled());
  const [lastSent, setLastSent] = useState(() => lastOnlineRequest());
  const [modeOn, setModeOn] = useState(() => onlineModeOn());
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<ProviderKind>('google');
  const [label, setLabel] = useState('');
  const [draft, setDraft] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [show, setShow] = useState(false);
  const [editingModel, setEditingModel] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState('');
  const [status, setStatus] = useState<{ kind: 'idle' | 'testing' | 'ok' | 'error'; text?: string }>({ kind: 'idle' });

  useEffect(() => onProviderChange(() => setProviders(listProviders())), []);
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

  const pickKind = (k: ProviderKind) => {
    setKind(k);
    const preset = presetFor(k);
    setBaseUrl(preset.baseUrl);
    setModel(preset.model);
    setLabel('');
  };

  const test = async (entry: { kind: ProviderKind; key: string; baseUrl: string; model: string }) => {
    setStatus({ kind: 'testing' });
    if (entry.kind !== 'google') {
      const base = (entry.baseUrl || '').replace(/\/$/, '');
      try {
        const res = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${entry.key}` },
          body: JSON.stringify({ model: entry.model, messages: [{ role: 'user', content: 'Reply with the single word OK.' }], max_tokens: 8 }),
        });
        if (res.ok) return true;
        let detail = '';
        try {
          const err = await res.json();
          detail = String(err?.error?.message || '');
        } catch {
          detail = '';
        }
        const d = detail.toLowerCase();
        setStatus({
          kind: 'error',
          text:
            res.status === 401 || res.status === 403
              ? `${defaultLabel(entry.kind)} did not accept this key. Copy it again from the provider's dashboard.`
              : res.status === 404 || /model/.test(d)
                ? `${defaultLabel(entry.kind)} does not have this model. Put its exact id in the Model field. ${detail}`.trim()
                : res.status === 429
                  ? `${defaultLabel(entry.kind)} is rate-limited right now. The key is saved; it will work again shortly.`
                  : `${defaultLabel(entry.kind)} answered HTTP ${res.status}. ${detail.slice(0, 160)}`,
        });
        return false;
      } catch {
        setStatus({
          kind: 'error',
          text: /region|country|forbidden/i.test('') ? '' : 'No internet connection, or this provider refuses your region. The key is saved; turn on a VPN and press Test.',
        });
        return null;
      }
    }
    try {
      const { makeAIClient, parseGeminiError } = await import('../lib/claraCore');
      const ai = makeAIClient(entry.key);
      try {
        await ai.models.generateContent({ model: entry.model || 'gemini-3.1-flash-lite', contents: 'Reply with the single word OK.' });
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
          text:
            parsed.status === 403 || parsed.status === 400
              ? 'Google did not accept this key. Check that you copied all of it (AI Studio keys start with AIza or AQ.).'
              : parsed.message,
        });
        return false;
      }
    } catch {
      setStatus({ kind: 'error', text: 'Could not test the key.' });
      return false;
    }
  };

  const resetForm = () => {
    setDraft('');
    setLabel('');
    setKind('google');
    setBaseUrl('');
    setModel('');
    setShow(false);
  };

  const save = async () => {
    const key = draft.trim();
    if (!key) return;
    const entry = {
      kind,
      key,
      baseUrl: kind === 'google' ? '' : baseUrl.trim() || presetFor(kind).baseUrl,
      model: model.trim() || presetFor(kind).model,
      label: label.trim() || defaultLabel(kind),
    };
    // Save first, then test: a key that fails the check is still kept so he can
    // fix or replace it instead of losing what he pasted.
    addProvider(entry);
    setProviders(listProviders());
    setAdding(false);
    resetForm();
    refreshConnection();
    const ok = await test(entry);
    if (ok === false) {
      setStatus({ kind: 'error', text: 'Added, but it did not work yet. Fix the model or key below and press Test.' });
      return;
    }
    if (ok) setStatus({ kind: 'ok', text: 'Added and working.' });
  };

  const retest = async (entry: ProviderEntry) => {
    const ok = await test(entry);
    if (ok) setStatus({ kind: 'ok', text: `${entry.label} works.` });
  };

  const usingServer = hasServer() && !isDirectMode() && providers.length === 0;
  const list = providers;

  return (
    <section className={card} aria-labelledby="gk-h">
      <h3 id="gk-h" className="font-display font-semibold flex items-center gap-2 text-slate-900 dark:text-slate-100">
        <KeyRound className="w-5 h-5 text-indigo-500" /> Online AI providers
      </h3>

      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Add your own providers. Sofey tries them from top to bottom and moves to the next one when a provider is rate-limited or fails.
      </p>

      {list.length === 0 ? (
        <div className={`mt-3 ${row} border-dashed text-center py-5`}>
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">No provider added yet</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tap Add provider and paste a key from Google AI Studio, Groq, OpenAI, OpenRouter, Together, Qwen, Z.ai, or any OpenAI-compatible service. Without a provider, online features stay off.
          </p>
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {list.map((entry, i) => (
            <li key={entry.id} className={`${row} space-y-2`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium truncate">{entry.label}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400 font-mono truncate">{mask(entry.key)}</span>
                </span>
                <button type="button" onClick={() => void retest(entry)} className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                  Test
                </button>
                <button
                  type="button"
                  aria-label={`Move ${entry.label} up`}
                  disabled={i === 0}
                  onClick={() => moveProvider(entry.id, -1)}
                  className="w-9 h-9 grid place-items-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${entry.label} down`}
                  disabled={i === list.length - 1}
                  onClick={() => moveProvider(entry.id, 1)}
                  className="w-9 h-9 grid place-items-center rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${entry.label}`}
                  onClick={() => {
                    removeProvider(entry.id);
                    refreshConnection();
                    setStatus({ kind: 'idle' });
                  }}
                  className="w-9 h-9 grid place-items-center rounded-lg text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-mono truncate">{entry.kind === 'google' ? entry.model : `${entry.model}`}</span>
                {editingModel === entry.id ? (
                  <span className="flex items-center gap-1">
                    <input
                      value={modelDraft}
                      onChange={(e) => setModelDraft(e.target.value)}
                      aria-label="Model id"
                      className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        updateProvider(entry.id, { model: modelDraft.trim() || entry.model });
                        setEditingModel(null);
                      }}
                      className="min-h-[32px] px-2 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 text-[11px]"
                    >
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingModel(null)} className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px]">
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingModel(entry.id);
                      setModelDraft(entry.model);
                    }}
                    className="underline"
                  >
                    change model
                  </button>
                )}
                <span aria-hidden="true">·</span>
                <span>{quotaLine(entry.kind)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <div className={`mt-3 ${row} space-y-2`}>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-xl bg-slate-100 dark:bg-slate-950 p-1" role="group" aria-label="Provider type">
            {PRESETS.map((p) => (
              <button
                key={p.kind}
                type="button"
                aria-pressed={kind === p.kind}
                onClick={() => pickKind(p.kind)}
                className={`min-h-[40px] rounded-lg text-[11px] font-semibold px-2 ${kind === p.kind ? 'bg-amber-500 text-[#2a1707]' : 'text-slate-600 dark:text-slate-300'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={defaultLabel(kind)} aria-label="Provider name" className={input} />
          <div className="relative">
            <input
              type={show ? 'text' : 'password'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={kind === 'groq' ? 'gsk_...' : kind === 'google' ? 'AIza... or AQ...' : 'your API key'}
              autoComplete="off"
              spellCheck={false}
              aria-label="API key"
              className={`${input} pr-11 font-mono`}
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
          {kind !== 'google' && (
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.example.com/v1" aria-label="Base URL" className={`${input} font-mono`} />
          )}
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={kind === 'google' ? 'gemini-3.1-flash-lite' : 'model id'} aria-label="Model" className={`${input} font-mono`} />
          {presetFor(kind).keysUrl && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Get a key at{' '}
              <a href={presetFor(kind).keysUrl} target="_blank" rel="noreferrer" className="text-indigo-600 dark:text-indigo-400 underline">
                {presetFor(kind).keysUrl.replace(/^https?:\/\//, '')}
              </a>
              . The key stays on this phone.
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={!draft.trim() || status.kind === 'testing'}
              className="min-h-[44px] flex-1 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              {status.kind === 'testing' && <Loader2 className="w-4 h-4 animate-spin" />} Save and test
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                resetForm();
                setStatus({ kind: 'idle' });
              }}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="mt-3 min-h-[44px] w-full px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-sm font-medium inline-flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" /> Add provider
        </button>
      )}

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
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            Off by default. When enabled, Sofey may send a chat request online only if the local AI is not loaded. Each provider's own free-plan limit applies: Sofey counts what it sends and stops at that provider's published cap, and when a provider answers with a rate limit it steps to the next one and waits out the window.
          </span>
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

      {status.kind === 'ok' && (
        <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-400 flex items-start gap-1.5">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> {status.text}
        </p>
      )}
      {status.kind === 'error' && (
        <p className="mt-2 text-sm text-rose-700 dark:text-rose-400 flex items-start gap-1.5">
          <XCircle className="w-4 h-4 mt-0.5 shrink-0" /> {status.text}
        </p>
      )}
      {usingServer && <p className="mt-2 text-xs text-slate-500">This build already uses a Sofey server; a key here would only be needed without it.</p>}
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
        Each key stays on this phone and is sent only to its own provider. Remove a key here if you lend or sell the phone. Voice, books and live calls still need a Google Gemini key.
      </p>
    </section>
  );
};
