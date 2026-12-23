import test from 'node:test';
import assert from 'node:assert/strict';
import { formatJson } from '../../src/format.js';

const f = (s, o) => formatJson(s, o);

test('pretty-prints with two spaces, keeps key order, ends with one newline', () => {
  assert.equal(f('{"b":1,"a":2}'), '{\n  "b": 1,\n  "a": 2\n}\n');
  assert.equal(f('{"a":1}\n\n\n'), '{\n  "a": 1\n}\n');
  assert.equal(f('{\n"a":\n1}'), '{\n  "a": 1\n}\n');
  assert.equal(f('{"a":{"b":{"c":[1,{"d":2}]}}}'),
    '{\n  "a": {\n    "b": {\n      "c": [\n        1,\n        {\n          "d": 2\n        }\n      ]\n    }\n  }\n}\n');
});

test('empty containers and scalars', () => {
  assert.equal(f('[]'), '[]\n');
  assert.equal(f('{}'), '{}\n');
  assert.equal(f('{"a":[],"b":{}}'), '{\n  "a": [],\n  "b": {}\n}\n');
  assert.equal(f('"s"'), '"s"\n');
});

test('short arrays of plain values stay on one line; longer or nested ones break', () => {
  assert.equal(f('[1,2,3]'), '[1, 2, 3]\n');
  assert.equal(f('{"k":[true,false,null,"s",-1.5e-3]}'), '{\n  "k": [true, false, null, "s", -1.5e-3]\n}\n');
  assert.equal(f('{"a":[1,[2,3]]}'), '{\n  "a": [\n    1,\n    [2, 3]\n  ]\n}\n');
  assert.equal(f('{"a":[{"x":1},{"y":2}]}'), '{\n  "a": [\n    {\n      "x": 1\n    },\n    {\n      "y": 2\n    }\n  ]\n}\n');
  const long = Array.from({ length: 40 }, (_, i) => i + 1000);
  assert.equal(f(JSON.stringify(long)), '[\n' + long.map((n) => '  ' + n).join(',\n') + '\n]\n', 'over 80 columns: one item per line');
});

test('numbers are copied as written (no precision loss, no reformatting)', () => {
  assert.equal(f('12345678901234567890123.5e+10'), '12345678901234567890123.5e+10\n');
  assert.equal(f('{"n":1e400,"m":-0.0,"big":9007199254740993}'), '{\n  "n": 1e400,\n  "m": -0.0,\n  "big": 9007199254740993\n}\n');
});

test('strings keep their escapes and quote style', () => {
  assert.equal(f('{"a":"x\\"y","b":"\\u00e9\\n"}'), '{\n  "a": "x\\"y",\n  "b": "\\u00e9\\n"\n}\n');
  assert.equal(f('{"é":"א"}'), '{\n  "é": "א"\n}\n');
  assert.equal(f("{'a':1}", { strict: false }), "{\n  'a': 1\n}\n", 'single quotes are kept in lenient mode');
});

test('a leading BOM is dropped', () => {
  assert.equal(f('\ufeff{"a":1}'), '{\n  "a": 1\n}\n');
});

test('lenient mode (JSONC): comments are kept, trailing commas dropped', () => {
  const o = { strict: false };
  assert.equal(f('{"a":1,}', o), '{\n  "a": 1\n}\n');
  assert.equal(f('{"a":[1,2,],}', o), '{\n  "a": [1, 2]\n}\n');
  assert.equal(f('// c\n{"a":1, // t\n"b":2}', o), '// c\n{\n  "a": 1, // t\n  "b": 2\n}\n');
  assert.equal(f('[1,2,// c\n3]', o), '[\n  1,\n  2, // c\n  3\n]\n');
  assert.equal(f('/* x */{"a":1}', o), '/* x */\n{\n  "a": 1\n}\n');
  assert.equal(f('{"a":1}\n// end', o), '{\n  "a": 1\n}\n// end\n');
});

test('strict mode rejects what JSON.parse rejects, and reports a line for positioned errors', () => {
  assert.throws(() => f('{"a":1,}'));
  assert.throws(() => f('// c\n{"a":1}'), 'comments are not JSON');
  assert.throws(() => f('{"a":'));
  assert.throws(() => f(''));
  assert.throws(() => f('{\n"a":1,\n}'), /on line 3$/);
  assert.throws(() => f('{"a":1}\n}'), /line/);
});

test('lenient mode reports structural errors with a line', () => {
  const o = { strict: false };
  assert.throws(() => f('{"a" 1}', o), /Expected ":" after "a" on line 1/);
  assert.throws(() => f('{"a":1}x', o), /Unexpected content after the end on line 1/);
  assert.throws(() => f('{"a":"x\ny"}', o), /Unterminated string on line 1/);
  assert.throws(() => f('/* never closed', o), /Unterminated comment on line 1/);
  assert.throws(() => f('{"a":1', o), /Expected "," or "}"/);
  assert.throws(() => f('', o), /Unexpected end of file/);
});

test('output of strict mode parses back to the same value', () => {
  const src = '{"z":[1,2,{"y":null}],"a":{"q":"w","e":[]},"n":-1.25e2}';
  assert.deepEqual(JSON.parse(f(src)), JSON.parse(src));
  assert.equal(f(f(src)), f(src), 'formatting is idempotent');
});

test('lenient mode: comments before a comma', () => {
  const g = (x) => f(x, { strict: false });
  assert.equal(g('{"a":1 /* t */,"b":2}'), '{\n  "a": 1 /* t */,\n  "b": 2\n}\n');
  assert.equal(g('{"a":1 // one\n,"b":2}'), '{\n  "a": 1, // one\n  "b": 2\n}\n');
  assert.equal(g('[{"a":1} /* x */ // y\n,2]'), '[\n  {\n    "a": 1\n  } /* x */, // y\n  2\n]\n');
  assert.equal(g('{"a":1 /* last */,}'), '{\n  "a": 1 /* last */\n}\n');
  for (const x of ['{"a":1 /* t */,"b":2}', '{"a":1 // one\n,"b":2}', '[{"a":1} /* x */ // y\n,2]']) assert.equal(g(g(x)), g(x)); // stable
});
