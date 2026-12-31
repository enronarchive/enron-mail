// HTML for the classic viewer. Everything here has to work in Internet Explorer 6:
// HTML 4 tables and forms, CSS 1, GIF/JPEG images, and no JavaScript.
import sanitizeHtml from 'sanitize-html';
import { ROW } from './data.mjs';

const PER_PAGE = 50;
const CALENDAR = 'calendar';
const SPECIAL = ['inbox', 'sent items', 'sent', 'all documents', 'all mail', 'all items'];

export const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const url = (page, params) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, value);
  }
  return esc(`/classic/${page}?${query}`);
};

// Enron was in Houston. The server's own time zone would be UTC.
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', year: 'numeric', month: 'short', day: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit',
});
const formatDate = (time, separator) => (time
  // Recent ICU puts a narrow no-break space before AM/PM, which IE6 draws as a box.
  ? `${dateFormat.format(time)}${separator}${timeFormat.format(time).replace(/\s/g, ' ')}`
  : 'Unknown date');

const mailboxTitle = (mailbox) => mailbox.split('-')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
const folderLeaf = (name) => name.split('/').filter(Boolean).pop() || 'Inbox';

const STYLE = `
body { margin: 8px; background-color: #ffffff; }
body, td, th, input { font-family: verdana, arial, helvetica, sans-serif; font-size: 11px; }
a { color: #0066cc; }
a:hover { color: #ff9900; }
img { border: 0; }
.side, .side a { color: #ffffff; font-size: 10px; }
.side a { text-decoration: none; }
.side a:hover { color: #ffffff; background-color: #ff9900; }
.side b { color: #ff9900; }
th { background-color: #0066cc; color: #ff9900; text-align: left; }
th a { color: #ff9900; }
.row td { border-bottom: 1px solid #e0e0e0; }
.row a { text-decoration: none; }
.label { font-weight: bold; color: #0066cc; }
.value { font-weight: bold; color: #ff9900; }
.note { color: #666666; }
`;

const page = (title, body, head = '') => `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<title>Enron WebMail: ${esc(title)}</title>
${head}<style type="text/css">${STYLE}</style>
</head>
<body bgcolor="#ffffff">
<div align="center">
<table border="0" width="727" cellspacing="0" cellpadding="0">
<tr><td><a href="/classic/"><img src="/src/topbar.jpg" width="727" height="93" border="0" alt="Enron WebMail"></a></td></tr>
<tr><td>
${body}
</td></tr>
<tr><td><img src="/src/bottombar.gif" alt=""></td></tr>
</table>
</div>
</body>
</html>`;

export function loginPage(error = '') {
  const label = 'color:#ff9900; font-family:arial; font-weight:bold;';
  const link = 'color:#ffffff; font-family:arial; font-weight:bold;';
  return page('Login', `<table border="0" width="727" cellspacing="0" cellpadding="0">
<tr>
<td valign="top" width="484" bgcolor="#0066cc"><img src="/src/home_hero.gif" width="484" height="380" alt=""></td>
<td width="1"><img src="/src/spacer.gif" width="1" height="380" alt=""></td>
<td valign="top" width="242" bgcolor="#0066cc" align="center">
<br><img src="/src/classic/home_existing.gif" alt="Existing users"><br><br>
<form action="/classic/mail" method="get">
<span style="${label}">Username</span><br>
<input type="text" name="username" size="12"> <span style="${link}">@enron.com</span><br><br>
<span style="${label}">Password</span><br>
<input type="password" size="25"><br><br>
<input type="image" src="/src/classic/home_login.gif" alt="Log in">
</form>
${error ? `<p style="${link}">${esc(error)}</p>` : ''}
<table border="0" width="242" cellspacing="0" cellpadding="0"><tr><td bgcolor="#ffffff"><img src="/src/spacer.gif" width="242" height="1" alt=""></td></tr></table>
<br><img src="/src/classic/home_new.gif" alt="New users"><br><br>
<a href="mailto:webmailaccess@enroncorp.com"><img src="/src/classic/home_request.gif" alt="Request access" border="0"></a>
<br><br>
<a style="${link}" href="/legal.html">Legal Notice</a>
</td>
</tr>
</table>`);
}

export function progressPage(mailbox, done, total, params) {
  const again = url('mail', { username: mailbox, ...params }); // IE6 resolves an empty href to the folder
  return page('Loading', `<div align="center"><br><br><br>
<b>Opening ${esc(mailboxTitle(mailbox))}...</b><br><br>
Prepared ${done} of ${total} parts. This only happens the first time a large mailbox is opened.<br><br>
<a href="${again}">Continue</a> if this page does not reload by itself.
<br><br><br></div>`, `<meta http-equiv="refresh" content="1;url=${again}">\n`);
}

export function errorPage(message, back = '/classic/') {
  return page('Error', `<div align="center"><br><br><br><b>${esc(message)}</b><br><br>
<a href="${back}">Go back</a><br><br><br></div>`);
}

const isCalendar = (name) => folderLeaf(name).toLowerCase() === CALENDAR;

/** Group messages by folder, merging parts. Calendar folders become one. */
function collect(mailbox) {
  const folders = new Map();
  mailbox.parts.forEach((part, p) => {
    part.rows.forEach((row, r) => {
      const name = part.folders[row[ROW.FOLDER]];
      const key = isCalendar(name) ? CALENDAR : name;
      if (!folders.has(key)) folders.set(key, []);
      folders.get(key).push({ row, id: `${p + 1}.${r}` });
    });
  });
  return folders;
}

function splitFolders(folders) {
  const special = [];
  const regular = [];
  const seen = new Set();
  for (const name of folders.keys()) {
    if (name === CALENDAR) continue;
    const leaf = folderLeaf(name).toLowerCase();
    if (SPECIAL.includes(leaf) && !seen.has(leaf)) {
      seen.add(leaf);
      special.push(name);
    } else {
      regular.push(name);
    }
  }
  const rank = (name) => SPECIAL.indexOf(folderLeaf(name).toLowerCase());
  special.sort((a, b) => rank(a) - rank(b));
  regular.sort((a, b) => folderLeaf(a).toLowerCase().localeCompare(folderLeaf(b).toLowerCase()));
  if (folders.has(CALENDAR)) special.push(CALENDAR);
  return { special, regular };
}

function sidebar(username, folders, groups, current, q) {
  const item = (name) => {
    const label = name === CALENDAR ? 'Calendar' : folderLeaf(name);
    const link = `<a href="${url('mail', { username, folder: name })}" title="${esc(name)}">${esc(label)}</a>`;
    return `<tr><td class="side"${name === current ? ' bgcolor="#ff9900"' : ''}>${link} (${folders.get(name).length})</td></tr>`;
  };
  return `<table border="0" width="170" cellspacing="0" cellpadding="4">
<tr><td class="side"><font size="2"><b>WebMail: ${esc(mailboxTitle(username))}</b></font></td></tr>
<tr><td class="side"><form action="/classic/mail" method="get" style="margin:0">
<input type="hidden" name="username" value="${esc(username)}"><input type="hidden" name="folder" value="${esc(current)}">
<input type="text" name="q" size="13" value="${esc(q)}"> <input type="submit" value="Go"><br>Search this folder
</form></td></tr>
${groups.special.map(item).join('\n')}
<tr><td class="side"><b>Folders</b></td></tr>
${groups.regular.map(item).join('\n')}
<tr><td class="side"><br><a href="/classic/">Log Off</a></td></tr>
</table>`;
}

const SORTS = {
  date: (m) => m.row[ROW.TIME],
  from: (m) => m.row[ROW.FROM].toLowerCase(),
  subject: (m) => m.row[ROW.SUBJECT].toLowerCase(),
};

export function mailboxPage(username, mailbox, params) {
  const folders = collect(mailbox);
  const groups = splitFolders(folders);
  const current = folders.has(params.folder)
    ? params.folder
    : groups.special.find((name) => name !== CALENDAR) ?? groups.regular[0] ?? CALENDAR;
  const q = params.q.trim();
  const sort = Object.hasOwn(SORTS, params.sort) ? params.sort : 'date';
  const dir = ['asc', 'desc'].includes(params.dir) ? params.dir : (sort === 'date' ? 'desc' : 'asc');

  let messages = folders.get(current) ?? [];
  if (q) {
    const term = q.toLowerCase();
    messages = messages.filter(({ row }) => row[ROW.SUBJECT].toLowerCase().includes(term)
      || row[ROW.FROM].toLowerCase().includes(term) || row[ROW.SEARCH].includes(term));
  }
  const value = SORTS[sort];
  const sign = dir === 'asc' ? 1 : -1;
  messages = messages.map((m) => ({ m, v: value(m) }))
    .sort((a, b) => (a.v < b.v ? -sign : a.v > b.v ? sign : 0)).map(({ m }) => m);

  const pages = Math.max(1, Math.ceil(messages.length / PER_PAGE));
  const current_page = Math.min(pages, Math.max(1, parseInt(params.page, 10) || 1));
  const view = { username, folder: current, q, sort, dir };

  const heading = (key, label, width) => {
    const next = sort === key ? (dir === 'asc' ? 'desc' : 'asc') : undefined;
    return `<th width="${width}"><a href="${url('mail', { ...view, sort: key, dir: next })}">${label}</a></th>`;
  };
  const rows = messages.slice((current_page - 1) * PER_PAGE, current_page * PER_PAGE).map(({ row, id }) => {
    const link = url('message', { username, id, ...(({ username: _, ...rest }) => rest)(view), page: current_page });
    return `<tr class="row"><td valign="top">${esc(row[ROW.FROM] || 'Unknown')}</td>
<td valign="top"><a href="${link}">${esc(row[ROW.SUBJECT] || '(No Subject)')}</a>${row[ROW.ATTACHMENTS] ? ' <span class="value">@</span>' : ''}</td>
<td valign="top" align="right" class="note" nowrap>${formatDate(row[ROW.TIME], '<br>')}</td></tr>`;
  }).join('\n');

  const nav = (target, image, alt) => (target >= 1 && target <= pages
    ? `<a href="${url('mail', { ...view, page: target })}"><img src="/src/classic/${image}.gif" alt="${alt}" border="0"></a>` : '&nbsp;');
  const jump = Object.entries(view).filter(([, v]) => v !== '')
    .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('');

  const content = `${q ? `<p>${messages.length} result${messages.length === 1 ? '' : 's'} found for &quot;${esc(q)}&quot;.
<a href="${url('mail', { username, folder: current })}">Clear search</a></p>` : ''}
${messages.length ? `<table border="0" width="525" cellspacing="0" cellpadding="5">
<tr>${heading('from', 'From', 140)}${heading('subject', 'Subject', 285)}${heading('date', 'Date', 100)}</tr>
${rows}
</table>
<br>
<table border="0" width="525" cellspacing="0" cellpadding="3">
<tr><td width="50%" align="right">${nav(current_page - 1, 'previous_on', 'Previous')}</td><td width="50%">${nav(current_page + 1, 'next_on', 'Next')}</td></tr>
<tr><td colspan="2" align="center" class="note"><form action="/classic/mail" method="get" style="margin:0">${jump}
Page ${current_page} of ${pages} (${messages.length} messages) &nbsp; <input type="text" name="page" size="4"> <input type="submit" value="Go"></form></td></tr>
</table>` : '<p align="center" class="note">No messages found.</p>'}`;

  return page(mailboxTitle(username), `<table border="0" width="727" cellspacing="0" cellpadding="0">
<tr><td valign="top" width="180" bgcolor="#0066cc">${sidebar(username, folders, groups, current, q)}</td>
<td width="11"><img src="/src/spacer.gif" width="11" height="1" alt=""></td>
<td valign="top" width="536"><br>${content}<br></td></tr>
</table>`);
}

// Rebuilds the markup from an allowlist. No style attributes: IE6 runs script in CSS.
const SANITIZE = {
  allowedTags: ['a', 'b', 'i', 'u', 'em', 'strong', 'font', 'p', 'br', 'hr', 'div', 'span', 'center', 'pre', 'tt',
    'code', 'blockquote', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
    'caption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'sub', 'sup', 'small', 'big', 'strike'],
  allowedAttributes: {
    a: ['href'], font: ['color', 'size', 'face'], p: ['align'], div: ['align'], ol: ['type', 'start'],
    table: ['border', 'cellpadding', 'cellspacing', 'bgcolor', 'align', 'width'],
    tr: ['align', 'valign', 'bgcolor'], td: ['align', 'valign', 'bgcolor', 'colspan', 'rowspan', 'width'],
    th: ['align', 'valign', 'bgcolor', 'colspan', 'rowspan', 'width'],
  },
  allowedSchemes: ['http', 'https', 'ftp', 'mailto'],
  allowProtocolRelative: false,
  nonTextTags: ['script', 'style', 'title', 'textarea', 'option', 'noscript'],
};
export const cleanBody = (html) => sanitizeHtml(html || '', SANITIZE);

const people = (value) => (Array.isArray(value) ? value : value ? [value] : [])
  .map((p) => p.name || p.email).filter(Boolean).join('; ');

export function messagePage(params, email) {
  const { username, id } = params;
  const back = url('mail', {
    username, folder: params.folder, q: params.q, sort: params.sort, dir: params.dir, page: params.page,
  });
  const line = (label, html, cls = '') => (html
    ? `<tr><td valign="top" width="90" class="label">${label}:</td><td valign="top"${cls && ` class="${cls}"`}>${html}</td></tr>` : '');
  const attachments = (Array.isArray(email.attachments) ? email.attachments : []).map((a, i) =>
    `<a href="${url('attachment', { username, id, a: i })}">${esc(a.filename || a.name || 'attachment')}</a> (${Math.max(1, Math.round((a.size || 0) / 1024))} KB)`);

  return page(email.subject || '(No Subject)', `<br><a href="${back}"><img src="/src/classic/back_off.gif" alt="Go Back" border="0"></a><br><br>
<table border="0" width="727" cellspacing="0" cellpadding="4" bgcolor="#f5f5f5">
${line('From', esc(people(email.from) || 'Unknown'), 'value')}
${line('To', esc(people(email.to) || 'Unknown'))}
${line('Cc', esc(people(email.cc)))}
${line('Date', formatDate(Date.parse(email.date) || 0, ' | '))}
${line('Subject', esc(email.subject || '(No Subject)'), 'value')}
${line('Attachments', attachments.join('<br>'))}
</table>
<br>
<table border="0" width="727" cellspacing="0" cellpadding="10"><tr><td>${cleanBody(email.body) || '<i>(No content)</i>'}</td></tr></table>
<br>`);
}
