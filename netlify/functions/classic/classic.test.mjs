import assert from 'node:assert/strict';
import test from 'node:test';
import handler from './classic.mjs';
import { buildPartIndex, findEmailRanges } from './data.mjs';
import { calendarView } from './calendar.mjs';
import { changelogPage } from './pages.mjs';
import { cleanBody } from './sanitize.mjs';

const email = (n, extra = {}) => ({
  id: `id${n}`, subject: `Subject ${n}`, date: '2001-10-16T12:00:00-05:00', folder: 'x/Inbox',
  from: { name: 'Ken "K" <Lay>', email: 'ken@enron.com' }, to: [{ name: 'Jeff', email: 'jeff@enron.com' }], cc: [],
  body: 'tricky \\ " } ] { [ é "emails": [', attachments: [], ...extra,
});

function mockDataset(t, files) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { headers = {} } = {}) => {
    calls.push({ url, range: headers.Range });
    const path = decodeURIComponent(url.split('/main/mail/')[1]);
    if (!(path in files)) return new Response('', { status: 404 });
    const buf = Buffer.from(files[path]);
    const range = /bytes=(\d+)-(\d+)/.exec(headers.Range ?? '');
    return range
      ? new Response(buf.subarray(+range[1], +range[2] + 1), { status: 206, headers: { etag: 'e1' } })
      : new Response(buf, { headers: { etag: 'e1' } });
  });
  return calls;
}
const open = async (path) => {
  const response = await handler(new Request(`http://localhost/classic/${path}`));
  return { status: response.status, headers: response.headers, body: await response.text() };
};

test('finds messages whatever the key order, layout or content', () => {
  const emails = [email(1), email(2)];
  for (const [data, expected] of [
    [{ emails, folders: [{ name: 'emails' }] }, emails],
    [{ mailbox: 'emails', folders: { a: ['x'] }, emails, total_parts: 2 }, emails],
    [{ folders: {}, emails: emails[0], note: { a: 1 } }, [emails[0]]],
    [{ emails: [] }, []],
  ]) {
    for (const indent of [0, 2]) {
      const buf = Buffer.from(JSON.stringify(data, null, indent));
      assert.deepEqual(findEmailRanges(buf).map(([s, e]) => JSON.parse(buf.toString('utf8', s, e))), expected);
    }
  }
});

test('tolerates missing fields', () => {
  const { rows } = buildPartIndex(Buffer.from('{"emails":[{"id":"a","from":null,"to":{"name":"Solo"},"date":"nope"}]}'), 'e');
  assert.equal(rows[0][2], 0);
  assert.equal(rows[0][6], 'solo');
});

test('login, mailbox, search and message pages', async (t) => {
  const calls = mockDataset(t, {
    'lay-k/index.json': JSON.stringify({ total_parts: 2, emails: [email(1), email(2, { folder: 'x/Calendar' })] }),
    'lay-k/index-part-2.json': JSON.stringify({ emails: [email(3, { subject: '<script>x</script>', body: '<p onclick="x()">Hi</p>café<script>bad()</script>', attachments: [{ path: 'attachments/a b.xls', filename: 'a b.xls', size: 2048 }] })] }),
    'lay-k/attachments/a b.xls': 'DATA',
  });

  assert.match((await open('')).body, /action="\/classic\/mail"/);
  assert.match((await open('mail?username=nobody')).body, /Unknown username/);

  const inbox = await open('mail?username=Lay-K@enron.com');
  assert.match(inbox.body, /Subject 1/);
  assert.match(inbox.body, /&lt;script&gt;x/);
  assert.doesNotMatch(inbox.body, /<script|Subject 2/);
  assert.match(inbox.body, /<span class="count">\(1\)<\/span>Calendar</);
  assert.match((await open('mail?username=lay-k&folder=calendar&view=day&date=2001-10-16')).body, /12:00 PM: <a[^>]*>Subject 2/);
  assert.match((await open('mail?username=lay-k&q=subject')).body, /1 result found/);
  assert.match((await open('mail?username=lay-k&folder=*&q=subject')).body, /2 results found/);
  assert.match((await open('mail?username=lay-k&q=zzz')).body, /0 results/);

  calls.length = 0;
  const message = await open('message?username=lay-k&id=2.0&page=1');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].range);
  assert.match(message.body, /<p>Hi<\/p>caf&#233;/);
  assert.doesNotMatch(message.body, /[^\x00-\x7f]/);
  assert.match(message.body, /title="Permalink"[^>]*><img [^>]*style="top:-36px"/);
  assert.doesNotMatch((await open('message?username=lay-k&id=2.0&folder=x/Inbox')).body, /style="top:-36px"/);
  assert.match(message.body, /Oct 16, 2001 \| 12:00 PM/);
  assert.doesNotMatch(message.body, /onclick|bad\(\)/);

  const file = await open('attachment?username=lay-k&id=2.0&a=0');
  assert.equal(file.body, 'DATA');
  assert.equal(file.headers.get('content-disposition'), 'attachment; filename="a b.xls"');
  assert.equal((await open('message?username=lay-k&id=9.9')).status, 404);
  assert.equal((await open('nope')).status, 404);
});

test('strips anything active from message bodies', () => {
  for (const [dirty, clean] of [
    ['<title>T</title><a href="javascript:x()">a</a><img src="http://x/y.gif">', '<a>a</a>'],
    ['<a href=" java&#9;script:x()">a</a><a href="&#1;javascript:x()">b</a>', '<a>a</a><a>b</a>'],
    ['<a href="http://x/?a=1&amp;b=&quot; onclick=&quot;x()">a</a>', '<a href="http://x/?a=1&amp;b=&quot; onclick=&quot;x()">a</a>'],
    ['<p style="width:expression(x())" onclick="x()">b</p><iframe src="x"></iframe>', '<p>b</p>'],
    ['&lt;script&gt;x()&lt;/script&gt;', '&lt;script&gt;x()&lt;/script&gt;'],
    ['<textarea></textarea/><script>x()</script>ok', 'ok'],
    ['<svg><style><p title="</style><script>x()</script>">', '&quot;&gt;'],
    ['<!--[if IE]><script>x()</script><![endif]-->ok', 'ok'],
    ['<constructor>x</constructor><b>one<br>two', 'x<b>one<br>two</b>'],
  ]) {
    const result = cleanBody(dirty);
    assert.doesNotMatch(result, /<(?!\/?(?:a|b|p|br)\b)/, dirty);
    if (!dirty.startsWith('<svg') && !dirty.startsWith('<textarea')) assert.equal(result, clean);
  }
});

test('renders the changelog', () => {
  const body = changelogPage('# Changelog\n---\n### Version 1\n**ADDED**\n\n- One `a<b`\n- Two\n');
  assert.match(body, /<ul><li>One <tt>a&lt;b<\/tt><\/li>\n<li>Two<\/li>/);
  assert.match(body, /<b>ADDED<\/b>/);
});

test('calendar views', () => {
  const entry = (time, subject, id) => ({ row: [0, 0, Date.parse(time), '', subject, 0, '', 0], id });
  const entries = [
    entry('2001-05-31T23:30:00-05:00', 'Late <call>', '1.1'), // still May in Houston, June in UTC
    entry('2001-05-10T09:15:00-05:00', 'Board', '1.2'), entry('2001-05-10T10:00:00-05:00', 'B', '1.3'),
    entry('2001-05-10T11:00:00-05:00', 'C', '1.4'), entry('2001-05-10T12:00:00-05:00', 'D', '1.5'),
    entry('2002-11-30T05:00:00-03:00', 'Undated', '1.6'),
  ];
  const urls = { link: (view) => `L?${new URLSearchParams(view)}`, message: (id) => `M?${id}` };
  const show = (params) => calendarView(entries, params, urls);

  const month = show({ view: 'month', date: '2001-05-10' });
  assert.match(month, /May 2001/);
  assert.match(month, /9:15 AM<\/b><br><a href="M\?1\.2">Board/);
  assert.match(month, /\+1 more/);
  assert.match(month, /Late &lt;call&gt;/);
  assert.match(month, /1 more entry has no recorded date/);
  assert.doesNotMatch(month, />Undated</);
  assert.equal(month.match(/class="daynumber"/g).length, 31);
  assert.match(month, /date=2001-04-01/);
  assert.match(show({ view: 'week', date: '2001-05-31' }), /May 27 - June 2, 2001/);
  assert.match(show({ view: 'day', date: '2001-05-31' }), /11:00 PM[\s\S]*11:30 PM: /);
  assert.match(show({ view: 'schedule', date: '2001-05-01' }), /May 10, 2001[\s\S]*May 31, 2001/);
  assert.match(show({ view: 'month', date: '2001-01-05' }), /No entries in this month\.[\s\S]*Next: May 10, 2001/);
  assert.match(show({ view: 'month', date: '2001-02-31' }), /2001/); // impossible dates fall back
  assert.match(calendarView([], {}, urls), /No entries/);
});

test('searches message text, dates, attachments and calendars', async (t) => {
  const at = (n, date, extra) => email(n, { date, ...extra });
  mockDataset(t, {
    'allen-p/index.json': JSON.stringify({ total_parts: 2, emails: [
      at(1, '2001-01-10T12:00:00-06:00', { body: '<p>The <b>Raptor</b> hedge &amp; more</p><style>hidden</style>' }),
      at(2, '2001-03-01T23:30:00-06:00', { subject: 'Raptor <now>' }),
      at(3, '2001-02-01T12:00:00-06:00', { attachments: [{ filename: 'raptor.xls' }] }),
      at(4, '2002-11-30T05:00:00-03:00', { folder: 'x/Calendar', subject: 'raptor meeting' }),
    ] }),
    'allen-p/index-part-2.json': JSON.stringify({ emails: [at(5, '2000-05-01T12:00:00-05:00', { to: [{ name: 'Raptor Team', email: '' }] })] }),
    'arnold-j/index.json': JSON.stringify({ emails: [at(6, '2001-06-01T12:00:00-05:00', { body: 'raptor too' })] }),
  });
  const find = async (query) => (await open(`search?${query}`)).body;

  const one = await find('q=raptor&m=0');
  assert.match(one, /Found 3 results/);
  assert.match(one, /The <span class="hit">Raptor<\/span> hedge &amp; more/);
  assert.ok(one.indexOf('&lt;now&gt;') < one.indexOf('hedge')); // newest first
  assert.match(await find('q=raptor&m=0&m=1'), /Found 4 results/);
  assert.match(await find('q=raptor&m=0&files=1'), /Found 4 results/);
  assert.match(await find('q=raptor+hedge&m=0'), /Found 1 result</);
  assert.match(await find('q=hidden&m=0'), /No results found/);
  assert.match(await find('q=&from=03/01/2001&to=3/1/2001&m=0'), /Found 1 result</);
  assert.match(await find('q=raptor&m=0&type=calendar'), /Found 1 calendar entry[\s\S]*1 more entry has no recorded date/);
  assert.match(await find('q=&from=13/45/2001'), /Please enter dates/);
  assert.match(await find('q='), /Please enter a search term/);
  assert.match(await find(''), /151 mailboxes selected/);

  const link = /href="\/classic\/(message[^"]*)"/.exec(one)[1].replaceAll('&amp;', '&');
  const message = (await open(link)).body;
  assert.match(message, /href="\/classic\/search\?q=raptor&amp;page=1&amp;m=0|href="\/classic\/search\?q=raptor&amp;m=0&amp;page=1/);
});
