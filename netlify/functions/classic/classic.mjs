// Server-rendered viewer for browsers that can't run the main app, such as
// Internet Explorer 6. No redirects and no cookies: state lives in the URL.
import { fetchAttachment, loadMailbox, loadMessage } from './data.mjs';
import { MAILBOXES } from './mailboxes.mjs';
import { errorPage, loginPage, mailboxPage, messagePage, progressPage } from './pages.mjs';

export const config = { path: ['/classic', '/classic/*'] };

const CACHED = {
  'Cache-Control': 'public, max-age=300',
  'Netlify-CDN-Cache-Control': 'public, max-age=86400, durable',
};
const html = (body, status = 200, headers = {}) => new Response(body, {
  status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...headers },
});

export default async function handler(request) {
  const { pathname, searchParams } = new URL(request.url);
  const route = pathname.replace(/^\/classic\/?/, '').replace(/\/$/, '');
  const get = (name) => searchParams.get(name) ?? '';

  if (route === '') return html(loginPage(), 200, CACHED);
  if (!['mail', 'message', 'attachment'].includes(route)) return html(errorPage('Page not found.'), 404);

  const username = get('username').trim().toLowerCase().replace(/@enron\.com$/, '');
  if (!MAILBOXES.has(username)) return html(loginPage('Unknown username. Try lay-k or skilling-j.'));

  try {
    if (route === 'mail') {
      const mailbox = await loadMailbox(username);
      const params = Object.fromEntries(['folder', 'q', 'sort', 'dir', 'page'].map((k) => [k, get(k)]));
      if (mailbox.done < mailbox.total) return html(progressPage(username, mailbox.done, mailbox.total, params));
      return html(mailboxPage(username, mailbox, params), 200, CACHED);
    }

    const [, part, row] = /^(\d{1,3})\.(\d{1,7})$/.exec(get('id')) ?? [];
    const email = part ? await loadMessage(username, Number(part), Number(row)) : null;
    if (!email) {
      return html(errorPage('Message not found. Open it again from the mailbox.', `/classic/mail?username=${username}`), 404);
    }

    if (route === 'message') {
      const params = Object.fromEntries(['id', 'folder', 'q', 'sort', 'dir', 'page'].map((k) => [k, get(k)]));
      return html(messagePage({ ...params, username }, email), 200, CACHED);
    }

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
