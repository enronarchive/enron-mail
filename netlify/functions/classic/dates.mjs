// Dates are shown in Houston time, where Enron was. The server's own zone is UTC.
const timeZone = 'America/Chicago';
const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'short', day: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
});

// The dataset gives thousands of messages, mostly calendar entries, one of these
// two filler dates. They were not dated in the original export.
const FILLER = new Set(['2002-11-29T20:00:00-03:00', '2002-11-30T05:00:00-03:00'].map(Date.parse));
export const hasDate = (time) => Boolean(time) && !FILLER.has(time);

// Recent ICU puts a narrow no-break space before AM/PM, which IE6 draws as a box.
export const formatTime = (time) => timeFormat.format(time).replace(/\s/g, ' ');
export const formatDate = (time, separator) =>
  (hasDate(time) ? `${dateFormat.format(time)}${separator}${formatTime(time)}` : 'No date');

/** Timestamp at which a local YYYY-MM-DD day starts. */
export function dayStart(day) {
  const winter = Date.parse(`${day}T06:00:00Z`); // midnight in standard time, 1 AM in summer
  return localParts(winter).hour === 1 ? winter - 3600000 : winter;
}

/** Local day as YYYY-MM-DD, and hour, of a timestamp. */
export function localParts(time) {
  const parts = Object.fromEntries(partsFormat.formatToParts(time).map(({ type, value }) => [type, value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
