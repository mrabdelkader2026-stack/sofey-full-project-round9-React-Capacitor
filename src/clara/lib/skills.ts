/**
 * Stage 9: skill registry. Every ability Sofey has is listed here with an
 * honest status. "built" means the code exists in this app today. "needs-key"
 * means the code exists but needs the user's own key. "soon" means it is NOT
 * built yet; the UI shows it greyed out with a Coming soon tag and it cannot
 * be turned on. Sensitive skills (money, messages) always ask first and the
 * user cannot switch that off.
 */

export type SkillStatus = 'built' | 'needs-key' | 'soon';

export interface SkillDef {
  id: string;
  name: string;
  desc: string;
  status: SkillStatus;
  /** Money, messages, calls to others: always ask before acting. */
  sensitive: boolean;
  /** On by default for fresh installs (only for built skills). */
  defaultOn: boolean;
  /** Where the real feature lives, for the UI to link to. */
  tab?: 'tasks' | 'connectors' | 'google' | 'memory';
}

export const SKILL_CATALOG: SkillDef[] = [
  { id: 'calendar', name: 'Calendar', desc: 'Read and add events (Google Sync tab, asks before changing)', status: 'built', sensitive: false, defaultOn: true, tab: 'google' },
  { id: 'reminders', name: 'Reminders', desc: 'Task reminders as phone notifications', status: 'built', sensitive: false, defaultOn: true, tab: 'tasks' },
  { id: 'notes', name: 'Notes', desc: 'Save and recall notes (Tasks tab)', status: 'built', sensitive: false, defaultOn: true, tab: 'tasks' },
  { id: 'web-search', name: 'Web search', desc: 'Live answers with sources. Needs your own Tavily or Brave key', status: 'needs-key', sensitive: false, defaultOn: false, tab: 'connectors' },
  { id: 'email', name: 'Email (Gmail)', desc: 'Compose and send email from the Connectors tab. You press Send', status: 'built', sensitive: true, defaultOn: false, tab: 'connectors' },
  { id: 'alarms', name: 'Alarm clock', desc: 'Real alarm that rings. Today only notification reminders exist', status: 'soon', sensitive: false, defaultOn: false },
  { id: 'open-apps', name: 'Open apps', desc: 'Launch apps on your phone', status: 'soon', sensitive: false, defaultOn: false },
  { id: 'send-messages', name: 'Send messages for me', desc: 'WhatsApp or SMS drafts that you approve before sending', status: 'soon', sensitive: true, defaultOn: false },
  { id: 'pdf', name: 'Documents and PDFs', desc: 'Read and summarize PDFs. Text files only today', status: 'soon', sensitive: false, defaultOn: false },
  { id: 'maps', name: 'Maps and travel', desc: 'Routes and prayer times', status: 'soon', sensitive: false, defaultOn: false },
  { id: 'payments', name: 'Payments', desc: 'Anything that spends money. Always asks, never automatic', status: 'soon', sensitive: true, defaultOn: false },
];

const KEY = 'sofey_skills_v1';
export const SKILLS_EVENT = 'sofey-skills-change';

export function loadEnabledSkills(): Record<string, boolean> {
  let saved: Record<string, boolean> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  const out: Record<string, boolean> = {};
  for (const s of SKILL_CATALOG) {
    // A skill that is not built can never be on.
    const kept = saved[s.id];
    out[s.id] = s.status === 'soon' ? false : typeof kept === 'boolean' ? kept : s.defaultOn === true;
  }
  return out;
}

export function setSkillEnabled(id: string, on: boolean): Record<string, boolean> {
  const skill = SKILL_CATALOG.find((s) => s.id === id);
  const cur = loadEnabledSkills();
  if (!skill || skill.status === 'soon') return cur;
  const next = { ...cur, [id]: on };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(SKILLS_EVENT));
  } catch {
    // storage full or non-DOM environment
  }
  return next;
}

/** Sensitive skills must always show a confirm step; nothing can override this. */
export function mustAskFirst(skillId: string): boolean {
  const s = SKILL_CATALOG.find((x) => x.id === skillId);
  return s ? s.sensitive : true;
}

export type AutonomyMode = 'ask-first' | 'smart-auto' | 'full-autopilot';
/** Only Ask First is built. The other two are shown as Coming soon. */
export const AUTONOMY_MODES: Array<{ id: AutonomyMode; label: string; built: boolean }> = [
  { id: 'ask-first', label: 'Ask First', built: true },
  { id: 'smart-auto', label: 'Smart Auto', built: false },
  { id: 'full-autopilot', label: 'Full Autopilot', built: false },
];
