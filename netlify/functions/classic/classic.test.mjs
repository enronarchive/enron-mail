import assert from 'node:assert/strict';
import test from 'node:test';
import handler from './classic.mjs';
import { buildPartIndex, findEmailRanges } from './data.mjs';
import { cleanBody } from './pages.mjs';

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
    'lay-k/index-part-2.json': JSON.stringify({ emails: [email(3, { subject: '<script>x</script>', body: '<p onclick="x()">Hi</p><script>bad()</script>', attachments: [{ path: 'attachments/a b.xls', filename: 'a b.xls', size: 2048 }] })] }),
    'lay-k/attachments/a b.xls': 'DATA',
  });

  assert.match((await open('')).body, /action="\/classic\/mail"/);
  assert.match((await open('mail?username=nobody')).body, /Unknown username/);

  const inbox = await open('mail?username=Lay-K@enron.com');
  assert.match(inbox.body, /Subject 1/);
  assert.match(inbox.body, /&lt;script&gt;x/);
  assert.doesNotMatch(inbox.body, /<script|Subject 2/);
  assert.match(inbox.body, /Calendar<\/a> \(1\)/);
  assert.match((await open('mail?username=lay-k&folder=calendar')).body, /Subject 2/);
  assert.match((await open('mail?username=lay-k&q=subject')).body, /1 result found/);
  assert.match((await open('mail?username=lay-k&q=zzz')).body, /0 results/);

  calls.length = 0;
  const message = await open('message?username=lay-k&id=2.0&page=1');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].range);
  assert.match(message.body, /<p>Hi<\/p>/);
  assert.match(message.body, /Oct 16, 2001 \| 12:00 PM/);
  assert.doesNotMatch(message.body, /onclick|bad\(\)/);

  const file = await open('attachment?username=lay-k&id=2.0&a=0');
  assert.equal(file.body, 'DATA');
  assert.equal(file.headers.get('content-disposition'), 'attachment; filename="a b.xls"');
  assert.equal((await open('message?username=lay-k&id=9.9')).status, 404);
  assert.equal((await open('nope')).status, 404);
});

test('strips anything active from message bodies', () => {
  const clean = cleanBody('<title>T</title><a href="javascript:x()">a</a><img src="http://x/y.gif"><p style="width:expression(x())">b</p><iframe src="x"></iframe>');
  assert.equal(clean, '<a>a</a><p>b</p>');
});
