// @ts-nocheck -- ported verbatim from the original Clara app
/**
 * Generated sleep sounds (no downloads, works offline) using Web Audio:
 * rain, ocean waves, brown noise and a crackling fireplace, with a fade-out timer.
 */
export type SleepSound = 'rain' | 'ocean' | 'brown' | 'fire';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let nodes: AudioNode[] = [];
let timers: number[] = [];
let stopTimer: number | null = null;

function noiseBuffer(c: AudioContext, kind: 'white' | 'brown', seconds = 4) {
  const len = c.sampleRate * seconds;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w;
      else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
  }
  return buf;
}

function loop(c: AudioContext, buf: AudioBuffer) {
  const s = c.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.start();
  nodes.push(s);
  return s;
}

export function isPlayingSleepSound() {
  return !!master;
}

export function stopSleepSound(fadeSeconds = 0.6) {
  if (stopTimer) window.clearTimeout(stopTimer);
  stopTimer = null;
  timers.forEach((t) => window.clearInterval(t));
  timers = [];
  if (!ctx || !master) return;
  const c = ctx;
  const m = master;
  const old = nodes;
  m.gain.cancelScheduledValues(c.currentTime);
  m.gain.setValueAtTime(m.gain.value, c.currentTime);
  m.gain.linearRampToValueAtTime(0, c.currentTime + fadeSeconds);
  window.setTimeout(() => {
    old.forEach((n) => {
      try {
        (n as AudioBufferSourceNode).stop?.();
      } catch {
        // already stopped
      }
      n.disconnect();
    });
    m.disconnect();
  }, fadeSeconds * 1000 + 50);
  nodes = [];
  master = null;
}

export async function playSleepSound(kind: SleepSound, volume = 0.5, minutes = 0) {
  stopSleepSound(0.2);
  ctx = ctx || new AudioContext();
  if (ctx.state === 'suspended') await ctx.resume();
  const c = ctx;
  master = c.createGain();
  master.gain.setValueAtTime(0, c.currentTime);
  master.gain.linearRampToValueAtTime(volume, c.currentTime + 2);
  master.connect(c.destination);
  const out = master;

  if (kind === 'brown') {
    loop(c, noiseBuffer(c, 'brown')).connect(out);
  } else if (kind === 'rain') {
    const src = loop(c, noiseBuffer(c, 'white'));
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 7000;
    const g = c.createGain();
    g.gain.value = 0.35;
    src.connect(hp).connect(lp).connect(g).connect(out);
    nodes.push(hp, lp, g);
    const low = loop(c, noiseBuffer(c, 'brown'));
    const lg = c.createGain();
    lg.gain.value = 0.4;
    low.connect(lg).connect(out);
    nodes.push(lg);
  } else if (kind === 'ocean') {
    const src = loop(c, noiseBuffer(c, 'brown'));
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1200;
    const swell = c.createGain();
    swell.gain.value = 0.5;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.09; // one wave every ~11 s
    const depth = c.createGain();
    depth.gain.value = 0.45;
    lfo.connect(depth).connect(swell.gain);
    lfo.start();
    src.connect(lp).connect(swell).connect(out);
    nodes.push(lp, swell, lfo, depth);
  } else if (kind === 'fire') {
    const src = loop(c, noiseBuffer(c, 'brown'));
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    src.connect(lp).connect(out);
    nodes.push(lp);
    const crackle = noiseBuffer(c, 'white', 1);
    timers.push(
      window.setInterval(() => {
        if (!master || Math.random() > 0.55) return;
        const s = c.createBufferSource();
        s.buffer = crackle;
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1500 + Math.random() * 3000;
        const g = c.createGain();
        const t = c.currentTime;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25 + Math.random() * 0.4, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04 + Math.random() * 0.08);
        s.connect(bp).connect(g).connect(out);
        s.start(t, Math.random() * 0.8, 0.15);
      }, 90)
    );
  }

  if (minutes > 0) {
    stopTimer = window.setTimeout(() => stopSleepSound(20), minutes * 60_000 - 20_000);
  }
}
