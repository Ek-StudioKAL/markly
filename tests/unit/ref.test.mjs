// Unit tests for the pure parts of src/ref.js (node --test tests/unit)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRef, normalizePath, pathAlternatives, needsHome } from '../../src/ref.js';

const HOME = '/Users/me';
const alts = (t, home = HOME) => pathAlternatives(t, { home });
const paths = (t, home) => alts(t, home).map((x) => x.path);

test('parseRef: lines, ranges, columns and links', () => {
  assert.deepEqual(parseRef('42'), { path: '', a: 42, b: 42 });
  assert.deepEqual(parseRef('docs/guide.md:42-45'), { path: 'docs/guide.md', a: 42, b: 45 });
  assert.deepEqual(parseRef('/a/b.md:3:7'), { path: '/a/b.md', a: 3, b: 3 });
  assert.deepEqual(parseRef('a.md#L5-L9'), { path: 'a.md', a: 5, b: 9 });
  assert.equal(parseRef('   '), null);
});

test('normalizePath: quotes, file URLs, home', () => {
  assert.equal(normalizePath('"/Users/me/My Notes/a.md"'), '/Users/me/My Notes/a.md');
  assert.equal(normalizePath("'/Users/me/a.md'"), '/Users/me/a.md');
  assert.equal(normalizePath('file:///Users/me/My%20Notes/%D7%A9%D7%9C%D7%95%D7%9D.md'), '/Users/me/My Notes/שלום.md');
  assert.equal(normalizePath('file://localhost/Users/me/a.md'), '/Users/me/a.md');
  assert.equal(normalizePath('file:///C:/Users/me/a.md'), 'C:/Users/me/a.md');
  assert.equal(normalizePath('~/notes/todo.md', { home: HOME }), '/Users/me/notes/todo.md');
  assert.equal(normalizePath('$HOME/notes/todo.md', { home: HOME }), '/Users/me/notes/todo.md');
  assert.equal(normalizePath('${HOME}/x.md', { home: HOME }), '/Users/me/x.md');
  assert.equal(normalizePath('~', { home: HOME }), '/Users/me');
  assert.equal(normalizePath('~/x.md', { home: '/Users/me/' }), '/Users/me/x.md');
  assert.equal(normalizePath('~/x.md', { home: 'C:\\Users\\me' }), 'C:\\Users\\me\\x.md');
  assert.equal(normalizePath('~/x.md'), '~/x.md'); // no home known: left as is
  assert.equal(normalizePath('~user/x.md', { home: HOME }), '~user/x.md');
});

test('normalizePath: shell escapes only in POSIX paths', () => {
  assert.equal(normalizePath('/Users/me/My\\ Notes/a\\ \\(2\\).md'), '/Users/me/My Notes/a (2).md');
  assert.equal(normalizePath("/Users/me/it\\'s.md"), "/Users/me/it's.md");
  assert.equal(normalizePath('/Users/me/a\\&b.md'), '/Users/me/a&b.md');
  assert.equal(normalizePath('/Users/me/My\\ Notes/a.md', { loose: false }), '/Users/me/My\\ Notes/a.md');
  assert.equal(normalizePath('C:\\Users\\me\\My Notes\\a (2).md'), 'C:\\Users\\me\\My Notes\\a (2).md');
  assert.equal(normalizePath('C:\\Users\\me\\a b.md'), 'C:\\Users\\me\\a b.md');
  assert.equal(normalizePath('\\\\server\\share\\a(1).md'), '\\\\server\\share\\a(1).md');
  assert.equal(normalizePath('"C:\\Users\\me\\a\\ b.md"'), 'C:\\Users\\me\\a\\ b.md');
});

test('normalizePath: trailing punctuation only when loose', () => {
  assert.equal(normalizePath('/a/b.md.'), '/a/b.md');
  assert.equal(normalizePath('/a/b.md;'), '/a/b.md');
  assert.equal(normalizePath('/a/notes.', { loose: false }), '/a/notes.');
});

test('names are not mangled', () => {
  for (const name of ['/Users/me/שלום עולם.md', '/Users/me/a (1).md', "/Users/me/it's here.md", '/Users/me/C# notes.md', '/Users/me/a#b.md', '/Users/me/50%.md', '/Users/me/a&b.md']) {
    assert.equal(paths(name)[0], name, name);
    assert.deepEqual(alts(name)[0], { path: name, a: 0, b: 0 });
  }
  const win = 'C:\\Users\\me\\שלום (2) it\'s.md';
  assert.equal(paths(win)[0], win);
});

test('ambiguous time in a name: the whole string comes first', () => {
  const p = '/Users/me/2024-01-02 12:30 notes.md';
  const a = alts(p);
  assert.deepEqual(a[0], { path: p, a: 0, b: 0 });
  assert.ok(a.some((x) => x.path === '/Users/me/2024-01-02 12' && x.a === 30), 'line reading is still offered');
  assert.equal(a.findIndex((x) => x.a === 30) > 0, true);
});

test('line numbers on a path', () => {
  const a = alts('/Users/me/a.md:42-45');
  assert.deepEqual(a.map((x) => [x.path, x.a, x.b]), [['/Users/me/a.md:42-45', 0, 0], ['/Users/me/a.md', 42, 45]]);
  assert.deepEqual(alts('~/notes/todo.md:42')[1], { path: '/Users/me/notes/todo.md', a: 42, b: 42 });
  assert.deepEqual(alts('C:\\a\\b.md:7')[1], { path: 'C:\\a\\b.md', a: 7, b: 7 });
});

test('quoted, escaped and URL forms', () => {
  assert.ok(paths('"/Users/me/My Notes/a.md"').includes('/Users/me/My Notes/a.md'));
  assert.ok(paths('/Users/me/My\\ Notes/a.md').includes('/Users/me/My Notes/a.md'));
  assert.equal(paths('/Users/me/My\\ Notes/a.md')[0], '/Users/me/My\\ Notes/a.md'); // a file with the backslash wins if it exists
  assert.ok(paths('file:///Users/me/My%20Notes/a.md').includes('/Users/me/My Notes/a.md'));
  assert.ok(paths('"~/My Notes/a.md":12').includes('/Users/me/My Notes/a.md'));
});

test('first line of a multi-line paste; line number alone', () => {
  assert.equal(paths('/Users/me/a.md:3\n> a quote\n')[1], '/Users/me/a.md');
  assert.deepEqual(alts('42'), [{ path: '', a: 42, b: 42 }]);
  assert.deepEqual(alts(''), []);
});

test('needsHome', () => {
  assert.equal(needsHome('~/a.md'), true);
  assert.equal(needsHome('"$HOME/a.md"'), true);
  assert.equal(needsHome('/Users/me/~/a.md'), false);
  assert.equal(needsHome('~notes.md'), false);
});
