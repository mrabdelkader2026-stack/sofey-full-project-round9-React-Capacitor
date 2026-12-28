import React, { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { applyBackup, exportBackup, parseBackup } from '../lib/backup';

/**
 * Settings: Back up / Restore. One JSON file with chats, memory, settings,
 * theme and voice settings. Provider keys are excluded by default.
 */
export const BackupCard: React.FC = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [includeProviderKeys, setIncludeProviderKeys] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const doBackup = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await exportBackup(includeProviderKeys);
      setNote({ kind: 'ok', text: `Backup ready: ${r.fileName} (${r.summary.keys} items, ${r.summary.messages} chat messages). Keep it somewhere private.` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setNote({ kind: 'err', text: /cancel/i.test(msg) ? 'Backup cancelled.' : `Backup failed: ${msg}` });
    } finally {
      setIncludeProviderKeys(false);
      setBusy(false);
    }
  };

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNote(null);
    try {
      const backup = parseBackup(await file.text());
      const when = backup.createdAt ? new Date(backup.createdAt).toLocaleString() : 'unknown date';
      const ok = window.confirm(
        `Restore this backup (${Object.keys(backup.settings).length} settings, ${Object.keys(backup.history).length} history entries, saved ${when})?\n\nIt replaces the matching chats, memory and settings on this phone. ${backup.includesProviderKeys ? 'This file contains provider keys. Restoring it will replace the saved online providers and their keys.' : 'Provider keys are not touched.'} Sign-in tokens and downloaded models are not touched. The app restarts after restoring.`,
      );
      if (!ok) return;
      applyBackup(backup);
      setNote({ kind: 'ok', text: 'Restored. Restarting...' });
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      setNote({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const btn = 'min-h-[48px] flex-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60';

  return (
    <section aria-label="Back up and restore" className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-fuchsia-500 mb-2">Back up and restore</h3>
      <div className="flex gap-2">
        <button type="button" className={btn} onClick={() => void doBackup()} disabled={busy}>
          <Download className="w-4 h-4" /> Back up
        </button>
        <button type="button" className={btn} onClick={() => fileRef.current?.click()} disabled={busy}>
          <Upload className="w-4 h-4" /> Restore
        </button>
      </div>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void onPick(e)} />
      <p className="text-xs text-slate-500 dark:text-slate-400">
        One file, two sections: your settings, and Sofey's history (chats, memory, notes, tasks). Export data in the AI settings writes the same file, so either one restores. They never include sign-in tokens, web search keys, downloaded models, or custom avatar media.
      </p>
      <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
        <input type="checkbox" checked={includeProviderKeys} disabled={busy} onChange={(e) => setIncludeProviderKeys(e.target.checked)} />
        <span>
          <span className="block font-semibold">Include AI provider keys in this backup</span>
          <span className="block">These keys are not encrypted. Anyone with the file can use them. Save it privately and do not share it.</span>
        </span>
      </label>
      {note && (
        <p role="status" className={`text-xs ${note.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {note.text}
        </p>
      )}
    </section>
  );
};
