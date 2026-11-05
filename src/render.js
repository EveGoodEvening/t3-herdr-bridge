import { stripVTControlCharacters } from 'node:util';
import { Marked } from 'marked';
import stringWidth from 'string-width';
import { itemText } from './model.js';

// All parser-derived fields cross this boundary AFTER entity decoding too.
export function safeText(value) {
  return stripVTControlCharacters(String(value ?? '')).replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').replace(/\t/g, '    ');
}
const markdown = new Marked({ gfm: true, breaks: false, async: false });
const conversational = new Set(['user_message', 'assistant_message', 'reasoning']);
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const styles = { plain: '', heading: '\x1b[1;36m', strong: '\x1b[1m', emphasis: '\x1b[3m',
  code: '\x1b[33m', quote: '\x1b[2m', link: '\x1b[4m', meta: '\x1b[2m' };
const run = (text, role = 'plain') => ({ text: safeText(text), role });
const literal = (text, role = 'plain', prefix = '') => safeText(text).split('\n')
  .map(text => ({ runs: [run(text, role)], mode: 'literal', prefix }));

function inline(tokens, role = 'plain') {
  const runs = [];
  for (const token of tokens ?? []) {
    switch (token.type) {
      case 'strong': runs.push(...inline(token.tokens, 'strong')); break;
      case 'em': runs.push(...inline(token.tokens, 'emphasis')); break;
      case 'codespan': runs.push(run(token.text, 'code')); break;
      case 'link':
        runs.push(...inline(token.tokens, 'link'), run(` (${token.href})`, 'link'));
        if (token.title) runs.push(run(` [${token.title}]`, 'meta'));
        break;
      case 'image':
        runs.push(run(`${token.text} (${token.href})`, 'link'));
        if (token.title) runs.push(run(` [${token.title}]`, 'meta'));
        break;
      case 'br': runs.push(run('\n')); break;
      case 'escape': case 'text':
        runs.push(...(token.tokens ? inline(token.tokens, role) : [run(token.text, role)])); break;
      default: runs.push(run(token.raw, role));
    }
  }
  return runs;
}
function prose(runs, prefix) {
  const lines = [{ runs: [], mode: 'prose', prefix }];
  for (const r of runs) {
    const parts = r.text.split('\n');
    parts.forEach((text, i) => {
      if (i) lines.push({ runs: [], mode: 'prose', prefix });
      lines.at(-1).runs.push(run(text, r.role));
    });
  }
  return lines;
}
function blocks(tokens, prefix = '') {
  const lines = [];
  for (const token of tokens) {
    switch (token.type) {
      case 'space': lines.push(...literal('', 'plain', prefix)); break;
      case 'heading':
        lines.push(...prose([run(`${'#'.repeat(token.depth)} `, 'heading'), ...inline(token.tokens, 'heading')], prefix)); break;
      case 'paragraph': case 'text': lines.push(...prose(inline(token.tokens ?? [token]), prefix)); break;
      case 'blockquote': lines.push(...blocks(token.tokens, `${prefix}> `)); break;
      case 'list':
        token.items.forEach((item, index) => {
          const marker = token.ordered ? `${Number(token.start) + index}. ` : '- ';
          const indent = prefix + ' '.repeat(marker.length);
          const nested = blocks(item.tokens, indent);
          if (!nested.length) nested.push(...literal('', 'plain', indent));
          const first = nested[0];
          first.continuation ??= first.prefix;
          first.prefix = prefix + marker + first.prefix.slice(indent.length);
          if (item.task) nested[0].runs.unshift(run(item.checked ? '[x] ' : '[ ] '));
          lines.push(...nested);
        });
        break;
      case 'code': {
        // Marked's semantic `text` omits boundary newlines. Recover fenced bodies
        // from raw (already de-indented by Marked for list/quote containers).
        const raw = safeText(token.raw);
        const parts = raw.split('\n');
        const fence = /^( {0,3})(`{3,}|~{3,})/.exec(parts[0]);
        let body;
        if (fence) {
          parts.shift();
          const closing = new RegExp(`^ {0,3}${fence[2][0]}{${fence[2].length},}[ \\t]*$`);
          // A closed fence may have lexer-owned trailing separator newlines.
          let last = parts.length - 1;
          while (last >= 0 && parts[last] === '') last--;
          if (last >= 0 && closing.test(parts[last])) parts.splice(last);
          body = parts.map(part => part.replace(new RegExp(`^ {0,${fence[1].length}}`), '')).join('\n');
        } else body = token.text;
        lines.push(...literal(body, 'code', `${prefix}| `));
        break;
      }
      default: lines.push(...literal(token.raw, 'plain', prefix));
    }
  }
  return lines;
}

export function presentItem(item) {
  const header = literal(`[${safeText(item.type)} / ${safeText(item.status)}] ${safeText(item.title ?? '')}`, 'meta');
  const text = safeText(itemText(item));
  const body = conversational.has(item.type) ? blocks(markdown.lexer(text)) : literal(text);
  return [...header, ...body];
}

// Segment the complete logical line, not individual styled runs: a cluster can
// straddle a style boundary. Offsets always count original graphemes, not cells.
function graphemes(line) {
  const text = line.runs.map(r => r.text).join('');
  const ends = [];
  let end = 0;
  for (const r of line.runs) { end += r.text.length; ends.push(end); }
  let r = 0;
  return Array.from(segmenter.segment(text), ({ segment, index }, offset) => {
    while (r < ends.length - 1 && index >= ends[r]) r++;
    // UTF-8 replaces lone UTF-16 surrogates with visible U+FFFD cells. Escape
    // them before measuring, but only after joining runs so valid pairs survive.
    const text = segment.replace(/[\ud800-\udfff]/gu, escapeCluster);
    return { text, role: line.runs[r]?.role ?? 'plain', cells: stringWidth(text), offset,
      escaped: text !== segment };
  });
}
const escapeCluster = text => Array.from(text, c => `\\u{${c.codePointAt(0).toString(16)}}`).join('');
function serialize(parts) {
  let result = '\x1b[0m';
  let previous;
  for (const part of parts) {
    if (part.role !== previous) { result += '\x1b[0m' + styles[part.role]; previous = part.role; }
    result += part.text;
  }
  return result + '\x1b[0m';
}
export function layoutLine(line, width) {
  width = Math.max(1, width);
  const clusters = graphemes(line);
  const largest = clusters.reduce((max, c) => Math.max(max, Math.min(width, c.cells)), 1);
  // Gutters are decoration; discard them before escaping otherwise fitting text.
  const prefix = width - stringWidth(line.prefix) >= largest ? line.prefix : '';
  const budget = width - stringWidth(prefix);
  const units = [];
  for (const c of clusters) {
    if (c.escaped || c.cells > width) {
      let sub = 0;
      for (const { segment } of segmenter.segment(c.text)) {
        const cells = stringWidth(segment);
        if (cells > width) {
          for (const text of escapeCluster(segment)) units.push({ ...c, text, cells: 1, sub: sub++ });
        } else units.push({ ...c, text: segment, cells, sub: sub++ });
      }
    } else units.push(c);
  }
  const rows = [];
  let start = 0;
  do {
    let end = start, cells = 0, wordBreak = -1;
    while (end < units.length && cells + units[end].cells <= budget) {
      cells += units[end].cells;
      if (/^\s+$/u.test(units[end].text)) wordBreak = end + 1;
      end++;
    }
    if (line.mode === 'prose' && end < units.length && wordBreak > start) end = wordBreak;
    const parts = units.slice(start, end);
    const gutter = rows.length && prefix ? line.continuation ?? prefix : prefix;
    rows.push({ text: serialize([{ text: gutter, role: 'quote' }, ...parts]),
      start: units[start]?.offset ?? 0, end: (units[end - 1]?.offset ?? -1) + 1,
      subStart: units[start]?.sub ?? 0, subEnd: units[end - 1]?.sub === undefined ? Infinity : units[end - 1].sub + 1 });
    start = end;
  } while (start < units.length);
  return rows;
}
export function layoutItem(lines, width) {
  return lines.flatMap((line, logical) => layoutLine(line, width).map(row => ({ ...row, logical })));
}
export function chrome(text, width) {
  return layoutLine(literal(text, 'meta')[0], width)[0].text;
}
export function lineText(line) { return line.runs.map(r => r.text).join(''); }
