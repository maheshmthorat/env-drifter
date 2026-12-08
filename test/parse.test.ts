import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDotenv } from '@maheshmthorat/env-drift';

describe('parseDotenv', () => {
  it('reads plain, exported and spaced assignments', () => {
    const { values } = parseDotenv('A=1\nexport B=two\nC = three \n  D=4');
    assert.deepEqual(Object.fromEntries(values), { A: '1', B: 'two', C: 'three', D: '4' });
  });

  it('handles quotes, escapes and inline comments', () => {
    const parsed = parseDotenv(
      [
        'DQ="hello\\nworld" # greeting',
        "SQ='literal \\n $HOME'",
        'BT=`back tick`',
        'HASH=value # comment',
        'ANCHOR=https://x.dev/#top',
        'EMPTY=',
        'EMPTY_COMMENT= # @optional',
        'PADDED="  padded  "',
        'ESCAPED="say \\"hi\\" \\\\ ok"',
        'INNER=two words',
      ].join('\n'),
    );
    const v = Object.fromEntries(parsed.values);
    assert.equal(v.DQ, 'hello\nworld');
    assert.equal(v.SQ, 'literal \\n $HOME');
    assert.equal(v.BT, 'back tick');
    assert.equal(v.HASH, 'value');
    assert.equal(v.ANCHOR, 'https://x.dev/#top');
    assert.equal(v.EMPTY, '');
    assert.equal(v.EMPTY_COMMENT, '');
    assert.equal(v.PADDED, '  padded  ');
    assert.equal(v.ESCAPED, 'say "hi" \\ ok');
    assert.equal(v.INNER, 'two words');
    assert.equal(parsed.entries[0]?.comment, 'greeting');
    assert.equal(parsed.entries.find((e) => e.key === 'EMPTY_COMMENT')?.comment, '@optional');
    assert.deepEqual(parsed.errors, []);
  });

  it('reads multi-line quoted values', () => {
    const parsed = parseDotenv('KEY="-----BEGIN-----\nabc\n-----END-----"\nNEXT=1');
    assert.equal(parsed.values.get('KEY'), '-----BEGIN-----\nabc\n-----END-----');
    assert.equal(parsed.entries[0]?.endLine, 3);
    assert.equal(parsed.lines.get('NEXT'), 4);
  });

  it('handles CRLF line endings and a BOM', () => {
    const parsed = parseDotenv('﻿A=1\r\nB="x"\r\n');
    assert.deepEqual(Object.fromEntries(parsed.values), { A: '1', B: 'x' });
    assert.equal(parsed.eol, '\r\n');
  });

  it('reports malformed lines without swallowing the rest of the file', () => {
    const parsed = parseDotenv('GOOD=1\nJUSTKEY\n!!!\nBROKEN="unterminated\nAFTER=2\nQ="x" trailing');
    assert.deepEqual(
      parsed.errors.map((e) => e.line),
      [2, 3, 4, 6],
    );
    assert.match(parsed.errors[0]!.message, /JUSTKEY/);
    assert.equal(parsed.values.get('AFTER'), '2');
    assert.equal(parsed.values.get('Q'), 'x');
  });

  it('warns when a multi-line value seems to swallow assignments', () => {
    const parsed = parseDotenv('A="open\nB=2\nC=3"\nD=4');
    assert.equal(parsed.values.get('A'), 'open\nB=2\nC=3');
    assert.match(parsed.errors[0]!.message, /spans lines 1–3 .*closing quote missing/);
    assert.equal(parsed.values.get('D'), '4');
  });

  it('lets the last duplicate win and collects comments directly above', () => {
    const parsed = parseDotenv('# about A\n# @type=number\nA=1\n\n# detached\n\nA=2\n');
    assert.equal(parsed.values.get('A'), '2');
    assert.equal(parsed.lines.get('A'), 7);
    assert.deepEqual(parsed.entries[0]?.leadingComments, ['about A', '@type=number']);
    assert.deepEqual(parsed.entries[1]?.leadingComments, []);
  });

  it('tracks whether the file ends with a newline', () => {
    assert.equal(parseDotenv('A=1\n').endsWithNewline, true);
    assert.equal(parseDotenv('A=1').endsWithNewline, false);
    assert.equal(parseDotenv('').endsWithNewline, true);
  });
});
