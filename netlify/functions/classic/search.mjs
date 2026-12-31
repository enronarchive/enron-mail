// Search across mailboxes, including message text.
//
// The full dataset is several gigabytes, far more than one request can read. A search
// therefore runs in steps: each request works for a few seconds, saves its progress and
// lets the page reload itself to continue, until every mailbox file has been read.
import { createHash } from 'node:crypto';
import { ROW, getIndexStore, readPart } from './data.mjs';
import { hasDate } from './dates.mjs';
import { plainText } from './sanitize.mjs';

const VERSION = 'v1'; // bump when hits or matching change
const PARALLEL = 4; // files held in memory at once, up to ~50 MB each
export const MAX_HITS = 2000; // newest results kept for display; all are counted
const CONTEXT = 75; // characters of message text shown either side of a match

const people = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const nameOf = (person) => person.name || person.email || '';

/** Where a message matches, checked in the same order as search.html. Null when it doesn't. */
function matchContext(email, term, attachments) {
  const has = (text) => String(text ?? '').toLowerCase().includes(term);
  if (has(email.subject)) return email.subject;
  for (const [label, list] of [['From', email.from], ['To', email.to]]) {
    const person = people(list).find((p) => has(p.name) || has(p.email));
    if (person) return `${label}: ${person.name} <${person.email}>`;
  }
  const body = plainText(email.body);
  const at = body.toLowerCase().indexOf(term);
  if (at !== -1) {
    const end = at + term.length + CONTEXT;
    return `${at > CONTEXT ? '...' : ''}${body.slice(Math.max(0, at - CONTEXT), end)}${end < body.length ? '...' : ''}`;
  }
  const file = attachments && people(email.attachments).find((a) => has(a.filename));
  return file ? `Attachment: ${file.filename}` : null;
}

/** Rows whose raw JSON contains the term's longest word. Cheap, so most messages are never parsed. */
function candidateRows(buf, rows, term) {
  const word = (term.match(/[a-z0-9]+/g) ?? []).sort((a, b) => b.length - a.length)[0];
  if (!word) return rows.map((_, i) => i);
  const text = buf.toString('latin1').toLowerCase(); // one character per byte, so offsets still fit
  const found = [];
  let at = -1;
  rows.forEach((row, i) => {
    const start = row[ROW.START];
    if (at < start) at = text.indexOf(word, start);
    if (at === -1) at = Infinity;
    if (at < start + row[ROW.LENGTH]) found.push(i);
  });
  return found;
}

export function searchPart(mailbox, part, index, buf, query) {
  const calendar = index.folders.map((name) => name.toLowerCase().includes('calendar'));
  const wanted = (i) => {
    const row = index.rows[i];
    if (calendar[row[ROW.FOLDER]] !== query.calendar) return false;
    if (!query.from && !query.to) return true;
    return hasDate(row[ROW.TIME]) && row[ROW.TIME] >= (query.from ?? 0) && row[ROW.TIME] < (query.to ?? Infinity);
  };
  const hits = [];
  const ids = (query.term ? candidateRows(buf, index.rows, query.term) : index.rows.map((_, i) => i)).filter(wanted);
  for (const i of ids) {
    const row = index.rows[i];
    const hit = {
      mailbox, id: `${part}.${i}`, time: row[ROW.TIME], subject: row[ROW.SUBJECT],
      from: row[ROW.FROM], folder: index.folders[row[ROW.FOLDER]],
    };
    if (query.term) {
      const start = row[ROW.START];
      const email = JSON.parse(buf.toString('utf8', start, start + row[ROW.LENGTH]));
      const context = matchContext(email, query.term, query.attachments);
      if (context === null) continue;
      const to = people(email.to).map(nameOf).filter(Boolean);
      hit.to = to.slice(0, 3).join(', ') + (to.length > 3 ? ` +${to.length - 3}` : '');
      hit.context = context.slice(0, 400);
      hit.files = people(email.attachments).length;
    }
    hits.push(hit);
  }
  return hits;
}

// Undated messages carry a filler date, which would otherwise sort them first.
const age = (hit) => (hasDate(hit.time) ? hit.time : 0);
const newest = (hits) => hits.sort((a, b) => age(b) - age(a)).slice(0, MAX_HITS);

async function removeOldSearches(store, today) {
  const { blobs } = await store.list({ prefix: 'search/' });
  await Promise.all(blobs.filter(({ key }) => !key.startsWith(`search/${today}/`)).map(({ key }) => store.delete(key)));
}

/**
 * Continue a search until it finishes or the time budget runs out.
 * @param query { term, mailboxes, from, to, attachments, calendar }
 * @returns { hits, count, done, total, finished }
 */
export async function runSearch(query, budgetMs = 6000) {
  const deadline = Date.now() + budgetMs;
  const store = getIndexStore();
  const today = new Date().toISOString().slice(0, 10);
  const key = `search/${today}/${VERSION}-${createHash('sha256').update(JSON.stringify(query)).digest('hex').slice(0, 32)}`;

  let state = await store.get(key, { type: 'json' });
  if (!state) {
    state = { done: 0, extra: [], hits: [], count: 0 };
    if (budgetMs) await removeOldSearches(store, today);
  }
  // The first file of every mailbox comes first; those say how many further files there are.
  const first = query.mailboxes.length;
  const total = () => first + state.extra.length;
  const file = (n) => (n < first ? [query.mailboxes[n], 1] : state.extra[n - first]);

  const before = state.done;
  while (state.done < total() && Date.now() < deadline) {
    // Extra files are only known once all first files are read, so batches don't straddle the two.
    const end = Math.min(state.done + PARALLEL, state.done < first ? first : total());
    const batch = Array.from({ length: end - state.done }, (_, i) => file(state.done + i));
    const results = await Promise.all(batch.map(async ([mailbox, part]) => {
      const { index, buf } = await readPart(mailbox, part, Boolean(query.term));
      return { mailbox, part, parts: index.totalParts, hits: searchPart(mailbox, part, index, buf, query) };
    }));
    for (const { mailbox, part, parts, hits } of results) {
      if (part === 1) for (let p = 2; p <= parts; p++) state.extra.push([mailbox, p]);
      state.count += hits.length;
      state.hits.push(...newest(hits));
    }
    state.hits = newest(state.hits);
    state.done = end;
  }
  if (state.done !== before) await store.setJSON(key, state);
  return { ...state, total: total(), finished: state.done >= total() };
}
