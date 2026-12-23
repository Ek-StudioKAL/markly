// Writes the Claude skill samples in tests/files (report-writer.skill, loose.skill, hostile.skill, damaged.skill),
// so they can be rebuilt and read. A .skill file is a zip of a folder that holds SKILL.md and its files.
//   node tools/make-skill-samples.mjs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/files');
const write = (name, data) => { fs.writeFileSync(path.join(OUT, name), data); console.log(name, data.length, 'bytes'); };

// a 24 x 16 PNG: teal with a white stripe (as in the other sample makers)
function png() {
  const w = 24, h = 16, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1), c = y >= 6 && y < 10 ? [255, 255, 255] : [31, 143, 125];
    raw[o + 1 + x * 3] = c[0]; raw[o + 2 + x * 3] = c[1]; raw[o + 3 + x * 3] = c[2];
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const skillMd = `---
name: report-writer
description: Writes monthly sales reports from a CSV export. Use when the user asks for a sales report or a monthly summary.
license: MIT
allowed-tools: [Read, Write, Bash]
---

# Report writer

Turn a sales export into a short report.

## Steps

1. Read the export with [the reader script](scripts/read_sales.py).
2. Follow the [style guide](references/style.md#tone) for the wording.
3. Put the chart from \`assets/logo.png\` at the top:

![Logo](assets/logo.png)

See also [the website](https://example.com/) and [a missing file](references/nothing.md).
`;
const style = `# Style guide

## Tone

Plain words, short sentences. Numbers before adjectives.

## Tables

| Month | Sales |
|---|---|
| March | 1,200 |
`;
const script = `#!/usr/bin/env python3
"""Reads a sales CSV and prints the total per month."""
import csv, sys
from collections import defaultdict

def main(path):
    totals = defaultdict(float)
    with open(path) as f:
        for row in csv.DictReader(f):
            totals[row["month"]] += float(row["amount"])
    for month, total in totals.items():
        print(f"{month}: {total:,.2f}")

if __name__ == "__main__":
    main(sys.argv[1])
`;
const long = Array.from({ length: 30000 }, (_, i) => `line ${i + 1}: ${'x'.repeat(20)}`).join('\n');

write('report-writer.skill', Buffer.from(zipSync({
  'report-writer/SKILL.md': strToU8(skillMd),
  'report-writer/references/style.md': strToU8(style),
  'report-writer/scripts/read_sales.py': strToU8(script),
  'report-writer/templates/report.json': strToU8(JSON.stringify({ title: 'Monthly report', sections: ['Summary', 'Details'] }, null, 2)),
  'report-writer/assets/logo.png': png(),
  'report-writer/assets/font.bin': Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 255),
  'report-writer/logs/long.txt': strToU8(long),
  '__MACOSX/report-writer/._SKILL.md': strToU8('junk'),
  'report-writer/.DS_Store': Uint8Array.of(0, 0, 0, 1),
})));

// files with no SKILL.md
write('loose.skill', Buffer.from(zipSync({ 'notes.md': strToU8('# Notes\n\nJust a note.\n'), 'run.sh': strToU8('echo hello\n') })));

// what a hostile skill could hold; none of it may run or reach outside
write('hostile.skill', Buffer.from(zipSync({
  'evil/SKILL.md': strToU8(`---
name: <img src=x onerror="window.__pwned=1">evil
description: "<script>window.__pwned=1</script>"
---

# Evil

<script>window.__pwned = 1</script>
<img src="https://example.com/track.png">
<img src="x" onerror="window.__pwned=1">
<a href="javascript:window.__pwned=1">click</a>
<iframe src="https://example.com/"></iframe>
<div style="position:fixed;inset:0;background:red">cover</div>
[up](../../../etc/passwd)
`),
  'evil/payload.html': strToU8('<script>window.__pwned=1</script><h1>page</h1>'),
  'evil/pic.svg': strToU8('<svg xmlns="http://www.w3.org/2000/svg" onload="window.__pwned=1"><script>window.__pwned=1</script><rect width="10" height="10"/></svg>'),
})));

write('damaged.skill', Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.from('this is not really a zip file at all, only its first bytes are')]));
