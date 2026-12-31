// HTML for the classic viewer. Everything here has to work in Internet Explorer 6:
// HTML 4 tables and forms, simple CSS and GIF/JPEG images. Nothing may depend on JavaScript.
import { calendarView } from './calendar.mjs';
import { ROW } from './data.mjs';
import { formatDate, hasDate } from './dates.mjs';
import { cleanBody, esc } from './sanitize.mjs';

const PER_PAGE = 50;
const CALENDAR = 'calendar';
const ALL = '*'; // folder value meaning the whole mailbox
const SPECIAL = ['inbox', 'sent items', 'sent', 'all documents', 'all mail', 'all items'];

const url = (page, params) => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, value);
  }
  return esc(`/classic/${page}?${query}`);
};

const capitalize = (word) => word.charAt(0).toUpperCase() + word.slice(1);
const loginName = (mailbox) => mailbox.split('-').map(capitalize).join(' ');

/** The owner's real name, taken from mail they sent (as in mailbox-app.js). */
function mailboxTitle(username, mailbox) {
  const [last, initial = ''] = username.replace(/\d+$/, '').split('-');
  for (const part of mailbox.parts) {
    const sent = part.folders.map((name) => name.toLowerCase().includes('sent'));
    for (const row of part.rows) {
      if (!sent[row[ROW.FOLDER]]) continue;
      const words = row[ROW.FROM].split('@')[0].replace(/,/g, ' ').split(/[\s.]+/).filter(Boolean);
      if (words.length < 2) continue;
      const [a, b] = words.map((word) => word.toLowerCase());
      if (a.startsWith(last) && b.startsWith(initial)) return `${capitalize(words[1])} ${capitalize(words[0])}`;
      if (b.startsWith(last) && a.startsWith(initial)) return `${capitalize(words[0])} ${capitalize(words[1])}`;
    }
  }
  return loginName(username);
}
const folderLeaf = (name) => name.split('/').filter(Boolean).pop() || 'Inbox';

// IE6 uses the CSS content-box model here, so padding adds to widths and heights.
const STYLE = `
body { margin: 8px; background-color: #ffffff; }
body, td, th, input, select { font-family: verdana, arial, helvetica, sans-serif; font-size: 11px; }
a { color: #0066cc; }
a:hover { color: #ff9900; }
img { border: 0; }
form { margin: 0; }
.block { display: block; }
.fixed { table-layout: fixed; }
.fixed td, .fixed th { word-wrap: break-word; }
.home td { font-family: arial, helvetica, sans-serif; font-size: 16px; color: #ffffff; }
.home td.login { color: #ff9900; font-weight: bold; }
.home td.links, .home td.links a { font-size: 13px; font-weight: bold; color: #ffffff; }
.home input.text { height: 15px; padding: 1px 2px; font-family: arial, helvetica, sans-serif; font-size: 13px; }
.side td, .side a { color: #ffffff; font-size: 10px; text-decoration: none; }
.side td.hint { color: #ccddff; font-size: 9px; }
.side td.more { text-align: center; }
.side td.more a { color: #ff9900; }
.side a.item { display: block; width: 147px; padding: 5px 8px; }
.side a.item:hover, .side a.current { background-color: #ff9900; }
.side a.current { font-weight: bold; }
.side a .count { float: right; color: #ccddff; font-size: 9px; font-weight: normal; }
.side td.more a:hover { text-decoration: underline; }
.side input { width: 151px; padding: 5px; border: 1px solid #004488; font-size: 10px; }
.list { border: 1px solid #e0e0e0; }
.list th { background-color: #0066cc; color: #ff9900; text-align: left; }
.list th a { color: #ff9900; text-decoration: none; }
.list td { border-bottom: 1px solid #e0e0e0; }
.list td a { font-weight: bold; text-decoration: none; }
.list td a:visited { font-weight: normal; }
.grid { border-top: 1px solid #cccccc; border-left: 1px solid #cccccc; }
.grid td { border-right: 1px solid #cccccc; border-bottom: 1px solid #cccccc; }
.grid .event { margin-top: 3px; background-color: #fffbe6; border-left: 4px solid #ff9900; }
.grid .event td { border: 0; text-align: left; font-size: 10px; }
.grid .line { padding: 2px 6px; }
.event b { color: #0066cc; }
.event a { color: #333333; text-decoration: none; }
.daynumber { font-size: 13px; font-weight: bold; text-decoration: none; }
.small { font-size: 10px; }
.button a { display: block; width: 100%; line-height: 25px; color: #ffffff; font-size: 13px; text-decoration: none; }
.button a:hover { background-color: #ff9900; color: #ffffff; }
.filters td { color: #ffffff; font-size: 10px; font-weight: bold; }
.filters input.field { width: 151px; padding: 5px; border: 1px solid #0066cc; font-size: 11px; }
.filters a.field { display: block; width: 151px; padding: 5px; background-color: #ffffff; border: 1px solid #0066cc; color: #333333; font-size: 11px; font-weight: normal; }
.filters input.check { width: 13px; height: 13px; padding: 0; border: 0; background-color: transparent; }
.filters .boxes { width: 151px; height: 188px; overflow: auto; padding: 5px; margin-top: 5px; background-color: #ffffff; border: 1px solid #0066cc; color: #333333; font-weight: normal; }
.filters .boxes a { color: #ff9900; text-decoration: underline; }
.filters input.go, .filters a.cancel { width: 163px; height: 34px; padding: 0; border: 0; background-color: #ff9900; color: #ffffff; font-size: 12px; font-weight: bold; cursor: pointer; }
.filters a.cancel { display: block; line-height: 34px; background-color: #cccccc; color: #333333; text-align: center; text-decoration: none; }
.filters a.cancel:hover { background-color: #999999; color: #ffffff; }
.status { background-color: #f5f5f5; border: 1px solid #cccccc; }
.status td { color: #0066cc; font-weight: bold; }
.result { border: 1px solid #e0e0e0; background-color: #ffffff; margin-bottom: 10px; cursor: pointer; }
.result td { color: #333333; line-height: 16px; }
.result a { font-size: 13px; font-weight: bold; text-decoration: none; }
.result .note { padding: 5px 0; }
.badge { padding: 2px 8px; background-color: #ff9900; color: #ffffff; font-size: 10px; font-weight: bold; }
.folder { background-color: #0066cc; }
.hit { background-color: #ffff00; font-weight: bold; }
.box { border: 1px solid #cccccc; }
.label { font-weight: bold; color: #0066cc; }
.value { font-weight: bold; color: #ff9900; }
.note { color: #666666; }
.file { background-color: #0066cc; color: #ffffff; padding: 4px 8px; text-decoration: none; line-height: 26px; }
a.file:hover { background-color: #ff9900; color: #0066cc; }
/* Picture buttons: see pictureLink() */
a.tool, a.nav { display: block; position: relative; overflow: hidden; }
a.tool { width: 103px; height: 18px; }
a.nav { width: 133px; height: 29px; }
a.tool img, a.nav img { position: absolute; left: 0; top: 0; }
`;

// Pure ASCII output: proxies that re-encode pages for old browsers can't garble it.
const ascii = (html) => html.replace(/[^\x00-\x7f]/gu, (char) => `&#${char.codePointAt(0)};`);

const spacer = (width, height) => `<img class="block" src="/src/spacer.gif" width="${width}" height="${height}" alt="">`;
const gap2 = (height) => `<tr><td colspan="2" height="${height}">${spacer(1, height)}</td></tr>`;
const gap = (height) => `<tr><td height="${height}">${spacer(1, height)}</td></tr>`;

/** Page frame. `rows` are rows of the 727px layout table. */
const page = (title, rows, head = '') => ascii(`<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">
<html>
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<title>Enron WebMail: ${esc(title)}</title>
${head}<style type="text/css">${STYLE}</style>
</head>
<body bgcolor="#ffffff">
<div align="center">
<table border="0" width="727" cellspacing="0" cellpadding="0">
<tr><td colspan="5"><a href="/classic/"><img class="block" src="/src/topbar.jpg" width="727" height="93" border="0" alt="Enron WebMail"></a></td></tr>
${rows}
<tr><td colspan="5"><img class="block" src="/src/bottombar.gif" width="727" height="28" alt=""></td></tr>
</table>
</div>
</body>
</html>`);

const plainPage = (title, body, head) => page(title, `<tr><td colspan="5" align="left"><br>${body}<br></td></tr>`, head);

export function loginPage(error = '') {
  const line = `<tr><td bgcolor="#ffffff" height="1">${spacer(242, 1)}</td></tr>`;
  const row = (height, content, cls = '') => `<tr><td height="${height}" align="center"${cls && ` class="${cls}"`}>${content}</td></tr>`;
  return page('Login', `<tr><td colspan="5" bgcolor="#ffffff" height="1">${spacer(727, 1)}</td></tr>
<tr><td colspan="5"><table class="home" border="0" width="727" cellspacing="0" cellpadding="0">
<tr>
<td valign="top" width="484" bgcolor="#0066cc"><img class="block" src="/src/home_hero.gif" width="484" height="383" alt=""></td>
<td valign="top" width="1" bgcolor="#ffffff">${spacer(1, 389)}</td>
<td valign="top" width="242" bgcolor="#0066cc"><table border="0" width="242" cellspacing="0" cellpadding="0">
<tr><td height="215" valign="top" align="center"><form action="/classic/mail" method="get"><table border="0" width="242" cellspacing="0" cellpadding="0">
${gap(18)}
${row(20, '<img class="block" src="/src/classic/home_existing.gif" width="206" height="20" alt="Existing users">')}
${error ? row(18, `<font size="1">${esc(error)}</font>`) : gap(18)}
${row(18, 'Username', 'login')}
${row(22, '<input class="text" type="text" name="username" style="width:97px"> @enron.com')}
${gap(17)}
${row(18, 'Password', 'login')}
${row(22, '<input class="text" type="password" style="width:217px">')}
${gap(17)}
${row(29, '<input type="image" src="/src/classic/home_login.gif" alt="Log in">')}
</table></form></td></tr>
${line}
<tr><td height="103" valign="top" align="center"><table border="0" width="242" cellspacing="0" cellpadding="0">
${gap(18)}
${row(20, '<img class="block" src="/src/classic/home_new.gif" width="206" height="20" alt="New users">')}
${gap(18)}
${row(29, '<a href="mailto:webmailaccess@enroncorp.com"><img class="block" src="/src/classic/home_request.gif" width="133" height="29" alt="Request access" border="0"></a>')}
</table></td></tr>
${line}
<tr><td class="links" height="69" align="center"><a href="/classic/search">Search |</a> <a href="/legal.html">Legal Notice |</a> <a href="/classic/changelog">Changelog |</a><br><a href="http://archive.enroncorp.com">About</a></td></tr>
</table></td>
</tr>
</table></td></tr>`);
}

/** Renders the small subset of Markdown that CHANGELOG.md uses. */
export function changelogPage(markdown) {
  const inline = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/`(.+?)`/g, '<tt>$1</tt>');
  const body = markdown.split(/\r?\n/).map((text) => {
    const [, hashes, heading] = /^(#+) (.*)/.exec(text) ?? [];
    if (heading) return hashes.length === 1 ? `<h2 class="label">${inline(heading)}</h2>` : `<h3 class="value">${inline(heading)}</h3>`;
    if (/^---+$/.test(text)) return '<hr size="1">';
    if (/^\s*- /.test(text)) return `<li>${inline(text.replace(/^\s*- /, ''))}</li>`;
    return text.trim() ? `<p>${inline(text)}</p>` : '';
  }).join('\n').replace(/(?:<li>.*<\/li>\n*)+/g, (items) => `<ul>${items}</ul>\n`);
  return plainPage('Changelog', `${body}<p><a href="/classic/">Back to login</a></p>`);
}

export function progressPage(username, done, total, route, params) {
  const again = url(route, { username, ...params }); // IE6 resolves an empty href to the folder
  return plainPage('Loading', `<div align="center"><br><br>
<b>Opening ${esc(loginName(username))}...</b><br><br>
Prepared ${done} of ${total} parts. This only happens the first time a large mailbox is opened.<br><br>
<a href="${again}">Continue</a> if this page does not reload by itself.
<br><br></div>`, `<meta http-equiv="refresh" content="1;url=${again}">\n`);
}

export function errorPage(message, back = '/classic/') {
  return plainPage('Error', `<div align="center"><br><br><b>${esc(message)}</b><br><br>
<a href="${back}">Go back</a><br><br></div>`);
}

const isCalendar = (name) => folderLeaf(name).toLowerCase() === CALENDAR;

/** Group messages by folder, merging parts. Calendar folders become one, without repeats. */
function collect(mailbox) {
  const folders = new Map();
  const events = new Set();
  mailbox.parts.forEach((part, p) => {
    part.rows.forEach((row, r) => {
      const name = part.folders[row[ROW.FOLDER]];
      let key = name;
      if (isCalendar(name)) {
        key = CALENDAR;
        const subject = row[ROW.SUBJECT].trim().toLowerCase();
        const event = `${Math.floor(row[ROW.TIME] / 60000)}|${subject}|${row[ROW.FROM].toLowerCase()}`;
        if (/^[*\s]*$/.test(subject) || subject === '(no subject)' || events.has(event)) return;
        events.add(event);
      }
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
  const rank = (name) => ['inbox', 'sent'].findIndex((word) => folderLeaf(name).toLowerCase().includes(word)) >>> 0;
  special.sort((a, b) => rank(a) - rank(b));
  regular.sort((a, b) => folderLeaf(a).toLowerCase().localeCompare(folderLeaf(b).toLowerCase()));
  if (folders.has(CALENDAR)) special.push(CALENDAR);
  return { special, regular };
}

const FOLDERS_SHOWN = 10;

/** The frame with a mailbox's folders in the sidebar, for the message list and message pages. */
function mailboxFrame(title, username, mailbox, folders, params, content) {
  const { special, regular } = splitFolders(folders);
  const current = params.folder;
  const rule = `<tr><td colspan="2" height="21"><table border="0" width="163" cellspacing="0" cellpadding="0"><tr><td bgcolor="#ff9900" height="1">${spacer(163, 1)}</td></tr></table></td></tr>`;
  const between = `<tr><td colspan="2" height="3">${spacer(1, 3)}</td></tr>`;
  const entry = (href, label, count = '', extra = '') => `<tr><td colspan="2"><a class="item${extra}" href="${href}">${
    count && `<span class="count">${count}</span>`}${label}</a></td></tr>${between}`;
  const folder = (name) => entry(
    url('mail', { username, folder: name, all: params.all }),
    esc(name === CALENDAR ? 'Calendar' : folderLeaf(name)),
    `(${folders.get(name).length})`, name === current ? ' current' : '',
  );
  const extra = regular.length - FOLDERS_SHOWN;
  const expanded = extra <= 0 || params.all || regular.indexOf(current) >= FOLDERS_SHOWN;
  const toggle = extra > 0 && regular.indexOf(current) < FOLDERS_SHOWN
    ? `<tr><td class="more" colspan="2" height="20"><a href="${url('mail', { username, folder: current, all: expanded ? '' : 1 })}">${expanded ? '- Show Less' : `+ Show More (${extra} more)`}</a></td></tr>` : '';

  return frame(title, `<tr><td colspan="2" height="38" valign="middle"><b style="font-size:12px">WebMail: ${esc(mailboxTitle(username, mailbox))}</b></td></tr>
<tr><td colspan="2"><form action="/classic/mail" method="get"><input type="hidden" name="username" value="${esc(username)}"><input type="hidden" name="folder" value="${esc(current)}"><input type="text" name="q" value="${esc(params.q)}" title="Search emails"></form></td></tr>
<tr><td class="hint" colspan="2" height="22">Type and press Enter to search</td></tr>
${entry('#', 'Compose')}
${rule}
${special.map(folder).join('\n')}
<tr><td colspan="2" height="24"><b>Folders</b></td></tr>
${(expanded ? regular : regular.slice(0, FOLDERS_SHOWN)).map(folder).join('\n')}
${toggle ? rule + toggle : ''}
${rule}
${entry(url('search', { username }), 'Comprehensive Search')}
${entry('mailto:webmailhelp@enroncorp.com', 'Help')}
${entry('/classic/', 'Log Off')}`, content);
}

/** Blue sidebar, white content area and pinstripes. `sidebar` is rows of a two-column table. */
function frame(title, sidebar, content, head = '') {
  const pin = `<td valign="top" width="1" bgcolor="#0066cc" rowspan="2">${spacer(1, 1)}</td>`;
  return page(title, `<tr><td colspan="5" bgcolor="#0066cc" height="1">${spacer(727, 1)}</td></tr>
<tr>
${pin}
<td valign="top" width="180" bgcolor="#0066cc" align="left"><table class="side" border="0" width="180" cellspacing="0" cellpadding="0"><tr>
<td width="10">${spacer(10, 1)}</td>
<td valign="top" width="163"><table class="fixed" border="0" width="163" cellspacing="0" cellpadding="0">
<tr><td width="115" height="1">${spacer(115, 1)}</td><td width="48">${spacer(48, 1)}</td></tr>
${sidebar}
</table></td>
<td width="7">${spacer(7, 1)}</td></tr></table><br></td>
${pin}
<td valign="top" align="left" width="544" rowspan="2" style="padding:20px 13px">${content}</td>
${pin}
</tr>
<tr><td valign="bottom" width="180" bgcolor="#0066cc"><img class="block" src="/src/navimage.gif" alt=""></td></tr>
<tr><td colspan="5" bgcolor="#0066cc" height="1">${spacer(727, 1)}</td></tr>`, head);
}

const SORTS = {
  date: (m) => m.row[ROW.TIME],
  from: (m) => m.row[ROW.FROM].toLowerCase(),
  subject: (m) => m.row[ROW.SUBJECT].toLowerCase(),
};

/**
 * A picture button: `kind` sets its size, `name` its image. The image stacks the normal, hover
 * and pressed states, and slides behind the link's window. This is the only script in these
 * pages, and the buttons work without it. CSS can't do it reliably in IE6, which re-requests
 * background images on every hover and doesn't dependably apply "a:hover img" rules.
 */
const pictureLink = (href, kind, name, label, pressed = false) => {
  const [width, height] = kind === 'tool' ? [103, 18] : [133, 29];
  const rest = pressed ? 2 : 0;
  const show = (state) => `this.firstChild.style.top='${-state * height}px'`;
  return `<a class="${kind}" href="${href}" title="${label}" onmouseover="${show(pressed ? 2 : 1)}" onmouseout="${show(rest)}" onmousedown="${show(2)}" onmouseup="${show(pressed ? 2 : 1)}"><img src="/src/classic/${name}.gif" style="top:${-rest * height}px" width="${width}" height="${height * 3}" alt="${label}" border="0"></a>`;
};

/** Previous and Next buttons, and a box to jump to a page. */
function paging(route, view, number, pages, summary) {
  const nav = (target, name, alt) => (target >= 1 && target <= pages
    ? pictureLink(url(route, { ...view, page: target }), 'nav', name, alt)
    : `<img class="block" src="/src/classic/${name}_off.gif" width="133" height="29" alt="">`);
  const hidden = Object.entries(view).filter(([, v]) => v)
    .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('');
  return `<div align="center"><table border="0" cellspacing="0" cellpadding="4"><tr><td>${nav(number - 1, 'previous', 'Previous')}</td><td>${nav(number + 1, 'next', 'Next')}</td></tr></table>
<form action="/classic/${route}" method="get">${hidden}
<span class="note">Page ${number} of ${pages} (${summary})</span> &nbsp; <input type="text" name="page" size="6" title="Type a page number and press Enter"></form></div>`;
}

/** The folder to show: the one asked for, or else the inbox. */
function pickFolder(folders, wanted) {
  if (wanted === ALL || folders.has(wanted)) return wanted;
  const { special, regular } = splitFolders(folders);
  return special.find((name) => name !== CALENDAR) ?? regular[0] ?? CALENDAR;
}

export function mailboxPage(username, mailbox, params) {
  const folders = collect(mailbox);
  const current = pickFolder(folders, params.folder);
  const q = params.q.trim();
  const sort = Object.hasOwn(SORTS, params.sort) ? params.sort : 'date';
  const dir = ['asc', 'desc'].includes(params.dir) ? params.dir : (sort === 'date' ? 'desc' : 'asc');

  let messages = (current === ALL ? [...folders.values()].flat() : folders.get(current)) ?? [];
  const undated = current === CALENDAR && params.view === 'undated';
  if (current === CALENDAR && !q && !undated) {
    const base = { username, folder: CALENDAR, all: params.all };
    const calendar = calendarView(messages, params, {
      link: (view) => url('mail', { ...base, ...view }),
      message: (id, view) => url('message', { ...base, ...view, id }),
    });
    return mailboxFrame('Calendar', username, mailbox, folders, { ...params, q, folder: current }, calendar);
  }
  if (undated) messages = messages.filter(({ row }) => !hasDate(row[ROW.TIME]));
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
  const number = Math.min(pages, Math.max(1, parseInt(params.page, 10) || 1));
  const view = { username, folder: current, q, sort, dir, all: params.all, view: undated ? 'undated' : '' };

  const heading = (key, label, width) => {
    const next = sort === key ? (dir === 'asc' ? 'desc' : 'asc') : undefined;
    return `<th width="${width}"><a href="${url('mail', { ...view, sort: key, dir: next })}">${label}</a></th>`;
  };
  const rows = messages.slice((number - 1) * PER_PAGE, number * PER_PAGE).map(({ row, id }) =>
    `<tr class="row"><td valign="top">${esc(row[ROW.FROM] || 'Unknown')}</td>
<td valign="top"><a href="${url('message', { ...view, id, page: number })}">${esc(row[ROW.SUBJECT] || '(No Subject)')}</a>${row[ROW.ATTACHMENTS] ? ' <span class="value">@</span>' : ''}</td>
<td valign="top" align="right" class="note" nowrap>${formatDate(row[ROW.TIME], '<br>')}</td></tr>`).join('\n');

  const content = `${undated ? `<p><b>Calendar entries with no recorded date</b> - <a href="${url('mail', { username, folder: CALENDAR })}">Back to calendar</a></p>` : ''}
${q ? `<table class="box" border="0" width="518" cellspacing="0" cellpadding="8" bgcolor="#e8f4f8"><tr><td>${messages.length} result${messages.length === 1 ? '' : 's'} found for &quot;${esc(q)}&quot;
- <a href="${url('mail', { username, folder: current === ALL ? '' : current })}">Clear search</a></td></tr></table><br>` : ''}
${messages.length ? `<table class="fixed list" border="0" width="518" cellspacing="0" cellpadding="6">
<tr>${heading('from', 'From', 148)}${heading('subject', 'Subject', 249)}${heading('date', 'Date', 83)}</tr>
${rows}
</table>
<br>
${paging('mail', view, number, pages, `${messages.length} emails`)}`
    : '<p align="center" class="note"><i>No emails found</i></p>'}`;

  return mailboxFrame(mailboxTitle(username, mailbox), username, mailbox, folders, { ...params, q, folder: current }, content);
}

const people = (value) => (Array.isArray(value) ? value : value ? [value] : [])
  .map((p) => p.name || p.email).filter(Boolean).join('; ');

const fileType = (name) => {
  const ext = name.split('.').pop().toLowerCase();
  const types = {
    IMG: 'jpg jpeg png gif bmp', PDF: 'pdf', DOC: 'doc docx', XLS: 'xls xlsx csv', PPT: 'ppt pptx', ZIP: 'zip rar 7z tar gz', TXT: 'txt log md',
  };
  return Object.keys(types).find((type) => types[type].split(' ').includes(ext)) ?? 'FILE';
};

export function messagePage(username, mailbox, params, email) {
  const { id, s: _, ...view } = params;
  const folders = collect(mailbox);
  const folder = pickFolder(folders, params.folder || email.folder);
  // Messages opened from search results go back to those results
  const back = params.s ? url('search', Object.fromEntries(new URLSearchParams(params.s))) : url('mail', { username, ...view, folder });
  const permalink = !params.folder; // opened by its permalink: leave that button pressed, as the main app does
  const tool = (name, label, href, pressed = false) =>
    `<td width="25%" align="center"><table border="0" cellspacing="0" cellpadding="0"><tr><td>${pictureLink(href, 'tool', name, label, pressed)}</td></tr></table></td>`;
  const line = (label, html, cls = '') => (html
    ? `<tr><td valign="top" width="80" class="label">${label}:</td><td valign="top" width="390"${cls && ` class="${cls}"`}>${html}</td></tr>` : '');
  const attachments = (Array.isArray(email.attachments) ? email.attachments : []).map((a, i) => {
    const name = a.filename || a.name || 'attachment';
    return `<a class="file" href="${url('attachment', { username, id, a: i })}">[${fileType(name)}] ${esc(name)}</a>`;
  });

  const content = `<table border="0" width="518" cellspacing="0" cellpadding="0"><tr>
${tool('back', 'Go Back', back)}
${tool('reply', 'Reply', '#')}
${tool('forward', 'Forward', '#')}
${tool('permalink', 'Permalink', url('message', { username, id }), permalink)}
</tr></table>
<br>
<table class="box" border="0" width="518" cellspacing="0" cellpadding="15" bgcolor="#f5f5f5"><tr><td><table class="fixed" border="0" width="486" cellspacing="0" cellpadding="4">
${line('From', esc(people(email.from) || 'Unknown'), 'value')}
${line('To', esc(people(email.to) || 'Unknown'))}
${line('Cc', esc(people(email.cc)))}
${line('Date', formatDate(Date.parse(email.date) || 0, ' | '))}
${line('Subject', esc(email.subject || '(No Subject)'), 'value')}
${line('Attachments', attachments.join('<br>'))}
</table></td></tr></table>
<br>
<table class="fixed box" border="0" width="518" cellspacing="0" cellpadding="15"><tr><td height="200" valign="top">${cleanBody(email.body) || '<i>(No content)</i>'}</td></tr></table>`;

  return mailboxFrame(email.subject || '(No Subject)', username, mailbox, folders, { ...params, folder }, content);
}

/** Escapes text, highlighting each occurrence of the search term. */
function highlight(text, term) {
  if (!term) return esc(text);
  const pattern = new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return String(text ?? '').split(pattern)
    .map((piece, i) => (i % 2 ? `<span class="hit">${esc(piece)}</span>` : esc(piece))).join('');
}

// Written for IE6. Without it the mailbox list still opens, by loading the page again.
const SEARCH_SCRIPT = `<script type="text/javascript">
function boxes() { return document.getElementById('boxes'); }
function toggleBoxes() { boxes().style.display = boxes().style.display == 'none' ? 'block' : 'none'; return false; }
function countBoxes(all) {
  var list = boxes().getElementsByTagName('input'), n = 0, i;
  for (i = 0; i < list.length; i++) { if (list[i].checked) n++; }
  if (all) {
    var check = n < list.length;
    for (i = 0; i < list.length; i++) list[i].checked = check;
    n = check ? list.length : 0;
  }
  document.getElementById('count').innerHTML = n + (n == 1 ? ' mailbox' : ' mailboxes') + ' selected';
  return false;
}
</script>
`;
const RESULTS_PER_PAGE = 50;

/**
 * @param form the submitted values, for the sidebar and for links; `selected` is a Set of mailboxes
 * @param outcome { error }, or the result of runSearch(), or null before a search
 */
export function searchPage(mailboxes, form, selected, outcome) {
  const { page: wanted, open, view, date, stop, ...search } = form;
  const calendar = form.type === 'calendar';
  const text = (label, name, hint = '') => `<tr><td colspan="2" height="18" valign="bottom">${label}</td></tr>
<tr><td colspan="2"><input class="field" type="text" name="${name}" value="${esc(form[name])}" title="${hint}"></td></tr>${gap2(8)}`;
  const type = (value, label) => `<tr><td colspan="2" height="22"><input class="check" type="radio" name="type" value="${value}" id="type-${value}"${(form.type || 'emails') === value ? ' checked' : ''}> <label for="type-${value}">${label}</label></td></tr>`;
  const running = outcome?.total && !outcome.finished && !stop;
  const names = [...mailboxes];
  const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

  const sidebar = `<tr><td colspan="2" height="38" valign="middle"><b style="font-size:12px">Search All Mailboxes</b></td></tr>
<tr><td colspan="2"><form class="filters" action="/classic/search" method="get"><table class="filters" border="0" width="163" cellspacing="0" cellpadding="0">
${text('Search Terms (optional):', 'q')}
<tr><td colspan="2" height="18" valign="bottom">Mailboxes:</td></tr>
<tr><td colspan="2"><a class="field" id="count" href="${url('search', { ...search, open: open ? '' : 1 })}" onclick="return toggleBoxes()">${plural(selected.size, 'mailbox', 'mailboxes')} selected</a>
<div class="boxes" id="boxes" style="display:${open ? 'block' : 'none'}"><a href="#" onclick="return countBoxes(true)">Select All / None</a><br>
${names.map((name, i) => `<input class="check" type="checkbox" name="m" value="${i}"${selected.has(name) ? ' checked' : ''} onclick="countBoxes()"> ${name}<br>`).join('\n')}</div></td></tr>${gap2(8)}
${text('From Date (mm/dd/yyyy):', 'from', 'mm/dd/yyyy')}
${text('To Date (mm/dd/yyyy):', 'to', 'mm/dd/yyyy')}
<tr><td colspan="2" height="26"><input class="check" type="checkbox" name="files" value="1" id="files"${form.files ? ' checked' : ''}> <label for="files">Include attachments</label></td></tr>
<tr><td colspan="2" height="18">Search Type:</td></tr>
${type('emails', 'Emails')}
${type('calendar', 'Calendar Entries')}
${gap2(8)}
<tr><td colspan="2">${running
    ? `<a class="cancel" href="${url('search', { ...search, stop: 1 })}">Cancel Search</a>`
    : `<input class="go" type="submit" value="Search" onmouseover="this.style.backgroundColor='#cc7700'" onmouseout="this.style.backgroundColor='#ff9900'">`}</td></tr>
</table></form></td></tr>`;

  const status = (message, extra = '') =>
    `<table class="status" border="0" width="518" cellspacing="0" cellpadding="10"><tr><td align="center">${message}${extra && `<br><span class="note" style="font-weight:normal">${extra}</span>`}</td></tr></table><br>`;
  const nothing = (title, hint) => `<div align="center" class="note"><br><br><b style="font-size:14px">${title}</b><br><br>${hint}</div>`;
  const render = (content, head = '') => frame('Search', sidebar, content, SEARCH_SCRIPT + head);

  if (!outcome) {
    return render(nothing('Search All Enron Emails', 'Enter search terms and/or select date filters in the sidebar, then click Search.'));
  }
  if (outcome.error) return render(status(esc(outcome.error)));

  const { hits, count } = outcome;
  if (running) {
    const again = url('search', search);
    const step = outcome.done < selected.size
      ? `Searching ${outcome.done + 1} of ${plural(selected.size, 'mailbox', 'mailboxes')}...`
      : `Finishing the largest mailboxes (${outcome.done - selected.size + 1} of ${outcome.total - selected.size})...`;
    const width = Math.max(1, Math.round((outcome.done / outcome.total) * 300));
    return render(`${status(step, `${plural(count, 'match', 'matches')} so far`)}
<div align="center"><table class="box" border="0" width="302" cellspacing="0" cellpadding="0"><tr><td height="12"><table border="0" width="${width}" cellspacing="0" cellpadding="0"><tr><td bgcolor="#ff9900">${spacer(width, 12)}</td></tr></table></td></tr></table>
<p class="note"><a href="${again}">Continue</a> if this page does not reload by itself.</p></div>`,
    `<meta http-equiv="refresh" content="1;url=${again}">\n`);
  }

  const found = `${stop && !outcome.finished ? 'Search cancelled. ' : ''}Found ${calendar
    ? plural(count, 'calendar entry', 'calendar entries') : plural(count, 'result', 'results')}`;
  const heading = status(found, count > hits.length ? `Showing the newest ${hits.length.toLocaleString('en-US')}. Add search terms or dates to narrow it down.` : '');
  if (!count) {
    return render(heading + nothing(calendar ? 'No calendar entries found' : 'No results found', 'Try different search terms or filters'));
  }

  const state = { ...search, stop };
  const open_ = (hit, extra = {}) => url('message', {
    username: hit.mailbox, folder: hit.folder.toLowerCase().endsWith('/calendar') ? CALENDAR : hit.folder, id: hit.id,
    s: new URLSearchParams(Object.entries({ ...state, ...extra }).filter(([, v]) => v)).toString(),
  });

  if (calendar && view !== 'undated') {
    const entries = hits.map((hit, i) => {
      const row = [];
      row[ROW.TIME] = hit.time;
      row[ROW.SUBJECT] = hit.subject || 'Calendar Entry';
      return { row, id: i };
    });
    return render(heading + calendarView(entries, { view, date }, {
      link: (to) => url('search', { ...state, ...to }), message: (i, to) => open_(hits[i], to),
    }));
  }

  const listed = calendar ? hits.filter((hit) => !hasDate(hit.time)) : hits;
  const pages = Math.max(1, Math.ceil(listed.length / RESULTS_PER_PAGE));
  const number = Math.min(pages, Math.max(1, parseInt(wanted, 10) || 1));
  const term = form.q.trim();
  const items = listed.slice((number - 1) * RESULTS_PER_PAGE, number * RESULTS_PER_PAGE).map((hit) => `<table class="fixed result" border="0" width="518" cellspacing="0" cellpadding="12" onmouseover="this.style.borderColor='#0066cc'" onmouseout="this.style.borderColor='#e0e0e0'" onclick="location.href=this.getElementsByTagName('a')[0].href"><tr><td>
<a href="${open_(hit, { page: number, view })}">${highlight(hit.subject || '(No Subject)', term)}</a>
<div class="note"><span class="badge">${esc(hit.mailbox)}</span> <span class="badge folder">${esc(hit.folder || 'Inbox')}</span> ${formatDate(hit.time, ', ')}</div>
<div class="note">From: ${highlight(hit.from || 'Unknown', term)}${hit.to ? ` | To: ${highlight(hit.to, term)}` : ''}${hit.files ? ` | Attachments: ${hit.files}` : ''}</div>
${hit.context ? highlight(hit.context, term) : ''}</td></tr></table>`).join('\n');
  return render(`${heading}${items}${pages > 1 ? paging('search', { ...state, view }, number, pages,
    `${(number - 1) * RESULTS_PER_PAGE + 1}-${Math.min(number * RESULTS_PER_PAGE, listed.length)} of ${listed.length}`) : ''}`);
}
