// Rebuilds email HTML from an allowlist: only tags and attributes named here are
// written out, and every value is escaped. Style attributes are deliberately not
// allowed, because IE6 can run script from CSS.
import { Parser } from 'htmlparser2';

export const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const CELL = ['align', 'valign', 'bgcolor', 'colspan', 'rowspan', 'width'];
const ALLOWED = new Map(Object.entries({
  a: ['href'], font: ['color', 'size', 'face'], p: ['align'], div: ['align'], ol: ['type', 'start'],
  table: ['border', 'cellpadding', 'cellspacing', 'bgcolor', 'align', 'width'],
  tr: ['align', 'valign', 'bgcolor'], td: CELL, th: CELL,
}));
for (const tag of ['b', 'i', 'u', 'em', 'strong', 'br', 'hr', 'span', 'center', 'pre', 'tt', 'code', 'blockquote',
  'ul', 'li', 'dl', 'dt', 'dd', 'thead', 'tbody', 'tfoot', 'caption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'sub', 'sup', 'small', 'big', 'strike']) ALLOWED.set(tag, []);

const VOID = new Set(['br', 'hr']);
// Dropped together with their contents. Any other unknown tag keeps its text.
const DROPPED = new Set(['script', 'style', 'title', 'textarea', 'select', 'noscript', 'iframe', 'object', 'applet',
  'xml', 'svg', 'math', 'template', 'noframes', 'noembed', 'xmp']);
const SAFE_LINK = /^(?:https?|ftp|mailto):/i;

export function cleanBody(html) {
  let out = '';
  let dropped = 0; // how many DROPPED elements we are inside
  const parser = new Parser({
    onopentag(name, attributes) {
      if (DROPPED.has(name)) dropped++;
      if (dropped || !ALLOWED.has(name)) return;
      out += `<${name}`;
      for (const key of ALLOWED.get(name)) {
        const value = attributes[key]?.trim();
        if (value === undefined || (key === 'href' && !SAFE_LINK.test(value))) continue;
        out += ` ${key}="${esc(value)}"`;
      }
      out += '>';
    },
    ontext(text) {
      if (!dropped) out += esc(text);
    },
    onclosetag(name) {
      if (DROPPED.has(name)) dropped--;
      else if (!dropped && ALLOWED.has(name) && !VOID.has(name)) out += `</${name}>`;
    },
  }, { decodeEntities: true });
  parser.end(html || '');
  return out;
}

/** The readable text of an email body, on one line. */
export function plainText(html) {
  let out = '';
  let dropped = 0;
  const parser = new Parser({
    onopentag(name) { if (DROPPED.has(name)) dropped++; },
    ontext(text) { if (!dropped) out += text; },
    onclosetag(name) { if (DROPPED.has(name)) dropped--; },
  }, { decodeEntities: true });
  parser.end(html || '');
  return out.replace(/\s+/g, ' ').trim();
}
