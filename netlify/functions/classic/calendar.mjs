// Calendar views for the classic viewer: the same month, week, day and schedule
// views as mail/calendar-app.js, with every control a plain link.
import { ROW } from './data.mjs';
import { formatTime, hasDate, localParts } from './dates.mjs';
import { esc } from './sanitize.mjs';

const VIEWS = ['month', 'week', 'day', 'schedule'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EVENTS_PER_CELL = 3;

// Days are 'YYYY-MM-DD' strings, which sort correctly. UTC keeps the arithmetic free of time zones.
const toDate = (day) => new Date(`${day}T00:00:00Z`);
const toDay = (date) => date.toISOString().slice(0, 10);
const addDays = (day, count) => {
  const date = toDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return toDay(date);
};
const addMonths = (day, count) => {
  const date = toDate(day);
  return toDay(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1)));
};
const monthTitle = (day) => `${MONTHS[toDate(day).getUTCMonth()]} ${day.slice(0, 4)}`;
const dayTitle = (day) => `${MONTHS[toDate(day).getUTCMonth()]} ${toDate(day).getUTCDate()}`;
const hourTitle = (hour) => `${hour % 12 || 12}:00 ${hour < 12 ? 'AM' : 'PM'}`;

export function parseDay(value) {
  if (!/^(19|20)\d\d-\d\d-\d\d$/.test(value)) return null;
  const date = toDate(value);
  return !Number.isNaN(date.getTime()) && toDay(date) === value ? value : null;
}

/** Opens on the current month in 2001, like the main app, or else the nearest month with entries. */
function defaultDay(days, today) {
  const target = `2001-${today.slice(5) === '02-29' ? '02-28' : today.slice(5)}`;
  if (!days.length || days.some((day) => day.slice(0, 7) === target.slice(0, 7))) return target;
  const distance = (day) => Math.abs(toDate(day) - toDate(target));
  return days.reduce((best, day) => (distance(day) < distance(best) ? day : best));
}

/**
 * @param messages calendar entries as { row, id }
 * @param link(view) and message(id, view) return escaped URLs
 */
export function calendarView(messages, params, { link, message }) {
  const byDay = new Map();
  for (const { row, id } of messages) {
    const time = row[ROW.TIME];
    if (!hasDate(time)) continue;
    const { day, hour } = localParts(time);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ time, hour, id, subject: row[ROW.SUBJECT] });
  }
  for (const events of byDay.values()) events.sort((a, b) => a.time - b.time);
  const days = [...byDay.keys()].sort();
  const undated = messages.filter(({ row }) => !hasDate(row[ROW.TIME])).length;

  const view = VIEWS.includes(params.view) ? params.view : 'month';
  const day = parseDay(params.date) ?? defaultDay(days, localParts(Date.now()).day);
  const go = (nextView, date) => link({ view: nextView, date });
  const eventLink = (event, on) => `<a href="${message(event.id, { view, date: on })}">${esc(event.subject)}</a>`;

  // The period on screen, as [first, last] days
  const byMonth = view === 'month' || view === 'schedule';
  const weekStart = addDays(day, -toDate(day).getUTCDay());
  const [first, last] = byMonth ? [`${day.slice(0, 7)}-01`, addDays(addMonths(day, 1), -1)]
    : view === 'week' ? [weekStart, addDays(weekStart, 6)] : [day, day];
  const previous = byMonth ? addMonths(day, -1) : addDays(day, view === 'week' ? -7 : -1);
  const next = byMonth ? addMonths(day, 1) : addDays(day, view === 'week' ? 7 : 1);
  const title = byMonth ? monthTitle(day)
    : view === 'week' ? `${dayTitle(first)} - ${dayTitle(last)}, ${last.slice(0, 4)}` : `${dayTitle(day)}, ${day.slice(0, 4)}`;

  /** Up to three entries of a day, for the month and week grids. */
  const summary = (date, width) => {
    const events = byDay.get(date) ?? [];
    const shown = events.slice(0, EVENTS_PER_CELL).map((event) =>
      `<table class="fixed event" border="0" width="${width}" cellspacing="0" cellpadding="2"><tr><td><b>${formatTime(event.time)}</b><br>${eventLink(event, date)}</td></tr></table>`);
    if (events.length > EVENTS_PER_CELL) {
      shown.push(`<a class="small" href="${go('day', date)}">+${events.length - EVENTS_PER_CELL} more</a>`);
    }
    return shown.join('');
  };

  /** One row per hour, listing that hour's entries in full. */
  const hourly = (date, hours) => {
    const events = byDay.get(date) ?? [];
    return `<table class="fixed grid" border="0" width="518" cellspacing="0" cellpadding="8">${hours.map((hour) => {
      const lines = events.filter((event) => event.hour === hour)
        .map((event) => `<div class="event line">${formatTime(event.time)}: ${eventLink(event, date)}</div>`).join('');
      return `<tr><td class="label" width="84" align="right" valign="top" bgcolor="#f5f5f5">${hourTitle(hour)}</td><td width="399" valign="top">${lines || '<span class="note">-</span>'}</td></tr>`;
    }).join('\n')}</table>`;
  };

  const views = {
    month() {
      const cells = [];
      for (let i = 0; i < toDate(first).getUTCDay(); i++) cells.push(null);
      for (let date = first; date <= last; date = addDays(date, 1)) cells.push(date);
      while (cells.length % 7) cells.push(null);
      const width = 73;
      const rows = [];
      for (let i = 0; i < cells.length; i += 7) {
        rows.push(`<tr>${cells.slice(i, i + 7).map((date) => (date
          ? `<td height="44" align="center" valign="top"${date === day ? ' bgcolor="#e6f7ff"' : ''}><a class="daynumber" href="${go('day', date)}">${Number(date.slice(8))}</a>${summary(date, width - 8)}</td>`
          : '<td height="44">&nbsp;</td>')).join('')}</tr>`);
      }
      return `<table class="fixed grid" border="0" width="518" cellspacing="0" cellpadding="3">
<tr>${DAYS.map((name) => `<td class="label" width="${width - (name === 'Sat' ? 7 : 6)}" align="center">${name}</td>`).join('')}</tr>
${rows.join('\n')}
</table>`;
    },
    week() {
      const cell = (index, width) => {
        const date = addDays(weekStart, index);
        return `<td height="110" width="${width}" valign="top"><a class="daynumber" href="${go('day', date)}">${DAYS[index]}, ${dayTitle(date)}</a><br>${summary(date, width)}</td>`;
      };
      // Monday to Friday, then the weekend, as in the main app
      return `<table class="fixed grid" border="0" width="518" cellspacing="0" cellpadding="4"><tr>${[1, 2, 3, 4, 5].map((i) => cell(i, 94)).join('')}</tr></table>
<table class="fixed grid" border="0" width="518" cellspacing="0" cellpadding="4"><tr>${[6, 0].map((i) => cell(i, 249)).join('')}</tr></table>`;
    },
    day() {
      const hours = (byDay.get(day) ?? []).map((event) => event.hour);
      if (!hours.length) return '';
      const from = Math.min(8, ...hours);
      return hourly(day, Array.from({ length: Math.max(18, ...hours) - from + 1 }, (_, i) => from + i));
    },
    schedule() {
      return days.filter((date) => date >= first && date <= last).map((date) =>
        `<h3 class="label">${dayTitle(date)}, ${date.slice(0, 4)}</h3>${hourly(date, [...new Set(byDay.get(date).map((event) => event.hour))])}`).join('\n');
    },
  };

  // An empty period says where to find entries, instead of leaving people to page through months.
  let empty = '';
  if (!days.some((date) => date >= first && date <= last)) {
    const before = days.filter((date) => date < first).pop();
    const after = days.find((date) => date > last);
    const jump = (date, label) => (date ? ` &nbsp; <a href="${go(view, date)}">${label}: ${dayTitle(date)}, ${date.slice(0, 4)}</a>` : '');
    empty = `<p align="center" class="note">No entries in this ${byMonth ? 'month' : view}.${jump(before, 'Previous')}${jump(after, 'Next')}</p>`;
  }

  const button = (href, label, width, active = false) =>
    `<td class="button" width="${width}" height="25" align="center" bgcolor="${active ? '#ff9900' : '#0066cc'}"><a href="${href}">${label}</a></td>`;
  return `<table border="0" width="518" cellspacing="0" cellpadding="0"><tr>
${button(go(view, previous), '&lt;', 29)}
<td align="center" class="label" style="font-size:14px">${title}</td>
${button(go(view, next), '&gt;', 29)}
</tr></table>
<table border="0" width="518" cellspacing="0" cellpadding="0"><tr><td height="10" style="font-size:1px">&nbsp;</td></tr></table>
<table border="0" width="518" cellspacing="0" cellpadding="0"><tr>
${VIEWS.map((name) => button(go(name, day), name[0].toUpperCase() + name.slice(1), 119, name === view)).join('<td width="14">&nbsp;</td>')}
</tr></table>
<br>${empty}
${views[view]()}
${undated ? `<p class="note"><a href="${link({ view: 'undated' })}">${undated} more ${undated === 1 ? 'entry has' : 'entries have'} no recorded date</a></p>` : ''}`;
}
