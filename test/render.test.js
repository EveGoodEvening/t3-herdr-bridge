import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters as strip } from 'node:util';
import stringWidth from 'string-width';
import { presentItem, layoutLine, layoutItem, lineText } from '../src/render.js';

const item = (text, type = 'assistant_message') => ({ type, status: 'completed', text });
const visible = (text, type) => layoutItem(presentItem(item(text, type)), 100).map(r => strip(r.text)).join('\n');

test('conversational formatting preserves structure and literal fallbacks', () => {
  const source = '# Heading\n\n**bold** and *em* and `**literal**`\n\n3. third\n   - nested\n4. fourth\n\n> quote\n\n[label](https://example.test)\n\n~~~js\n  **code**\n~~~';
  const text = visible(source);
  assert.match(text, /Heading/);
  assert.match(text, /bold and em and \*\*literal\*\*/);
  assert.match(text, /3\. third\n   - nested\n4\. fourth/);
  assert.match(text, /> quote/);
  assert.match(text, /label \(https:\/\/example.test\)/);
  assert.match(text, /\|   \*\*code\*\*/);
  for (const type of ['command_execution', 'file_change', 'dynamic_tool', 'subagent', 'future_type']) {
    assert.ok(visible(source, type).includes(source));
  }
  for (const source of ['| a | b |\n| - | - |\n| c | d |', '<b>raw html</b>', '~~unsupported~~']) {
    assert.ok(visible(source).includes(source));
  }
  assert.match(visible('Setext\n======'), /Setext/);
  const list = layoutItem(presentItem(item('3. abcdefghijklmnop')), 10).map(r => strip(r.text));
  assert.ok(list.includes('3. abcdefg'));
  assert.ok(list.includes('   hijklmn'));
});

test('first nested blocks retain their markers and hanging continuations', () => {
  const body = 'abcdefghijklmno';
  for (const [source, wide, wrapped] of [
    [`- 5. ${body}\n  6. second`, ['- 5. abcdefghijklmno', '  6. second'],
      ['- 5. abcdefg', '     hijklmn', '     o', '  6. second']],
    [`- > ${body}\n  > second`, ['- > abcdefghijklmno', '  > second'],
      ['- > abcdefgh', '  > ijklmno', '  > second']],
    [`- \`\`\`text\n    ${body}\n    second\n  \`\`\``, ['- |   abcdefghijklmno', '  |   second'],
      ['- |   abcdef', '  | ghijklmn', '  | o', '  |   second']],
  ]) {
    const lines = presentItem(item(source)).slice(1);
    for (const [width, expected] of [[80, wide], [12, wrapped]]) {
      assert.deepEqual(layoutItem(lines, width).map(row => strip(row.text)), expected);
    }
  }
});

test('lone surrogates escape before UTF-8 row measurement without altering valid Unicode', () => {
  const source = 'A\ud800B\udc00C👩‍💻e\u0301🇨🇳Z';
  const expected = 'A\\u{d800}B\\u{dc00}C👩‍💻e\u0301🇨🇳Z';
  for (const type of ['literal', 'assistant_message']) {
    const lines = presentItem(item(source, type)).slice(1);
    assert.equal(layoutItem(lines, 80).map(row => strip(row.text)).join(''), expected);
    for (const width of [1, 2, 5, 12, 80]) {
      const rows = layoutItem(lines, width).map(row => Buffer.from(strip(row.text)).toString('utf8'));
      assert.ok(rows.every(row => stringWidth(row) <= width), `UTF-8 overflow at ${width}`);
      if (width >= 2) assert.equal(rows.join(''), expected);
      assert.doesNotMatch(rows.join(''), /\ufffd/);
    }
  }
  // A valid pair can cross style boundaries; presentation must join runs first.
  const split = { runs: [{ text: '\ud83d', role: 'strong' }, { text: '\ude00', role: 'emphasis' }],
    mode: 'literal', prefix: '' };
  assert.equal(strip(layoutLine(split, 2)[0].text), '😀');
});

test('fenced body blank lines, spaces and Unicode survive grapheme wrapping without normalization', () => {
  const body = '\n  e\u0301👩‍💻🇨🇳1️⃣中  \n\n    **literal**   \n';
  for (const fence of ['```', '~~~~']) {
    const lines = presentItem(item(`${fence}js\n${body}\n${fence}`)).filter(l => l.runs.some(r => r.role === 'code'));
    assert.equal(lines.map(lineText).join('\n'), body);
    for (const width of [2, 3, 4, 19, 39, 79]) {
      for (const line of lines) {
        const noGutter = { ...line, prefix: '' };
        const rows = layoutLine(noGutter, width);
        assert.equal(rows.map(r => strip(r.text)).join(''), lineText(line));
        const boundaries = new Set([0, ...Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(lineText(line)), s => s.index + s.segment.length)]);
        let end = 0;
        for (const row of rows) {
          const text = strip(row.text);
          assert.ok(stringWidth(text) <= width);
          end += text.length;
          assert.ok(boundaries.has(end), `split cluster at ${end}`);
        }
      }
    }
  }
  assert.match(visible('> ```\n>   indented\n>\n> ```'), /> \|   indented\n> \| /);
  assert.match(visible('  ```\n    x\n  ```'), /\|   x/);
});

test('only physically impossible graphemes escape, and widening recovers original text', () => {
  const line = { runs: [{ text: '中👩‍💻e\u0301', role: 'code' }], mode: 'literal', prefix: '| ' };
  const narrow = layoutLine(line, 1).map(r => strip(r.text));
  assert.equal(narrow.join(''), '\\u{4e2d}\\u{1f469}\\u{200d}\\u{1f4bb}e\u0301');
  assert.ok(narrow.every(r => stringWidth(r) <= 1));
  assert.equal(layoutLine({ ...line, prefix: '' }, 2).map(r => strip(r.text)).join(''), '中👩‍💻e\u0301');
});
