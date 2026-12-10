import React, { useState } from 'react';
import {
  CheckCircle2,
  Globe,
  Loader2,
  Mail,
  MessageCircle,
  Plug,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  loadConnectorSettings,
  maskSecret,
  saveConnectorSettings,
  type WebSearchProvider,
} from '../lib/connectors';
import { searchWeb } from '../lib/webSearch';
import {
  connectGmail,
  disconnectGmail,
  getGmailAddress,
  isGmailConnected,
  listRecentEmails,
  sendEmail,
  type GmailEmail,
} from '../lib/gmail';

interface ConnectorsViewProps {
  online: boolean;
  /** Drops a prepared message into the chat with Sofey. */
  onSendToChat: (text: string) => void;
}

const card =
  'rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3';
const input =
  'w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';
const btn =
  'min-h-[44px] px-4 rounded-xl text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors';
const btnPrimary = `${btn} bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50`;
const btnGhost = `${btn} border border-slate-300 dark:border-slate-700 hover:border-indigo-400`;

/**
 * Connectors tab (stage 7): web search, Gmail, and honest notes for WhatsApp
 * and Facebook. Every secret is entered by the user and stored on-device only.
 */
export const ConnectorsView: React.FC<ConnectorsViewProps> = ({ online, onSendToChat }) => {
  const [settings, setSettings] = useState(loadConnectorSettings);
  const [keyDraft, setKeyDraft] = useState(settings.webSearch.apiKey);
  const [testState, setTestState] = useState<'idle' | 'busy' | 'ok' | 'fail'>('idle');
  const [testNote, setTestNote] = useState('');

  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailError, setGmailError] = useState('');
  const [gmailAddress, setGmailAddress] = useState('');
  const [connected, setConnected] = useState(isGmailConnected());
  const [inbox, setInbox] = useState<GmailEmail[] | null>(null);
  const [compose, setCompose] = useState({ to: '', subject: '', body: '' });
  const [sendState, setSendState] = useState<'idle' | 'busy' | 'sent' | 'fail'>('idle');

  const patch = (p: import('../lib/connectors').ConnectorSettingsPatch) =>
    setSettings(saveConnectorSettings(p));

  const runSearchTest = async () => {
    setTestState('busy');
    setTestNote('');
    const results = await searchWeb('latest technology news', {
      ...settings.webSearch,
      apiKey: keyDraft,
    });
    if (results.length) {
      setTestState('ok');
      setTestNote(`Working - first result: "${results[0]?.title ?? ''}"`);
    } else {
      setTestState('fail');
      setTestNote(
        'No results. Check the key, your connection, and (on the web build) that the provider allows browser calls.'
      );
    }
  };

  const handleConnectGmail = async () => {
    setGmailBusy(true);
    setGmailError('');
    try {
      await connectGmail();
      const addr = await getGmailAddress();
      setGmailAddress(addr);
      setConnected(true);
    } catch (err) {
      setGmailError(err instanceof Error ? err.message : 'Could not connect Gmail.');
      setConnected(false);
    } finally {
      setGmailBusy(false);
    }
  };

  const handleLoadInbox = async () => {
    setGmailBusy(true);
    setGmailError('');
    try {
      setInbox(await listRecentEmails(6));
    } catch (err) {
      setGmailError(err instanceof Error ? err.message : 'Could not read the inbox.');
    } finally {
      setGmailBusy(false);
    }
  };

  const handleSend = async () => {
    if (!compose.to.trim() || !compose.body.trim()) return;
    setSendState('busy');
    try {
      await sendEmail(compose.to.trim(), compose.subject.trim(), compose.body.trim());
      setSendState('sent');
      setCompose({ to: '', subject: '', body: '' });
    } catch {
      setSendState('fail');
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 grid place-items-center">
          <Plug className="w-5 h-5" />
        </span>
        <div>
          <h1 className="text-xl font-bold">Connectors &amp; Search</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Keys and tokens stay on this device and go only to their own service.
          </p>
        </div>
      </div>

      {!online && (
        <p className="text-xs rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900 px-3 py-2">
          You are offline. Connectors need a connection; chat on this phone keeps working without them.
        </p>
      )}

      {/* Web search */}
      <section className={card} aria-label="Web search">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-indigo-500" />
          <h2 className="text-sm font-semibold">Live web search</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          When enabled, Sofey checks the live web before answering online and says when she did.
          You bring your own API key: Tavily (tavily.com, free tier) or Brave Search
          (brave.com/search/api, free tier).
        </p>
        <div className="flex gap-2">
          <select
            className={`${input} w-32`}
            value={settings.webSearch.provider}
            onChange={(e) =>
              patch({ webSearch: { provider: e.target.value as WebSearchProvider } })
            }
          >
            <option value="tavily">Tavily</option>
            <option value="brave">Brave</option>
          </select>
          <input
            type="password"
            className={input}
            placeholder="Paste API key"
            value={keyDraft}
            onChange={(e) => setKeyDraft(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnPrimary}
            onClick={() => patch({ webSearch: { apiKey: keyDraft.trim() } })}
            disabled={!keyDraft.trim()}
          >
            Save key
          </button>
          <button
            type="button"
            className={btnGhost}
            onClick={runSearchTest}
            disabled={!online || !keyDraft.trim() || testState === 'busy'}
          >
            {testState === 'busy' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Test
          </button>
          <label className="ml-auto flex items-center gap-2 text-sm min-h-[44px]">
            <input
              type="checkbox"
              className="w-5 h-5 accent-indigo-600"
              checked={settings.webSearch.enabled}
              onChange={(e) => patch({ webSearch: { enabled: e.target.checked } })}
            />
            Use in chat
          </label>
        </div>
        {settings.webSearch.apiKey && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Saved on this device: {maskSecret(settings.webSearch.apiKey)}
          </p>
        )}
        {testNote && (
          <p
            className={`text-xs ${
              testState === 'ok'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {testNote}
          </p>
        )}
      </section>

      {/* Gmail */}
      <section className={card} aria-label="Gmail">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-indigo-500" />
          <h2 className="text-sm font-semibold">Gmail</h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Sign in with Google to let Sofey read your recent inbox and send emails you ask for.
          This is separate from the Google Calendar sign-in and can be revoked any time.
        </p>
        {!connected ? (
          <button
            type="button"
            className={btnPrimary}
            onClick={handleConnectGmail}
            disabled={!online || gmailBusy}
          >
            {gmailBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            Connect Gmail
          </button>
        ) : (
          <div className="space-y-3">
            <p className="text-xs flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Connected{gmailAddress ? ` as ${gmailAddress}` : ''}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} onClick={handleLoadInbox} disabled={gmailBusy}>
                {gmailBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                Show recent inbox
              </button>
              <button
                type="button"
                className={btnGhost}
                onClick={() => {
                  disconnectGmail();
                  setConnected(false);
                  setInbox(null);
                  setGmailAddress('');
                }}
              >
                Disconnect
              </button>
            </div>

            {inbox && (
              <div className="space-y-2">
                {inbox.length === 0 && <p className="text-xs text-slate-500">Inbox is empty.</p>}
                {inbox.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3"
                  >
                    <p className="text-xs font-semibold truncate">{m.subject}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {m.from}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
                      {m.snippet}
                    </p>
                  </div>
                ))}
                <button
                  type="button"
                  className={btnPrimary}
                  onClick={() =>
                    onSendToChat(
                      `Here are my latest inbox subjects and previews. Summarize them and tell me what needs my attention:\n${inbox
                        .map((m) => `- From: ${m.from}\n  Subject: ${m.subject}\n  Preview: ${m.snippet}`)
                        .join('\n')}`
                    )
                  }
                >
                  Ask Sofey to summarize my inbox
                </button>
              </div>
            )}

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
              <p className="text-xs font-semibold">Send an email</p>
              <input
                type="email"
                className={input}
                placeholder="To (email address)"
                value={compose.to}
                onChange={(e) => setCompose((c) => ({ ...c, to: e.target.value }))}
              />
              <input
                type="text"
                className={input}
                placeholder="Subject"
                value={compose.subject}
                onChange={(e) => setCompose((c) => ({ ...c, subject: e.target.value }))}
              />
              <textarea
                className={`${input} min-h-[88px]`}
                placeholder="Message"
                value={compose.body}
                onChange={(e) => setCompose((c) => ({ ...c, body: e.target.value }))}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  onClick={handleSend}
                  disabled={!compose.to.trim() || !compose.body.trim() || sendState === 'busy'}
                >
                  {sendState === 'busy' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Send
                </button>
                {sendState === 'sent' && (
                  <span className="text-xs text-emerald-600 dark:text-emerald-400">Sent.</span>
                )}
                {sendState === 'fail' && (
                  <span className="text-xs text-rose-600 dark:text-rose-400">
                    Sending failed. Check the address and try again.
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
        {gmailError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{gmailError}</p>
        )}
      </section>

      {/* On this phone - local connectors status (stage 8) */}
      <section className={card} aria-label="On this phone">
        <h2 className="text-sm font-semibold">On this phone</h2>
        <div className="grid grid-cols-2 gap-2">
          {[
            { name: 'Reminders & Alarms', note: 'Active - local notifications', ok: true },
            { name: 'Notifications', note: 'Active - on-device', ok: true },
            { name: 'Google Calendar', note: 'In the Google Sync tab', ok: true },
            { name: 'Live Web Search', note: 'Above - your own API key', ok: true },
            { name: 'Local PDFs', note: 'Not built yet', ok: false },
            { name: 'Wear OS Watch', note: 'Not possible yet - no watch app', ok: false },
          ].map((c) => (
            <div
              key={c.name}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3"
            >
              <p className="text-xs font-semibold flex items-center gap-1.5">
                <span
                  className={`w-2 h-2 rounded-full ${
                    c.ok ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                  }`}
                />
                {c.name}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{c.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Autonomy - honest default */}
      <section className={card} aria-label="Autonomy">
        <h2 className="text-sm font-semibold">Autonomy</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-200">Ask First</span> is
          always on: Sofey prepares drafts, replies and actions, and you approve before anything
          is sent or done as you. She never auto-replies to your contacts on her own.
        </p>
      </section>

      {/* WhatsApp - honest limits */}
      <section className={card} aria-label="WhatsApp">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-slate-400" />
          <h2 className="text-sm font-semibold">WhatsApp</h2>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
            Not available for personal accounts
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Meta offers an official WhatsApp API only for business numbers (WhatsApp Business
          Cloud API), after creating a Meta app and passing review. Personal WhatsApp accounts
          have no official API, and unofficial libraries can get the number permanently banned,
          so Sofey does not use them. If you ever get a business API number, this card can be
          wired to it.
        </p>
      </section>

      {/* Facebook / Messenger - honest limits */}
      <section className={card} aria-label="Facebook">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-slate-400" />
          <h2 className="text-sm font-semibold">Facebook &amp; Messenger</h2>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
            Business pages only
          </span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Meta's Messenger API works only for business Pages, with a reviewed Meta app.
          Automating a personal Facebook profile is against Meta's terms, so this stays off.
        </p>
      </section>
    </div>
  );
};
