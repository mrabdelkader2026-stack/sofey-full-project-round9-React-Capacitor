import type { OnlineRequestKind } from './onlinePayload';

/**
 * The body of a chat request, built in one place so it can be tested.
 *
 * Calendar titles/times and contact names/emails/phones are NOT part of the default
 * request: they are added only when the user turned on "include calendar and contacts"
 * in the online settings (onlinePayload.isContextSharingEnabled). Everything else here is
 * what the conversation itself needs.
 */
export interface ChatContextData {
  calendar?: Array<{ summary: string; start: string }>;
  contacts?: Array<{ name: string; email: string; phone: string }>;
}

export function buildChatPayload(
  base: Record<string, unknown>,
  context: ChatContextData,
  shareContext: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...base };
  if (!shareContext) return payload;
  if (context.calendar && context.calendar.length) payload['calendarSummary'] = context.calendar;
  if (context.contacts && context.contacts.length) payload['contactsSummary'] = context.contacts;
  return payload;
}

/** Plain phrases describing what a payload carries, for the Settings indicator. */
export function describeChatPayload(payload: Record<string, unknown>): string[] {
  const sent: string[] = [];
  const message = typeof payload['message'] === 'string' ? payload['message'] : '';
  if (message) sent.push(`your message (${message.length} chars)`);
  const history = Array.isArray(payload['history']) ? payload['history'].length : 0;
  if (history) sent.push(`last ${history} messages`);
  if (payload['memory']) sent.push('her memory of you');
  if (payload['standingPrefs']) sent.push('your standing preferences');
  const tasks = Array.isArray(payload['tasks']) ? payload['tasks'].length : 0;
  if (tasks) sent.push(`${tasks} open task${tasks === 1 ? '' : 's'}`);
  const devices = Array.isArray(payload['smartHomeDevices']) ? payload['smartHomeDevices'].length : 0;
  if (devices) sent.push(`${devices} smart-home device${devices === 1 ? '' : 's'}`);
  if (payload['persona']) sent.push('her persona settings');
  if (payload['calendarSummary']) sent.push('calendar titles and times');
  if (payload['contactsSummary']) sent.push('contact names, emails and phones');
  return sent;
}

/** Every request this app can send online, for the one indicator the user reads. */
export const ONLINE_REQUEST_LABEL: Record<OnlineRequestKind, string> = {
  chat: 'chat',
  voice: 'voice',
  memory: 'memory sync',
  activity: 'activity',
};
