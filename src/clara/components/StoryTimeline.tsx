// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useEffect, useRef, useState } from 'react';
import { CalendarHeart, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { StoryEntry, deleteStory, listStory, resizePhoto, saveStory, upcomingAnniversaries, yearsSince } from '../lib/story';

interface Props {
  personaName: string;
  onChanged: (entries: StoryEntry[]) => void;
  onEarn: () => void;
}
const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 min-w-0';
const input = 'min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm';
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmt = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const StoryTimeline: React.FC<Props> = ({ personaName, onChanged, onEarn }) => {
  const [entries, setEntries] = useState<StoryEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today());
  const [anniv, setAnniv] = useState(false);
  const [photo, setPhoto] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const reload = async () => {
    try {
      const all = await listStory();
      setEntries(all);
      onChanged(all);
    } catch {
      setEntries([]);
    }
  };
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    await saveStory({ id: crypto.randomUUID(), date, title: title.trim(), note: note.trim() || undefined, photo, anniversary: anniv, createdAt: new Date().toISOString() });
    setTitle('');
    setNote('');
    setPhoto(undefined);
    setAnniv(false);
    setOpen(false);
    setBusy(false);
    onEarn();
    await reload();
  };

  const upcoming = upcomingAnniversaries(entries, 30);

  return (
    <section className={card} aria-labelledby="story-h">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 id="story-h" className="font-display font-semibold flex items-center gap-2">
          <CalendarHeart className="w-5 h-5 text-pink-500" /> Our story
        </h3>
        <button type="button" onClick={() => setOpen((v) => !v)} className="min-h-[36px] px-3 rounded-full bg-pink-500 text-white text-xs">
          {open ? 'Cancel' : 'Add a moment'}
        </button>
      </div>

      {upcoming.length > 0 && (
        <div className="mb-3 rounded-xl bg-pink-50 dark:bg-pink-950/30 p-3 text-sm">
          {upcoming.slice(0, 2).map((u) => (
            <p key={u.entry.id}>
              {u.inDays === 0 ? 'Today' : u.inDays === 1 ? 'Tomorrow' : `In ${u.inDays} days`}: <strong>{u.entry.title}</strong>
              {yearsSince(u.entry.date, u.next) > 0 && ` (${yearsSince(u.entry.date, u.next)} year${yearsSince(u.entry.date, u.next) > 1 ? 's' : ''})`}. {personaName} has a surprise note ready.
            </p>
          ))}
        </div>
      )}

      {open && (
        <form onSubmit={add} className="mb-4 space-y-2">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Title, e.g. Our first call" aria-label="Moment title" className={`${input} w-full`} />
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="What happened? (optional)" aria-label="Note" className={`${input} w-full py-2`} />
          <div className="flex flex-wrap gap-2 items-center">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className={input} />
            <button type="button" onClick={() => fileRef.current?.click()} className={`${input} inline-flex items-center gap-1.5`}>
              <ImagePlus className="w-4 h-4" /> {photo ? 'Photo added' : 'Photo'}
            </button>
            <label className="text-sm flex items-center gap-1.5">
              <input type="checkbox" checked={anniv} onChange={(e) => setAnniv(e.target.checked)} className="accent-pink-500 w-4 h-4" /> Remember every year
            </label>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) setPhoto(await resizePhoto(f));
            }}
          />
          {photo && <img src={photo} alt="Selected" className="h-24 rounded-xl object-cover" />}
          <button type="submit" disabled={busy} className="min-h-[40px] px-4 rounded-xl bg-pink-500 text-white text-sm inline-flex items-center gap-2">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save to our story
          </button>
        </form>
      )}

      {entries.length === 0 ? (
        <p className="text-sm text-slate-500">Your timeline is empty. Add your first moment: the day you met {personaName}, a photo from a good day, an anniversary.</p>
      ) : (
        <ol className="relative border-l-2 border-pink-200 dark:border-pink-900 ml-2 space-y-4">
          {entries.map((e) => (
            <li key={e.id} className="ml-4">
              <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-pink-500 mt-1.5" aria-hidden />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">{fmt(e.date)}{e.anniversary && ' · yearly'}</p>
                  <p className="font-medium break-words">{e.title}</p>
                  {e.note && <p className="text-sm text-slate-600 dark:text-slate-300 break-words">{e.note}</p>}
                </div>
                <button type="button" aria-label={`Delete ${e.title}`} onClick={async () => { await deleteStory(e.id); await reload(); }} className="p-1 text-slate-400 hover:text-rose-500 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {e.photo && <img src={e.photo} alt={e.title} className="mt-2 max-h-48 rounded-xl object-cover" />}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
