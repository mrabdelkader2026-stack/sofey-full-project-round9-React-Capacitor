// @ts-nocheck -- ported verbatim from the original Clara app
import React, { useState } from 'react';
import {
  Lightbulb,
  Lock,
  LockOpen,
  Minus,
  Plug,
  Plus,
  Power,
  Thermometer,
  Volume2,
} from 'lucide-react';
import { SmartDevice } from '../types';

interface SmartHomeViewProps {
  devices: SmartDevice[];
  onUpdateDevice: (id: string, patch: Partial<SmartDevice>) => void;
  onApplyScene: (sceneName: string) => void;
}

const SCENES = [
  { id: 'Morning Routine', label: 'Morning Routine', detail: '70°F · Daylight 80% · Espresso On' },
  { id: 'Focus', label: 'Focus', detail: 'Daylight 90% · Speaker Off' },
  { id: 'Movie Night', label: 'Movie Night', detail: 'Warm 25% · Speaker 55% · Doors Locked' },
  { id: 'Goodnight', label: 'Goodnight', detail: 'Lights Off · 67°F · Doors Locked' },
];

export const SmartHomeView: React.FC<SmartHomeViewProps> = ({
  devices,
  onUpdateDevice,
  onApplyScene,
}) => {
  const [roomFilter, setRoomFilter] = useState<string>('All');
  const rooms = ['All', ...Array.from(new Set(devices.map((d) => d.room)))];

  const visibleDevices =
    roomFilter === 'All' ? devices : devices.filter((d) => d.room === roomFilter);

  const activeCount = devices.filter((d) => d.power).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Smart Home
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">{activeCount}</span> of{' '}
            <span className="font-mono tabular-nums">{devices.length}</span> devices active ·
            Control directly or via voice command
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 overflow-x-auto max-w-full">
          {rooms.map((room) => (
            <button
              key={room}
              type="button"
              onClick={() => setRoomFilter(room)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                roomFilter === room
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {room}
            </button>
          ))}
        </div>
      </div>

      {/* Quick Scenes */}
      <section aria-label="Smart home scenes">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Quick Scenes
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SCENES.map((scene) => (
            <button
              key={scene.id}
              type="button"
              onClick={() => onApplyScene(scene.id)}
              className="min-h-[64px] text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 p-4 transition-colors"
            >
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {scene.label}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{scene.detail}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Devices Grid */}
      <section aria-label="Connected devices">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
          Devices
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleDevices.map((device) => (
            <div
              key={device.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      device.power
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {device.kind === 'light' && <Lightbulb className="w-5 h-5" />}
                    {device.kind === 'thermostat' && <Thermometer className="w-5 h-5" />}
                    {device.kind === 'lock' &&
                      (device.locked ? (
                        <Lock className="w-5 h-5" />
                      ) : (
                        <LockOpen className="w-5 h-5" />
                      ))}
                    {device.kind === 'speaker' && <Volume2 className="w-5 h-5" />}
                    {device.kind === 'plug' && <Plug className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {device.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {device.room} · {device.power ? 'On' : 'Off'}
                    </p>
                  </div>
                </div>

                {device.kind === 'lock' ? (
                  <button
                    type="button"
                    onClick={() => onUpdateDevice(device.id, { locked: !device.locked })}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      device.locked
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    {device.locked ? 'Locked' : 'Unlocked'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onUpdateDevice(device.id, { power: !device.power })}
                    aria-label={`Toggle ${device.name}`}
                    className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                      device.power
                        ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Power className="w-4 h-4" />
                  </button>
                )}
              </div>

              {device.kind === 'light' && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>Brightness</span>
                    <span className="font-mono tabular-nums">{device.brightness ?? 0}%</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={100}
                    value={device.brightness ?? 50}
                    onChange={(e) =>
                      onUpdateDevice(device.id, {
                        brightness: Number(e.target.value),
                        power: true,
                      })
                    }
                    className="w-full accent-indigo-600 cursor-pointer"
                    aria-label={`${device.name} brightness`}
                  />
                  <div className="flex items-center gap-1.5">
                    {(['warm', 'daylight', 'cool'] as const).map((temp) => (
                      <button
                        key={temp}
                        type="button"
                        onClick={() =>
                          onUpdateDevice(device.id, { colorTemp: temp, power: true })
                        }
                        className={`min-h-[36px] flex-1 px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          device.colorTemp === temp
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {temp}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {device.kind === 'thermostat' && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Target Temperature
                      </p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {device.targetTemp ?? 70}°F
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrease temperature"
                        onClick={() =>
                          onUpdateDevice(device.id, {
                            targetTemp: Math.max(58, (device.targetTemp ?? 70) - 1),
                          })
                        }
                        className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Increase temperature"
                        onClick={() =>
                          onUpdateDevice(device.id, {
                            targetTemp: Math.min(84, (device.targetTemp ?? 70) + 1),
                          })
                        }
                        className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['heat', 'cool', 'auto'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => onUpdateDevice(device.id, { mode: m, power: true })}
                        className={`min-h-[36px] flex-1 px-2.5 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                          device.mode === m
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {device.kind === 'speaker' && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                    <span>Volume</span>
                    <span className="font-mono tabular-nums">{device.volume ?? 0}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={device.volume ?? 40}
                    onChange={(e) =>
                      onUpdateDevice(device.id, { volume: Number(e.target.value), power: true })
                    }
                    className="w-full accent-indigo-600 cursor-pointer"
                    aria-label={`${device.name} volume`}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
