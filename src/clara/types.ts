// @ts-nocheck -- ported verbatim from the original Clara app
export type AppTab = 'assistant' | 'partner' | 'persona' | 'memory' | 'home' | 'tasks' | 'google' | 'connectors' | 'companion' | 'settings' | 'skills';

export type AssistantMode = 'adaptive' | 'assistant' | 'companion' | 'girlfriend';

/** Settings for the virtual girlfriend ("Her") experience. */
export interface PartnerSettings {
  userNickname: string;
  petNames: boolean;
  affection: number; // 1-10
  /** Flirty mode: more intimate, playful and romantic talk (suggestive, never explicit). */
  flirty?: boolean;
  dailyCheckIns: boolean;
  morningTime: string; // HH:MM
  nightTime: string; // HH:MM
  sweetReminders: boolean;
}

export type VoiceName =
  | 'Kore'
  | 'Zephyr'
  | 'Puck'
  | 'Charon'
  | 'Fenrir'
  // Female Gemini voices used by the "Her voice" picker
  | 'Sulafat'
  | 'Despina'
  | 'Achernar'
  | 'Gacrux'
  | 'Vindemiatrix'
  | 'Aoede'
  | 'Callirrhoe'
  | 'Leda';

export type VoiceStylePreset =
  | 'Natural'
  | 'Coach'
  | 'Storyteller'
  | 'Playful'
  | 'Late-Night'
  | 'Sweetheart'
  | 'Sultry'
  | 'Whisper'
  | 'Flirty';

export type VoiceTone =
  | 'Warm, gentle, conversational'
  | 'Crisp, clear, efficient'
  | 'Playful, bright, upbeat'
  | 'Calm, steady, grounded'
  | 'Warm, loving and affectionate, with a gentle smile in the voice'
  | 'Sultry and velvety: low, slow, relaxed and intimate, with soft confident warmth'
  | 'Seductive and breathy: a soft, close, intimate near-whisper, slow and alluring'
  | 'Playful and flirty: teasing, light, giggly and charming'
  | 'Calm, soft and soothing, unhurried like a bedtime voice';

export interface AvatarOption {
  id: string;
  label: string;
  role: string;
  src: string;
}

export interface CompanionProfile {
  name: string;
  avatarId: string;
  customAvatarDataUrl: string | null;
  voiceName: VoiceName;
  secondaryVoiceName: VoiceName;
  voiceStyle: VoiceStylePreset;
  voiceTone: VoiceTone;
  autoSpeak: boolean;
  warmth: number; // 1-10
  humor: number; // 1-10
  conciseness: number; // 1-10
  playfulness: number; // 1-10
  expressiveness: number; // 1-10
  learningEnabled: boolean;
}

export type TaskPriority = 'high' | 'medium' | 'low';
export type ItemCategory = 'Work' | 'Personal' | 'Health' | 'Home';

export interface TaskItem {
  id: string;
  title: string;
  category: ItemCategory;
  priority: TaskPriority;
  dueDate: string; // YYYY-MM-DD or ''
  dueTime: string; // HH:MM or ''
  isReminder: boolean;
  completed: boolean;
  createdAt: string;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  category: ItemCategory;
  updatedAt: string;
}

export type DeviceKind = 'light' | 'thermostat' | 'lock' | 'speaker' | 'plug';

export interface SmartDevice {
  id: string;
  name: string;
  room: string;
  kind: DeviceKind;
  power: boolean;
  brightness?: number; // 0-100
  colorTemp?: 'warm' | 'daylight' | 'cool';
  targetTemp?: number; // Fahrenheit
  currentTemp?: number;
  mode?: 'heat' | 'cool' | 'auto';
  locked?: boolean;
  volume?: number;
}

export interface LearnedPreference {
  id: string;
  key: string;
  value: string;
  category: string;
  updatedAt: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface PendingCalendarAction {
  id: string;
  type: 'create' | 'delete';
  summary: string;
  startIso?: string;
  endIso?: string;
  description?: string;
  location?: string;
  attendeeEmail?: string;
  eventId?: string;
}

export interface MessageDraft {
  id: string;
  recipientName: string;
  recipientEmailOrPhone: string;
  channel: 'email' | 'sms';
  subject: string;
  body: string;
}

export interface SentimentSnapshot {
  mood: string;
  empathyNote: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  sources?: GroundingSource[];
  actionSummaries?: string[];
  sentiment?: SentimentSnapshot;
  draft?: MessageDraft;
}

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}

export interface GoogleContact {
  resourceName: string;
  name: string;
  email: string;
  phone: string;
  photoUrl?: string;
}

export type ActivityType = 'trivia' | 'story' | 'joke' | 'encouragement' | 'recommendations' | 'sweet';

export interface ActivityResult {
  type: ActivityType;
  title: string;
  body: string;
  question?: string;
  options?: string[];
  answer?: string;
  explanation?: string;
  items?: Array<{ title: string; subtitle: string; reason: string }>;
}

export interface LiveTranscriptEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

export interface MultiVoiceDialogueLine {
  speaker: string;
  voiceName: VoiceName;
  text: string;
}

export interface MultiVoiceBriefingResult {
  title: string;
  lines: MultiVoiceDialogueLine[];
  audioBase64: string;
  mimeType: string;
}

export type ActivitySource = 'manual' | 'samsung_export' | 'bluetooth' | 'webhook';

export interface ActivityEntry {
  id: string;
  date: string; // YYYY-MM-DD
  activityType: string; // Walking, Running, Cycling, Strength, Sleep, Steps
  durationMinutes?: number;
  steps?: number;
  calories?: number;
  distanceKm?: number;
  avgHeartRate?: number;
  sleepHours?: number;
  source: ActivitySource;
  notes?: string;
  createdAt: string;
}

export interface FitnessGoals {
  dailySteps: number;
  dailyActiveMinutes: number;
  dailyCalories: number;
}

