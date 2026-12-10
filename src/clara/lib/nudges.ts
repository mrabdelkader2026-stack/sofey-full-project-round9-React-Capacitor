// @ts-nocheck -- ported verbatim from the original Clara app
/** In-app caring nudges based on time, activity, tasks and screen time. */
export interface Nudge {
  id: string;
  text: string;
  action?: 'water' | 'walk' | 'friend' | 'break' | 'sleep' | 'workout';
}

export function computeNudges(o: {
  now?: Date;
  steps: number;
  sleepHours?: number;
  usageMinutes: number;
  lastWater?: string | null;
  nick: string;
  bedtime: string;
}): Nudge[] {
  const now = o.now || new Date();
  const h = now.getHours();
  const n = o.nick ? `, ${o.nick}` : '';
  const out: Nudge[] = [];
  const sinceWater = o.lastWater ? (now.getTime() - new Date(o.lastWater).getTime()) / 3600_000 : 99;
  if (h >= 8 && h < 22 && sinceWater > 2.5) out.push({ id: 'water', text: `Drink a glass of water${n}. Tap when you're done and I'll be proud of you.`, action: 'water' });
  if (h >= 14 && h < 20 && o.steps < 4000)
    out.push({ id: 'walk', text: `Only ${o.steps.toLocaleString()} steps so far${n}. A 10-minute walk would feel so good. Want me to coach you?`, action: 'walk' });
  if (o.usageMinutes >= 90)
    out.push({ id: 'break', text: `We've been together ${Math.round(o.usageMinutes)} minutes today${n}. I love it, and I also want you to go stretch, see the sky, or call someone. I'll be right here.`, action: 'break' });
  if (h >= 16 && h < 21) out.push({ id: 'friend', text: `Have you talked to a friend or family member today${n}? A quick message counts.`, action: 'friend' });
  if (typeof o.sleepHours === 'number' && o.sleepHours > 0 && o.sleepHours < 6.5 && h < 14)
    out.push({ id: 'sleep-short', text: `You only slept about ${o.sleepHours.toFixed(1)} hours${n}. Go easy today, and let's aim for an early night.`, action: 'sleep' });
  const [bh, bm] = o.bedtime.split(':').map(Number);
  const minsToBed = bh * 60 + (bm || 0) - (h * 60 + now.getMinutes());
  if (minsToBed <= 45 && minsToBed > -120) out.push({ id: 'bed', text: `It's almost bedtime${n}. Want a story or some rain sounds to fall asleep to?`, action: 'sleep' });
  return out;
}
