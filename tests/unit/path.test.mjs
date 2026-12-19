import test from 'node:test';
import assert from 'node:assert/strict';
import { isWinPath, dirname, basename, isAbsolute, isLocalRef, splitHash, resolvePath, isMarkdownPath } from '../../src/path.js';

test('dirname and basename: POSIX, Windows, UNC', () => {
  const rows = [
    // path, dirname, basename
    ['/a/b.md', '/a', 'b.md'],
    ['a/b', 'a', 'b'],
    ['/a', '/', 'a'],
    ['/', '/', ''],
    ['b.md', '', 'b.md'],
    ['', '', ''],
    ['C:\\x\\y.md', 'C:\\x', 'y.md'],
    ['C:\\', 'C:\\', ''],
    ['C:/x', 'C:/', 'x'],
    ['\\\\srv\\sh\\f', '\\\\srv\\sh', 'f'],
  ];
  for (const [p, d, b] of rows) {
    assert.equal(dirname(p), d, `dirname(${p})`);
    assert.equal(basename(p), b, `basename(${p})`);
  }
});

test('isAbsolute and isWinPath', () => {
  for (const p of ['/a', '/', 'C:\\x', 'C:/x', '\\\\srv\\sh']) assert.equal(isAbsolute(p), true, p);
  for (const p of ['a/b', 'b.md', '', './a', '../a']) assert.equal(isAbsolute(p), false, p);
  for (const p of ['C:\\x\\y', 'C:/x', '\\\\srv\\sh\\f', 'a\\b']) assert.equal(isWinPath(p), true, p);
  for (const p of ['/a/b', 'a/b', 'a', '']) assert.equal(isWinPath(p), false, p);
  assert.equal(isWinPath('a\\b/c'), false, 'a mix of both separators is not treated as Windows unless it has a drive or UNC prefix');
});

test('isLocalRef: relative, absolute, drive and file: refs are local; schemes and anchors are not', () => {
  for (const h of ['a.md', './a', 'C:\\x', 'file:///a', 'FILE:///a', '  a  ']) assert.equal(isLocalRef(h), true, h);
  for (const h of ['#x', '//cdn/x', 'https://x', 'mailto:a', 'data:x', '', undefined, null]) assert.equal(isLocalRef(h), false, String(h));
});

test('splitHash separates the fragment, decodes it and drops ?query', () => {
  assert.deepEqual(splitHash('a/b.md#sec'), ['a/b.md', 'sec']);
  assert.deepEqual(splitHash('a.md#%D7%90'), ['a.md', 'א']);
  assert.deepEqual(splitHash('a.md?x=1#h'), ['a.md', 'h']);
  assert.deepEqual(splitHash('a.md?x'), ['a.md', '']);
  assert.deepEqual(splitHash('a#b#c'), ['a', 'b#c'], 'only the first # splits');
  assert.deepEqual(splitHash('a'), ['a', '']);
  assert.deepEqual(splitHash('C:\\a?b'), ['C:\\a?b', ''], 'a drive path keeps its ?');
  assert.deepEqual(splitHash('a.md#%E0%A4%A'), ['a.md', '%E0%A4%A'], 'a bad escape is kept as written');
});

test('resolvePath: POSIX bases', () => {
  const rows = [
    ['/a/b', 'c.md', '/a/b/c.md'],
    ['/a/b', '../c.md', '/a/c.md'],
    ['/a/b', '../../../c', '/c'], // cannot climb above the root
    ['/a/b/', './c/./d', '/a/b/c/d'],
    ['/a/b', '/x/y', '/x/y'],
    ['/a/b', 'a%20b.md', '/a/b/a b.md'],
    ['/a/b', '%E0%A4%A', '/a/b/%E0%A4%A'],
    ['/a/b', '\\x', '/x'],
    ['', 'c.md', 'c.md'],
    ['', '../c', '../c'], // a relative result keeps leading ..
  ];
  for (const [base, ref, want] of rows) assert.equal(resolvePath(base, ref), want, `${base} + ${ref}`);
});

test('resolvePath: file: URLs', () => {
  assert.equal(resolvePath('/a/b', 'file:///home/x/y.md'), '/home/x/y.md');
  assert.equal(resolvePath('/a', 'file:///a%20b'), '/a b');
  assert.equal(resolvePath('/a/b', 'file:///C:/x/y.md'), 'C:\\x\\y.md');
  assert.equal(resolvePath('C:\\a', 'file:///C:/q'), 'C:\\q');
});

test('resolvePath: Windows bases, drives and UNC', () => {
  const rows = [
    ['C:\\a\\b', 'c.md', 'C:\\a\\b\\c.md'],
    ['C:\\a\\b', '..\\..\\..\\c', 'C:\\c'],
    ['C:\\a\\b', '/x/y', 'C:\\x\\y'], // a rooted path stays on the base drive
    ['C:\\a\\b', 'D:\\z', 'D:\\z'],
    ['/a/b', 'D:\\z', 'D:\\z'], // a drive in the ref wins over a POSIX base
    ['\\\\srv\\sh\\d', 'f.md', '\\\\srv\\sh\\d\\f.md'],
  ];
  for (const [base, ref, want] of rows) assert.equal(resolvePath(base, ref), want, `${base} + ${ref}`);
});

test('isMarkdownPath (path.js) is case-insensitive and needs a dot', () => {
  assert.equal(isMarkdownPath('A.MD'), true);
  assert.equal(isMarkdownPath('a.mdx'), true);
  assert.equal(isMarkdownPath('md'), false);
  assert.equal(isMarkdownPath('a.md.txt'), false);
});
