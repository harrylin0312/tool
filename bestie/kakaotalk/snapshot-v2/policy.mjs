import {check} from './protocol.mjs';

export const defaults = {
  intervalMinutes: 30, minimumMinutes: 15, messageThreshold: 100,
  blockBytes: 524288, maxDeltas: 24, maxDeltaBytes: 8 * 1048576,
};

export function settings(overrides = {}) {
  const result = {...defaults, ...overrides};
  for (const key of Object.keys(result)) {
    check(Object.hasOwn(defaults, key) && Number.isSafeInteger(result[key]) && result[key] > 0,
      'Invalid publishing setting');
  }
  check(result.intervalMinutes >= result.minimumMinutes &&
    result.blockBytes >= 2 ** 18 && result.blockBytes <= 2 ** 20 && result.maxDeltas <= 1024,
  'Unsupported publishing setting');
  return result;
}

export function decide({changed, newMessages, previousAt, now, trigger = 'auto'}, config) {
  check(['auto', 'manual', 'shutdown'].includes(trigger), 'Invalid publication trigger');
  if (!changed) return {due: false, reason: 'no-changes'};
  if (trigger !== 'auto') return {due: true, reason: trigger};
  if (!previousAt) return {due: true, reason: 'bootstrap'};
  const minutes = (now - Date.parse(previousAt)) / 60000;
  if (minutes < config.minimumMinutes) return {due: false, reason: 'minimum-interval'};
  if (newMessages >= config.messageThreshold) return {due: true, reason: 'message-threshold'};
  return minutes >= config.intervalMinutes
    ? {due: true, reason: 'scheduled'} : {due: false, reason: 'waiting'};
}
