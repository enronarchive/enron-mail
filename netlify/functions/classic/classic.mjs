// Server-rendered viewer for browsers that can't run the main app, such as
// Internet Explorer 6. No redirects and no cookies: state lives in the URL.
import { fetchAttachment, loadMailbox, loadMessage } from './data.mjs';
import { parseDay } from './calendar.mjs';
import { dayStart } from './dates.mjs';
import { MAILBOXES } from './mailboxes.mjs';
import {
  changelogPage, errorPage, loginPage, mailboxPage, messagePage, progressPage, searchPage,
} from './pages.mjs';
import { runSearch } from './search.mjs';

export const config = { path: ['/classic', '/classic/*'] };

const CACHED = {
  'Cache-Control': 'public, max-age=300',
  'Netlify-CDN-Cache-Control': 'public, max-age=86400, durable',
};
const html = (body, status = 200, headers = {}) => new Response(body, {
  status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...headers },
});

/** Accepts 10/22/2001 as well as 2001-10-22. Undefined when empty, null when not a date. */
function readDay(value) {
  if (!value) return undefined;
  const [, month, day, year] = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value) ?? [];
  return parseDay(year ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : value);
}

async function search(searchParams) {
  const names = [...MAILBOXES];
  const form = Object.fromEntries(['q', 'from', 'to', 'files', 'type', 'page', 'open', 'view', 'date', 'stop']
    .map((name) => [name, (searchParams.get(name) ?? '').trim().slice(0, 200)]));

  // Mailboxes are sent as their positions in the list, because IE6 can't open URLs over 2083
  // characters. The form repeats the field; links join the numbers. None or all means every mailbox.
  const picked = new Set(searchParams.getAll('m').join('.').split('.').filter(Boolean).map((i) => names[i]).filter(Boolean));
  const mailboxes = picked.size ? names.filter((name) => picked.has(name)) : names;
  form.m = mailboxes.length < names.length ? mailboxes.map((name) => names.indexOf(name)).join('.') : '';
  const show = (outcome, headers) => html(searchPage(MAILBOXES, form, new Set(mailboxes), outcome), 200, headers);

  const from = readDay(form.from);
  const to = readDay(form.to);
  if (from === null || to === null) return show({ error: 'Please enter dates as mm/dd/yyyy, for example 10/22/2001' });
  if (!form.q && !from && !to) {
    return searchParams.has('q') ? show({ error: 'Please enter a search term or a date range' }) : show(null, CACHED);
  }
  const outcome = await runSearch({
    term: form.q.toLowerCase(),
    mailboxes,
    from: from && dayStart(from),
    to: to && dayStart(new Date(Date.parse(`${to}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)),
    attachments: Boolean(form.files),
    calendar: form.type === 'calendar',
  }, form.stop ? 0 : undefined);
  return show(outcome, outcome.finished ? CACHED : {});
}

export default async function handler(request) {
  const { pathname, searchParams } = new URL(request.url);
  const route = pathname.replace(/^\/classic\/?/, '').replace(/\/$/, '');
  const get = (name) => searchParams.get(name) ?? '';

  if (route === '') return html(loginPage(), 200, CACHED);
  if (route === 'search') {
    try {
      return await search(searchParams);
    } catch (error) {
      console.error('classic/search failed:', error);
      return html(errorPage('The search could not be completed. Please try again in a moment.', '/classic/search'), 502);
    }
  }
  if (route === 'changelog') {
    const file = await fetch(new URL('/CHANGELOG.md', request.url));
    return file.ok ? html(changelogPage(await file.text()), 200, CACHED) : html(errorPage('Changelog not available.'), 502);
  }
  if (!['mail', 'message', 'attachment'].includes(route)) return html(errorPage('Page not found.'), 404);

  const username = get('username').trim().toLowerCase().replace(/@enron\.com$/, '');
  if (!MAILBOXES.has(username)) return html(loginPage('Unknown username. Try lay-k.'));

  try {
    let mailbox;
    const params = Object.fromEntries(['folder', 'q', 'sort', 'dir', 'page', 'all', 'view', 'date', 's'].map((k) => [k, get(k)]));
    if (route !== 'attachment') {
      mailbox = await loadMailbox(username);
      if (mailbox.done < mailbox.total) {
        return html(progressPage(username, mailbox.done, mailbox.total, route, { ...params, id: get('id') }));
      }
    }
    if (route === 'mail') return html(mailboxPage(username, mailbox, params), 200, CACHED);

    const [, part, row] = /^(\d{1,3})\.(\d{1,7})$/.exec(get('id')) ?? [];
    const email = part ? await loadMessage(username, Number(part), Number(row)) : null;
    if (!email) {
      return html(errorPage('Message not found. Open it again from the mailbox.', `/classic/mail?username=${username}`), 404);
    }

    if (route === 'message') return html(messagePage(username, mailbox, { ...params, id: get('id') }, email), 200, CACHED);

    const attachment = email.attachments?.[get('a')];
    const file = attachment?.path ? await fetchAttachment(username, attachment.path) : null;
    if (!file?.ok) return html(errorPage('Attachment not available.'), 404);
    // Always a download: email attachments must never render as pages on this site.
    const name = String(attachment.filename || attachment.name || 'attachment').replace(/[^\w .()-]/g, '_');
    const headers = {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${name}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=300',
    };
    return new Response(file.body, { headers });
  } catch (error) {
    console.error(`classic/${route} failed for ${username}:`, error);
    return html(errorPage('The mail server could not be reached. Please try again in a moment.'), 502);
  }
}
