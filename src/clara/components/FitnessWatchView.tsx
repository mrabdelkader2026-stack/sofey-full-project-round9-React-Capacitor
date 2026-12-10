// @ts-nocheck -- ported verbatim from the original Clara app
import { apiUrl, authFetch } from '../lib/backend';
import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bluetooth,
  Check,
  Copy,
  Flame,
  Footprints,
  HeartPulse,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Watch,
} from 'lucide-react';
import { ActivityEntry, FitnessGoals } from '../types';

interface FitnessWatchViewProps {
  entries: ActivityEntry[];
  goals: FitnessGoals;
  onAddEntry: (entry: Omit<ActivityEntry, 'id' | 'createdAt'>) => void;
  onImportEntries: (entries: Array<Omit<ActivityEntry, 'id' | 'createdAt'>>) => void;
  onDeleteEntry: (id: string) => void;
  onSyncBridge: () => Promise<number>;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function parseGpxText(xmlText: string): Omit<ActivityEntry, 'id' | 'createdAt'> | null {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const pts = Array.from(doc.querySelectorAll('trkpt'));
  if (pts.length < 2) return null;

  let distanceKm = 0;
  let firstTime: number | null = null;
  let lastTime: number | null = null;

  for (let i = 0; i < pts.length; i++) {
    const lat = Number(pts[i].getAttribute('lat'));
    const lon = Number(pts[i].getAttribute('lon'));
    const timeText = pts[i].querySelector('time')?.textContent;
    if (timeText) {
      const ts = Date.parse(timeText);
      if (!Number.isNaN(ts)) {
        if (firstTime === null) firstTime = ts;
        lastTime = ts;
      }
    }
    if (i > 0) {
      const prevLat = Number(pts[i - 1].getAttribute('lat'));
      const prevLon = Number(pts[i - 1].getAttribute('lon'));
      if (!Number.isNaN(lat) && !Number.isNaN(lon) && !Number.isNaN(prevLat) && !Number.isNaN(prevLon)) {
        distanceKm += haversineKm(prevLat, prevLon, lat, lon);
      }
    }
  }

  const durationMinutes =
    firstTime !== null && lastTime !== null && lastTime > firstTime
      ? Math.max(1, Math.round((lastTime - firstTime) / 60000))
      : undefined;
  const date =
    firstTime !== null
      ? new Date(firstTime).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10);
  const name = doc.querySelector('trk > name')?.textContent?.trim() || 'Outdoor Workout';

  return {
    date,
    activityType: name,
    durationMinutes,
    distanceKm: Number(distanceKm.toFixed(2)),
    source: 'samsung_export',
    notes: 'Imported from GPX track',
  };
}

function parseSamsungCsv(text: string): Array<Omit<ActivityEntry, 'id' | 'createdAt'>> {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  // Samsung Health CSVs often start with a 1-line metadata row like: com.samsung.shealth.step_daily_trend,2026...
  let headerIdx = 0;
  if (lines[0].startsWith('com.samsung.') && lines.length >= 3) {
    headerIdx = 1;
  }

  const headers = lines[headerIdx].split(',').map((h) => h.trim().toLowerCase());
  const results: Array<Omit<ActivityEntry, 'id' | 'createdAt'>> = [];

  for (let i = headerIdx + 1; i < Math.min(lines.length, headerIdx + 35); i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 2) continue;

    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] || '';
    });

    const rawSteps = Number(row['count'] || row['steps'] || row['step_count'] || 0);
    const rawCal = Number(row['calorie'] || row['calories'] || 0);
    const rawDistMeters = Number(row['distance'] || 0);
    const rawDurationMs = Number(row['duration'] || 0);
    const rawDurationMin = Number(row['duration_minutes'] || row['active_time'] || 0);
    const rawHr = Number(row['mean_heart_rate'] || row['heart_rate'] || row['avg_hr'] || 0);
    const rawDate =
      row['day_time'] ||
      row['start_time'] ||
      row['create_time'] ||
      row['date'] ||
      new Date().toISOString().slice(0, 10);

    const parsedDate = (() => {
      if (/^\d{13}$/.test(rawDate)) return new Date(Number(rawDate)).toISOString().slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}/.test(rawDate)) return rawDate.slice(0, 10);
      return new Date().toISOString().slice(0, 10);
    })();

    const durationMinutes =
      rawDurationMin > 0
        ? Math.round(rawDurationMin)
        : rawDurationMs > 1000
          ? Math.round(rawDurationMs / 60000)
          : undefined;

    if (rawSteps > 0 || rawCal > 0 || durationMinutes || rawHr > 0) {
      results.push({
        date: parsedDate,
        activityType:
          row['exercise_type'] || row['activity_type'] || (rawSteps > 0 ? 'Steps' : 'Workout'),
        steps: rawSteps > 0 ? Math.round(rawSteps) : undefined,
        calories: rawCal > 0 ? Math.round(rawCal) : undefined,
        distanceKm:
          rawDistMeters > 0
            ? Number((rawDistMeters > 100 ? rawDistMeters / 1000 : rawDistMeters).toFixed(2))
            : undefined,
        durationMinutes,
        avgHeartRate: rawHr > 0 ? Math.round(rawHr) : undefined,
        source: 'samsung_export',
        notes: 'Imported from Samsung Health CSV',
      });
    }
  }
  return results;
}

export const FitnessWatchView: React.FC<FitnessWatchViewProps> = ({
  entries,
  goals,
  onAddEntry,
  onImportEntries,
  onDeleteEntry,
  onSyncBridge,
}) => {
  const [activityType, setActivityType] = useState('Walking');
  const [stepsInput, setStepsInput] = useState('');
  const [durationInput, setDurationInput] = useState('');
  const [caloriesInput, setCaloriesInput] = useState('');
  const [hrInput, setHrInput] = useState('');

  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [bleBpm, setBleBpm] = useState<number | null>(null);
  const [bleDeviceName, setBleDeviceName] = useState<string | null>(null);
  const [bleError, setBleError] = useState<string | null>(null);
  const [syncingBridge, setSyncingBridge] = useState(false);
  const [bridgeMsg, setBridgeMsg] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const bleCharacteristicRef = useRef<{ stopNotifications?: () => Promise<unknown> } | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const todayStats = useMemo(() => {
    return entries
      .filter((e) => e.date === today)
      .reduce(
        (acc, e) => {
          acc.steps += e.steps || 0;
          acc.minutes += e.durationMinutes || 0;
          acc.calories += e.calories || 0;
          if (e.avgHeartRate) acc.latestHr = e.avgHeartRate;
          return acc;
        },
        { steps: 0, minutes: 0, calories: 0, latestHr: null as number | null }
      );
  }, [entries, today]);

  const webhookUrl = new URL(apiUrl('/api/activity/sync'), window.location.origin).toString();

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const steps = stepsInput ? Number(stepsInput) : undefined;
    const durationMinutes = durationInput ? Number(durationInput) : undefined;
    const calories = caloriesInput ? Number(caloriesInput) : undefined;
    const avgHeartRate = hrInput ? Number(hrInput) : undefined;
    if (!steps && !durationMinutes && !calories && !avgHeartRate) return;

    onAddEntry({
      date: today,
      activityType,
      steps,
      durationMinutes,
      calories,
      avgHeartRate,
      source: 'manual',
    });
    setStepsInput('');
    setDurationInput('');
    setCaloriesInput('');
    setHrInput('');
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus(null);
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.gpx')) {
      const gpx = parseGpxText(text);
      if (gpx) {
        onImportEntries([gpx]);
        setImportStatus(`Imported GPX workout: ${gpx.activityType} (${gpx.distanceKm ?? 0} km).`);
      } else {
        setImportStatus('No valid GPS trackpoints found in that GPX file.');
      }
    } else {
      const parsed = parseSamsungCsv(text);
      if (parsed.length > 0) {
        onImportEntries(parsed);
        setImportStatus(`Imported ${parsed.length} Samsung Health records from ${file.name}.`);
      } else {
        setImportStatus(
          'Could not find step, calorie, workout, or heart rate columns in that CSV.'
        );
      }
    }
    e.target.value = '';
  };

  const handleConnectBleHeartRate = async () => {
    setBleError(null);
    const nav = navigator as Navigator & {
      bluetooth?: {
        requestDevice: (opts: { filters: Array<{ services: string[] }> }) => Promise<{
          name?: string;
          gatt?: {
            connect: () => Promise<{
              getPrimaryService: (svc: string) => Promise<{
                getCharacteristic: (char: string) => Promise<{
                  startNotifications: () => Promise<unknown>;
                  stopNotifications: () => Promise<unknown>;
                  addEventListener: (
                    ev: string,
                    cb: (e: { target: { value: DataView } }) => void
                  ) => void;
                }>;
              }>;
            }>;
          };
        }>;
      };
    };

    if (!nav.bluetooth) {
      setBleError(
        'Web Bluetooth is not supported in this browser. Use Chrome on Android/Desktop, or import Samsung Health data / webhook sync.'
      );
      return;
    }

    try {
      const device = await nav.bluetooth.requestDevice({
        filters: [{ services: ['heart_rate'] }],
      });
      setBleDeviceName(device.name || 'Bluetooth HR Sensor');
      const server = await device.gatt?.connect();
      const service = await server?.getPrimaryService('heart_rate');
      const char = await service?.getCharacteristic('heart_rate_measurement');
      if (!char) throw new Error('Heart rate characteristic unavailable.');
      bleCharacteristicRef.current = char;
      await char.startNotifications();
      char.addEventListener('characteristicvaluechanged', (ev) => {
        const value = ev.target.value;
        const flags = value.getUint8(0);
        const rate16Bits = flags & 0x1;
        const bpm = rate16Bits ? value.getUint16(1, true) : value.getUint8(1);
        setBleBpm(bpm);
      });
    } catch (err) {
      setBleError(
        err instanceof Error ? err.message : 'Bluetooth pairing was cancelled or failed.'
      );
    }
  };

  const handleSaveBleReading = () => {
    if (!bleBpm) return;
    onAddEntry({
      date: today,
      activityType: 'Heart Rate Check',
      avgHeartRate: bleBpm,
      source: 'bluetooth',
      notes: bleDeviceName ? `Measured via ${bleDeviceName}` : 'Bluetooth HR sensor',
    });
  };

  const handlePullBridge = async () => {
    setSyncingBridge(true);
    setBridgeMsg(null);
    try {
      const count = await onSyncBridge();
      setBridgeMsg(
        count > 0
          ? `Synced ${count} new record${count === 1 ? '' : 's'} from Android bridge.`
          : 'No new webhook records waiting on the bridge yet.'
      );
    } catch (err) {
      setBridgeMsg(err instanceof Error ? err.message : 'Bridge sync failed.');
    } finally {
      setSyncingBridge(false);
    }
  };

  const copyWebhookSample = async () => {
    // Fetch the user's personal sync key so external bridges can post without a session.
    let keyLine = 'X-Clara-Sync-Key: <sign in with Google to get your key>';
    try {
      const r = await authFetch('/api/activity/sync-key');
      const d = await r.json();
      if (r.ok && d.key) keyLine = `X-Clara-Sync-Key: ${d.key}`;
      else if (d.error) setBridgeMsg(d.error);
    } catch {
      // keep placeholder
    }
    const snippet = `POST ${webhookUrl}\nContent-Type: application/json\n${keyLine}\n\n{\n  "activityType": "Walking",\n  "steps": 6200,\n  "calories": 240,\n  "durationMinutes": 45,\n  "avgHeartRate": 108\n}`;
    await navigator.clipboard.writeText(snippet);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 2000);
  };

  const stepPct = Math.min(100, Math.round((todayStats.steps / goals.dailySteps) * 100));
  const minPct = Math.min(
    100,
    Math.round((todayStats.minutes / goals.dailyActiveMinutes) * 100)
  );
  const calPct = Math.min(100, Math.round((todayStats.calories / goals.dailyCalories) * 100));

  return (
    <div className="space-y-6">
      {/* Daily Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Today&apos;s Steps</span>
            <Footprints className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {todayStats.steps.toLocaleString()}
          </p>
          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full"
              style={{ width: `${stepPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stepPct}% of {goals.dailySteps.toLocaleString()} goal
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Active Minutes</span>
            <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {todayStats.minutes} min
          </p>
          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full"
              style={{ width: `${minPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {minPct}% of {goals.dailyActiveMinutes} min goal
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Active Calories</span>
            <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {todayStats.calories} kcal
          </p>
          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-amber-500 rounded-full"
              style={{ width: `${calPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {calPct}% of {goals.dailyCalories} kcal goal
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Heart Rate</span>
            <HeartPulse className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {bleBpm || todayStats.latestHr ? `${bleBpm || todayStats.latestHr} bpm` : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {bleDeviceName ? `Live: ${bleDeviceName}` : 'Latest recorded heart rate'}
          </p>
        </div>
      </div>

      {/* Samsung Watch & Health Connect Integration Options */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Option 1: Samsung Health CSV/GPX Import */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <Watch className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Samsung Health Import
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            In Samsung Health on your phone, open <strong>Settings → Download personal data</strong>, then import your exported <code>.csv</code> (steps, exercise, heart rate) or workout <code>.gpx</code> file directly here.
          </p>
          <label className="min-h-[44px] w-full px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors">
            <Upload className="w-4 h-4" />
            <span>Import CSV or GPX</span>
            <input
              type="file"
              accept=".csv,.gpx"
              onChange={handleFileImport}
              className="sr-only"
            />
          </label>
          {importStatus && (
            <p className="text-xs text-slate-700 dark:text-slate-300">{importStatus}</p>
          )}
        </div>

        {/* Option 2: Web Bluetooth HR Sensor */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <Bluetooth className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live Bluetooth Heart Rate
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Pair any watch or strap broadcasting standard Bluetooth Heart Rate (GATT 0x180D) on Chrome Android or Desktop for live BPM streaming.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleConnectBleHeartRate}
              className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Bluetooth className="w-4 h-4" />
              <span>{bleDeviceName ? 'Reconnect Sensor' : 'Pair HR Sensor'}</span>
            </button>
            {bleBpm && (
              <button
                type="button"
                onClick={handleSaveBleReading}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                Log {bleBpm} bpm
              </button>
            )}
          </div>
          {bleError && (
            <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
              {bleError}
            </p>
          )}
        </div>

        {/* Option 3: Android Health Connect / Routines Webhook */}
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Android &amp; Routines Bridge
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Because browsers cannot read Android Health Connect directly, send automated syncs from Tasker, MacroDroid, or a Health Connect companion app to your webhook URL.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePullBridge}
              disabled={syncingBridge}
              className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingBridge ? 'animate-spin' : ''}`} />
              <span>Check Bridge</span>
            </button>
            <button
              type="button"
              onClick={copyWebhookSample}
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copiedWebhook ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedWebhook ? 'Copied' : 'Copy Webhook'}</span>
            </button>
          </div>
          {bridgeMsg && (
            <p className="text-xs text-slate-600 dark:text-slate-300">{bridgeMsg}</p>
          )}
        </div>
      </div>

      {/* Quick Manual Log + Activity Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleManualSubmit}
          className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Log Activity
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            You can also tell Sofey in chat or on a voice call (e.g. &ldquo;Log a 30-minute run, 280 calories&rdquo;).
          </p>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
              aria-label="Activity type"
              className="col-span-2 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="Walking">Walking</option>
              <option value="Running">Running</option>
              <option value="Cycling">Cycling</option>
              <option value="Strength">Strength Training</option>
              <option value="Yoga">Yoga / Mobility</option>
              <option value="Steps">Daily Steps</option>
            </select>
            <input
              type="number"
              min={0}
              value={stepsInput}
              onChange={(e) => setStepsInput(e.target.value)}
              placeholder="Steps"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
            <input
              type="number"
              min={0}
              value={durationInput}
              onChange={(e) => setDurationInput(e.target.value)}
              placeholder="Duration (min)"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
            <input
              type="number"
              min={0}
              value={caloriesInput}
              onChange={(e) => setCaloriesInput(e.target.value)}
              placeholder="Calories (kcal)"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
            <input
              type="number"
              min={30}
              max={220}
              value={hrInput}
              onChange={(e) => setHrInput(e.target.value)}
              placeholder="Avg HR (bpm)"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>Save Entry</span>
          </button>
        </form>

        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="px-5 py-3.5 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Activity History
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {entries.length} entries
            </span>
          </div>

          {entries.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No physical activities logged yet. Import a Samsung Health file, pair a Bluetooth HR sensor, or log a workout.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {entry.activityType}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 font-mono tabular-nums">
                      <span>{entry.date}</span>
                      {entry.steps ? <span>· {entry.steps.toLocaleString()} steps</span> : null}
                      {entry.durationMinutes ? <span>· {entry.durationMinutes} min</span> : null}
                      {entry.calories ? <span>· {entry.calories} kcal</span> : null}
                      {entry.distanceKm ? <span>· {entry.distanceKm} km</span> : null}
                      {entry.avgHeartRate ? <span>· {entry.avgHeartRate} bpm</span> : null}
                      <span className="font-sans">
                        ·{' '}
                        {entry.source === 'samsung_export'
                          ? 'Samsung Export'
                          : entry.source === 'bluetooth'
                            ? 'Bluetooth HR'
                            : entry.source === 'webhook'
                              ? 'Android Bridge'
                              : 'Manual'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    aria-label={`Delete ${entry.activityType} entry`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
