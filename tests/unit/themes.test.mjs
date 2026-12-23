import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The softer pages (style.css): every text, link and code colour keeps at least 4.5:1 on the surfaces it is used on.
const css = fs.readFileSync(new URL('../../src/style.css', import.meta.url), 'utf8');
const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}|var\(--[\w-]+\))/g)].map((m) => [m[1], m[2]]));
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const shared = vars(/\[data-theme='sage'\], \[data-theme='mist'\], \[data-theme='paper'\] \{([^}]*)\}/.exec(css)[1]);

for (const name of ['sage', 'mist', 'paper']) {
  test(`${name}: readable everywhere`, () => {
    const t = { ...shared, ...vars(new RegExp(`\\n\\[data-theme='${name}'\\] \\{([^}]*)\\}`).exec(css)[1]) };
    const at = (k) => (t[k].startsWith('var') ? t[t[k].slice(6, -1)] : t[k]);
    for (const k of Object.keys(t).filter((k) => /^(text|muted|faint|accent$|link|danger|hl-|note|tip|important|warning|caution)/.test(k) && !k.endsWith('-bg'))) {
      for (const on of /^hl-/.test(k) ? ['bg', 'code-bg'] : /^(text|muted|faint|accent)/.test(k) ? ['bg', 'surface', 'surface-2'] : ['bg']) {
        assert.ok(contrast(at(k), at(on)) >= 4.5, `${k} on ${on}: ${contrast(at(k), at(on)).toFixed(2)}`);
      }
    }
  });
}
