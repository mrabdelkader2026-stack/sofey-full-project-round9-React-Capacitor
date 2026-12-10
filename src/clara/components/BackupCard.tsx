import React, { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { applyBackup, exportBackup, parseBackup } from '../lib/backup';

/**
 * Settings: Back up / Restore. One JSON file with chats, memory, settings,
 * theme and voice settings. Secrets and model files are not in it.
 */
export const BackupCard: React.FC = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const doBackup = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await exportBackup();
      setNote({ kind: 'ok', text: `Backup ready: ${r.fileName} (${r.summary.keys} items, ${r.summary.messages} chat messages). Save it somewhere safe, like Drive.` });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setNote({ kind: 'err', text: /cancel/i.test(msg) ? 'Backup cancelled.' : `Backup failed: ${msg}` });
    } finally {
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
        `Restore this backup (${Object.keys(backup.items).length} items, saved ${when})?\n\nIt replaces the matching chats, memory and settings on this phone. Keys, tokens and downloaded models are not touched. The app restarts after restoring.`,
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
        One file with chats, memory, settings, theme and voice settings. Not included: API keys and sign-in tokens (enter them again), downloaded models, a custom avatar photo.
      </p>
      {note && (
        <p role="status" className={`text-xs ${note.kind === 'ok' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
          {note.text}
        </p>
      )}
    </section>
  );
};
