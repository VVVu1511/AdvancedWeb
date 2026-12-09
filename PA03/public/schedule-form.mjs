import { toVietnamLocal } from '../src/vn-time.mjs';

const localInputPattern = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

export function toVietnamInputValue(value) {
  const local = toVietnamLocal(value);
  if (!local) return '';
  const hours = String(Math.floor(local.minuteOfDay / 60)).padStart(2, '0');
  const minutes = String(local.minuteOfDay % 60).padStart(2, '0');
  return `${local.date}T${hours}:${minutes}`;
}

export function fromVietnamInputValue(value) {
  const match = typeof value === 'string' ? localInputPattern.exec(value) : null;
  if (!match) return value;
  const [, date, hours, minutes, seconds = '00'] = match;
  return `${date}T${hours}:${minutes}:${seconds}+07:00`;
}
