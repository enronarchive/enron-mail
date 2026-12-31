// Mailbox data access for the classic (IE6-era) viewer.
//
// Mailboxes are up to ~600 MB of JSON, split into parts of up to ~50 MB, so they
// can't be loaded per request. Instead each part is read once to build a compact
// index of its messages with their byte offsets. Opening a message then needs
// only a small HTTP range request.
import { getStore } from '@netlify/blobs';

const DATASET = 'https://huggingface.co/datasets/enronarchive/mail/resolve/main/mail';
const INDEX_VERSION = 'v1'; // bump when the row layout below changes
const MAX_CACHED_MAILBOXES = 2;

const cache = new Map(); // mailbox -> { parts: [], totalParts }
const memoryStore = new Map(); // stands in for Netlify Blobs when run locally

// Row layout of an index entry
export const ROW = { START: 0, LENGTH: 1, TIME: 2, FROM: 3, SUBJECT: 4, FOLDER: 5, SEARCH: 6, ATTACHMENTS: 7 };

let store;
export function getIndexStore() {
  if (store) return store;
  try {
    store = getStore({ name: 'classic-index', consistency: 'strong' });
  } catch (error) {
    if (error.name !== 'MissingBlobsEnvironmentError') throw error;
    store = {
      get: async (key) => memoryStore.get(key) ?? null,
      setJSON: async (key, value) => { memoryStore.set(key, structuredClone(value)); },
      delete: async (key) => { memoryStore.delete(key); },
      list: async ({ prefix }) => ({
        blobs: [...memoryStore.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })),
      }),
    };
  }
  return store;
}

const partKey = (mailbox, part) => `${INDEX_VERSION}/${mailbox}/${part}`;
const partUrl = (mailbox, part) =>
  `${DATASET}/${mailbox}/${part === 1 ? 'index.json' : `index-part-${part}.json`}`;

/** Byte ranges [start, end) of each message object under the top-level "emails" key. */
export function findEmailRanges(buf) {
  const QUOTE = 34, BACKSLASH = 92, OPEN_OBJ = 123, CLOSE_OBJ = 125, OPEN_ARR = 91, CLOSE_ARR = 93, COLON = 58;
  const ranges = [];
  let depth = 0;
  let key = '';        // last string seen at depth 1
  let inEmails = false;
  let emailDepth = 0;  // depth at which message objects open
  let start = -1;

  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === QUOTE) {
      const from = i + 1;
      for (;;) {
        i = buf.indexOf(QUOTE, i + 1);
        if (i === -1) throw new Error('Unterminated string in mailbox JSON');
        let slashes = 0;
        while (buf[i - 1 - slashes] === BACKSLASH) slashes++;
        if (slashes % 2 === 0) break;
      }
      if (depth === 1) key = buf.toString('utf8', from, i);
    } else if (c === COLON && depth === 1) {
      inEmails = key === 'emails';
      emailDepth = 1; // a lone message may be stored as an object, not an array
    } else if (c === OPEN_OBJ || c === OPEN_ARR) {
      if (inEmails && start === -1) {
        if (c === OPEN_ARR && depth === 1) emailDepth = 2;
        else if (c === OPEN_OBJ && depth === emailDepth) start = i;
      }
      depth++;
    } else if (c === CLOSE_OBJ || c === CLOSE_ARR) {
      depth--;
      if (start !== -1 && depth === emailDepth) {
        ranges.push([start, i + 1]);
        start = -1;
      }
      if (depth === 1) inEmails = false;
    }
  }
  return ranges;
}

const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
const person = (p) => (p && (p.name || p.email)) || '';

export function buildPartIndex(buf, etag) {
  const folders = [];
  const folderIds = new Map();
  const rows = findEmailRanges(buf).map(([start, end]) => {
    const email = JSON.parse(buf.toString('utf8', start, end));
    const folder = email.folder || '';
    if (!folderIds.has(folder)) {
      folderIds.set(folder, folders.length);
      folders.push(folder);
    }
    const search = [email.from?.email, ...list(email.to).flatMap((p) => [p.name, p.email])]
      .filter(Boolean).join(' ').slice(0, 200).toLowerCase();
    const time = Date.parse(email.date);
    return [
      start, end - start, Number.isNaN(time) ? 0 : time, person(email.from),
      email.subject || '', folderIds.get(folder), search, list(email.attachments).length ? 1 : 0,
    ];
  });
  return { etag, folders, rows };
}

async function downloadPart(mailbox, part) {
  const response = await fetch(partUrl(mailbox, part));
  if (response.status === 404 && part > 1) return { buf: Buffer.alloc(0), etag: null };
  if (!response.ok) throw new Error(`Mailbox download failed (HTTP ${response.status})`);
  return { buf: Buffer.from(await response.arrayBuffer()), etag: response.headers.get('etag') };
}

function indexPart(buf, etag, part) {
  const index = buildPartIndex(buf, etag);
  if (part === 1) {
    // The total sits at one end of the file or the other, outside the messages.
    const edges = buf.toString('utf8', 0, 4096) + buf.toString('utf8', Math.max(0, buf.length - 4096));
    index.totalParts = Number(/"total_parts"\s*:\s*(\d+)/.exec(edges)?.[1] || 1);
  }
  return index;
}

const fetchPart = async (mailbox, part) => {
  const { buf, etag } = await downloadPart(mailbox, part);
  return indexPart(buf, etag, part);
};

/** One part's index, plus the raw file itself when asked for. */
export async function readPart(mailbox, part, withFile) {
  const blobs = getIndexStore();
  const [saved, file] = await Promise.all([
    blobs.get(partKey(mailbox, part), { type: 'json' }),
    withFile ? downloadPart(mailbox, part) : null,
  ]);
  if (saved && (!file || file.etag === saved.etag)) return { index: saved, buf: file?.buf };
  const { buf, etag } = file ?? (await downloadPart(mailbox, part));
  const index = indexPart(buf, etag, part);
  await blobs.setJSON(partKey(mailbox, part), index);
  return { index, buf };
}

/**
 * Load a mailbox index, building missing parts until the time budget runs out.
 * Returns { done, total } with done < total when another request must continue.
 */
export async function loadMailbox(mailbox, budgetMs = 4000) {
  const deadline = Date.now() + budgetMs;
  const blobs = getIndexStore();

  let entry = cache.get(mailbox);
  if (!entry) entry = { parts: [], totalParts: 0 };
  cache.delete(mailbox);
  cache.set(mailbox, entry); // most recently used last
  while (cache.size > MAX_CACHED_MAILBOXES) cache.delete(cache.keys().next().value);

  const read = async (part) => {
    entry.parts[part - 1] ??= (await blobs.get(partKey(mailbox, part), { type: 'json' })) ?? undefined;
  };
  const build = async (part) => {
    const index = await fetchPart(mailbox, part);
    await blobs.setJSON(partKey(mailbox, part), index);
    entry.parts[part - 1] = index;
  };

  await read(1);
  if (!entry.parts[0]) await build(1);
  entry.totalParts = entry.parts[0].totalParts;

  const rest = Array.from({ length: entry.totalParts - 1 }, (_, i) => i + 2);
  await Promise.all(rest.map(read));
  for (const part of rest) {
    if (entry.parts[part - 1]) continue;
    if (Date.now() > deadline) break;
    await build(part);
  }

  const done = entry.parts.filter(Boolean).length;
  return { parts: entry.parts, done, total: entry.totalParts };
}

/** Fetch one message. Returns null when it doesn't exist. */
export async function loadMessage(mailbox, part, row) {
  // Only this part's index is needed, not the whole mailbox.
  const blobs = getIndexStore();
  const index = cache.get(mailbox)?.parts[part - 1] ?? (await blobs.get(partKey(mailbox, part), { type: 'json' }));
  const entry = index?.rows[row];
  if (!entry) return null;

  const start = entry[ROW.START];
  const response = await fetch(partUrl(mailbox, part), {
    headers: { Range: `bytes=${start}-${start + entry[ROW.LENGTH] - 1}` },
  });
  if (response.status === 206 && response.headers.get('etag') === index.etag) {
    return response.json();
  }
  await response.body?.cancel();
  if (response.ok || response.status === 416) {
    // The dataset changed since this part was indexed: rebuild it on the next visit.
    cache.delete(mailbox);
    const fresh = await fetchPart(mailbox, part);
    await blobs.setJSON(partKey(mailbox, part), fresh);
    return null;
  }
  throw new Error(`Message download failed (HTTP ${response.status})`);
}

export function fetchAttachment(mailbox, path) {
  if (!/^attachments\//.test(path) || path.split('/').includes('..')) return null;
  return fetch(`${DATASET}/${mailbox}/${path.split('/').map(encodeURIComponent).join('/')}`);
}
