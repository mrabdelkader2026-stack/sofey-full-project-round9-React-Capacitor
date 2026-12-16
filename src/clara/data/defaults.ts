// @ts-nocheck -- ported verbatim from the original Clara app

import claraAvatar from '../assets/images/avatar_sofey_default.jpg';
// Canonical Sofey face (approved 2026-12-16). The previous portrait is kept at
// assets/images/avatar_original_portrait.jpg so the old face can be swapped back.
import sofeyCharacter from '../assets/images/avatar_sofey_character_2026.jpg';
import theoAvatar from '../assets/images/avatar_theo_calm_1795255155863.jpg';
import lunaAvatar from '../assets/images/avatar_luna_creative_1795255155521.jpg';
import soraAvatar from '../assets/images/avatar_sora_minimal_1795255155625.jpg';

import type {
  AvatarOption,
  CompanionProfile,
  LearnedPreference,
  NoteItem,
  SmartDevice,
  TaskItem,
  VoiceName,
  VoiceStylePreset,
  VoiceTone,
} from '../types';

export const DEFAULT_PROFILE: CompanionProfile = {
  name: 'Sofey',
  avatarId: 'original',
  customAvatarDataUrl: null,
  voiceName: 'Leda',
  secondaryVoiceName: 'Charon',
  voiceStyle: 'Natural',
  voiceTone: 'Warm, gentle, conversational',
  autoSpeak: false,
  warmth: 8,
  humor: 6,
  conciseness: 7,
  playfulness: 7,
  expressiveness: 6,
  learningEnabled: true,
};

export const AVATAR_OPTIONS: AvatarOption[] = [
  {
    id: 'original',
    label: 'Sofey',
    role: 'Your Sofey portrait',
    src: sofeyCharacter,
  },
  {
    id: 'clara',
    label: 'Sofey',
    role: 'Warm, supportive companion',
    src: claraAvatar,
  },
  {
    id: 'theo',
    label: 'Theo',
    role: 'Calm, thoughtful companion',
    src: theoAvatar,
  },
  {
    id: 'luna',
    label: 'Luna',
    role: 'Creative, curious companion',
    src: lunaAvatar,
  },
  {
    id: 'sora',
    label: 'Sora',
    role: 'Minimal, focused companion',
    src: soraAvatar,
  },
];

export const VOICE_OPTIONS: Array<{
  id: VoiceName;
  label: string;
  personaTag: string;
  note: string;
}> = [
  { id: 'Kore', label: 'Kore', personaTag: 'Warm', note: 'Gentle and conversational' },
  { id: 'Zephyr', label: 'Zephyr', personaTag: 'Bright', note: 'Light and upbeat' },
  { id: 'Puck', label: 'Puck', personaTag: 'Playful', note: 'Expressive and lively' },
  { id: 'Charon', label: 'Charon', personaTag: 'Grounded', note: 'Calm and measured' },
  { id: 'Fenrir', label: 'Fenrir', personaTag: 'Confident', note: 'Clear and direct' },
  { id: 'Sulafat', label: 'Sulafat', personaTag: 'Soft', note: 'Warm feminine tone' },
  { id: 'Despina', label: 'Despina', personaTag: 'Gentle', note: 'Smooth and relaxed' },
  { id: 'Achernar', label: 'Achernar', personaTag: 'Clear', note: 'Bright and articulate' },
  { id: 'Gacrux', label: 'Gacrux', personaTag: 'Rich', note: 'Steady and expressive' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix', personaTag: 'Calm', note: 'Soft and composed' },
  { id: 'Aoede', label: 'Aoede', personaTag: 'Natural', note: 'Easy conversational delivery' },
  { id: 'Callirrhoe', label: 'Callirrhoe', personaTag: 'Friendly', note: 'Friendly and animated' },
  { id: 'Leda', label: 'Leda', personaTag: 'Serene', note: 'Quiet and soothing' },
];

export const VOICE_STYLE_PRESETS: Array<{
  id: VoiceStylePreset;
  label: string;
}> = [
  { id: 'Natural', label: 'Natural' },
  { id: 'Coach', label: 'Coach' },
  { id: 'Storyteller', label: 'Storyteller' },
  { id: 'Playful', label: 'Playful' },
  { id: 'Late-Night', label: 'Late-Night' },
  { id: 'Sweetheart', label: 'Sweetheart' },
  { id: 'Sultry', label: 'Sultry' },
  { id: 'Whisper', label: 'Whisper' },
  { id: 'Flirty', label: 'Flirty' },
];

export const VOICE_TONES: VoiceTone[] = [
  'Warm, gentle, conversational',
  'Crisp, clear, efficient',
  'Playful, bright, upbeat',
  'Calm, steady, grounded',
  'Warm, loving and affectionate, with a gentle smile in the voice',
  'Sultry and velvety: low, slow, relaxed and intimate, with soft confident warmth',
  'Seductive and breathy: a soft, close, intimate near-whisper, slow and alluring',
  'Playful and flirty: teasing, light, giggly and charming',
  'Calm, soft and soothing, unhurried like a bedtime voice',
];

export const INITIAL_DEVICES: SmartDevice[] = [];
export const INITIAL_TASKS: TaskItem[] = [];
export const INITIAL_NOTES: NoteItem[] = [];
export const INITIAL_PREFERENCES: LearnedPreference[] = [];

/** Voice moods used by the Her Voice picker. */
export const HER_MOODS: Array<{
  id: string;
  label: string;
  tone: VoiceTone;
  live: VoiceStylePreset;
  pitch: number;
  rate: number;
}> = [
  {
    id: 'warm',
    label: 'Warm & Affectionate',
    tone: 'Warm, loving and affectionate, with a gentle smile in the voice',
    live: 'Sweetheart',
    pitch: 1.05,
    rate: 0.95,
  },
  {
    id: 'natural',
    label: 'Natural',
    tone: 'Warm, gentle, conversational',
    live: 'Natural',
    pitch: 1.0,
    rate: 1.0,
  },
  {
    id: 'sultry',
    label: 'Sultry',
    tone: 'Sultry and velvety: low, slow, relaxed and intimate, with soft confident warmth',
    live: 'Sultry',
    pitch: 0.85,
    rate: 0.85,
  },
  {
    id: 'seductive',
    label: 'Soft Whisper',
    tone: 'Seductive and breathy: a soft, close, intimate near-whisper, slow and alluring',
    live: 'Whisper',
    pitch: 0.9,
    rate: 0.8,
  },
  {
    id: 'flirty',
    label: 'Playfully Flirty',
    tone: 'Playful and flirty: teasing, light, giggly and charming',
    live: 'Flirty',
    pitch: 1.15,
    rate: 1.05,
  },
  {
    id: 'soothing',
    label: 'Soothing',
    tone: 'Calm, soft and soothing, unhurried like a bedtime voice',
    live: 'Late-Night',
    pitch: 0.95,
    rate: 0.85,
  },
  {
    id: 'coach',
    label: 'Clear & Efficient',
    tone: 'Crisp, clear, efficient',
    live: 'Coach',
    pitch: 1.0,
    rate: 1.05,
  },
  {
    id: 'playful',
    label: 'Playful',
    tone: 'Playful, bright, upbeat',
    live: 'Playful',
    pitch: 1.1,
    rate: 1.05,
  },
  {
    id: 'calm',
    label: 'Calm & Grounded',
    tone: 'Calm, steady, grounded',
    live: 'Natural',
    pitch: 0.95,
    rate: 0.95,
  },
];

/** Voice choices displayed in the Her Voice picker. */
export const HER_VOICES: Array<{
  id: VoiceName;
  label: string;
  trait: string;
  note: string;
}> = [
  { id: 'Sulafat', label: 'Sulafat', trait: 'Soft', note: 'Warm and gentle feminine voice' },
  { id: 'Despina', label: 'Despina', trait: 'Gentle', note: 'Smooth and relaxed delivery' },
  { id: 'Achernar', label: 'Achernar', trait: 'Bright', note: 'Clear and articulate' },
  { id: 'Gacrux', label: 'Gacrux', trait: 'Rich', note: 'Steady and expressive' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix', trait: 'Calm', note: 'Soft and composed' },
  { id: 'Aoede', label: 'Aoede', trait: 'Natural', note: 'Easy conversational delivery' },
  { id: 'Callirrhoe', label: 'Callirrhoe', trait: 'Friendly', note: 'Friendly and animated' },
  { id: 'Leda', label: 'Leda', trait: 'Serene', note: 'Quiet and soothing' },
];

