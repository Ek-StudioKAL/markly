import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMail, build, convert, dec, addrs, text } from '../../src/mail.js';
import { ZipError } from '../../src/zipguard.js';

// Samples built by tools/make-notebook-mail-samples.mjs. The sanitizer needs a browser, so what it does with hostile
// mail is checked in tools/interact.mjs; here is the parser, and the HTML before office.js finishes it.
const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const mail = (s) => parseMail(new Uint8Array(Buffer.from(s.replace(/\n/g, '\r\n'), 'latin1')));
const show = (name, o = {}) => build(parseMail(read(name)), { fmtSize: (n) => `${n} B`, ...o });

test('RFC 2047 encoded words: Q and B, charsets, joined neighbours, and a split character', () => {
  assert.equal(dec('=?UTF-8?Q?caf=C3=A9_au_lait?='), 'café au lait');
  assert.equal(dec('=?UTF-8?B?w4lsw6hnYW50ZSDDiXZl?='), 'Élègante Éve');
  assert.equal(dec('=?iso-8859-1?q?Andr=E9?= <a@b.c>'), 'André <a@b.c>');
  assert.equal(dec('=?UTF-8?B?15XXqg==?= =?UTF-8?B?15XXlQ==?='), 'ותוו'); // two words: the space between them goes
  // a character cut between two words of one charset is put back together
  assert.equal(dec('=?UTF-8?Q?=D7?= =?UTF-8?Q?=A9=D7=9C?='), 'של');
  assert.equal(dec('Re: =?UTF-8?Q?x?= and =?UTF-8?Q?y?='), 'Re: x and y');
  assert.equal(dec('plain'), 'plain');
  assert.equal(dec('=?windows-1255?B?+ezl7Q==?='), 'שלום');
  assert.equal(dec('=?iso-8859-8-i?Q?=F9=EC=E5=ED?='), 'שלום');
  assert.equal(dec('=?no-such-charset?Q?abc?='), 'abc'); // an unknown label falls back to the guess
  assert.equal(dec(Buffer.from('Grüße', 'utf8').toString('latin1')), 'Grüße'); // raw UTF-8 in a header
});

test('addresses: names, quotes, comments, commas inside quotes, groups', () => {
  assert.deepEqual(addrs('"Lee, Ann" <ann@x.org>, bob@x.org, Eve (Eve E.) <eve@x.org>'), [
    { name: 'Lee, Ann', addr: 'ann@x.org' }, { name: '', addr: 'bob@x.org' }, { name: 'Eve (Eve E.)', addr: 'eve@x.org' }]);
  assert.deepEqual(addrs('carol@x.org (Carol)'), [{ name: 'Carol', addr: 'carol@x.org' }]);
  assert.deepEqual(addrs('=?UTF-8?B?15PXoNeU?= <d@x.org>'), [{ name: 'דנה', addr: 'd@x.org' }]);
  assert.deepEqual(addrs(''), []);
});

test('a plain message: headers, flowed lines joined, quotes, links', () => {
  const r = show('plain.eml', { linkifyUrls: (h) => h.replace(/https:\/\/\S+/, (u) => `<span class="bare-url">${u}</span>`) });
  assert.match(r.html, /<p class="mail-subject">Plain note<\/p>/);
  assert.match(r.html, /<dt>From<\/dt><dd><span class="mail-who">sender@example\.com<\/span><\/dd>/);
  assert.match(r.html, /<dt>Date<\/dt><dd>[^<]*2026/);
  assert.match(r.html, /because it was too wide, and the next line continues it\. See <span class="bare-url">https:\/\/example\.com\/page<\/span> for more\./);
  assert.match(r.html, /<blockquote><p>A quoted line<br>and another<\/p><\/blockquote>/);
  assert.equal(r.remote, 0);
});

test('the newsletter: alternative picks the HTML; the cid picture is embedded; remote ones are counted, not loaded', () => {
  const r = show('newsletter.eml');
  assert.doesNotMatch(r.html, /Plain version of the newsletter/);
  assert.match(r.html, /<img src="data:image\/png;base64,iVBOR[^"]*" alt="Logo"/);
  assert.equal(r.remote, 3); // the tracking pixel, the "//" one and a CSS background; the missing cid is not remote
  assert.match(r.html, /3 remote pictures were not loaded, so the sender can't tell/);
  assert.match(r.html, /Spring newsletter — café and more/);
  assert.match(r.html, /<dd><span class="mail-who">Ann Lee <span class="mail-addr">&lt;ann@example\.org&gt;<\/span><\/span>, <span class="mail-who">bob@example\.org<\/span><\/dd>/);
  assert.match(r.html, /Élègante Éve/);
  // the used cid picture is not listed as an attachment; the others are, with RFC 2231 and encoded-word names
  assert.match(r.html, /Attachments \(2\)/);
  assert.match(r.html, /résumé-with-a-very-long-name\.pdf<\/bdi><span class="mail-att-meta">application\/pdf · 3000 B/);
  assert.match(r.html, /דוח\.zip<\/bdi><span class="mail-att-meta">application\/octet-stream · 150 B/);
  assert.doesNotMatch(r.html, /logo\.png<\/bdi>/);
});

test('Hebrew mail: Windows-1255 (quoted-printable) and ISO-8859-8-i (base64), in headers and bodies', () => {
  const a = show('hebrew-1255.eml').html;
  assert.match(a, /<p class="mail-subject">סיכום פגישה<\/p>/);
  assert.match(a, /דנה כהן <span class="mail-addr">&lt;dana@example\.com&gt;/);
  assert.match(a, /<p>שלום רב,<\/p><p>זוהי הודעה בעברית בקידוד Windows-1255\.<br>תודה, דנה<\/p>/);
  const b = show('hebrew-8-i.eml').html;
  assert.match(b, /<p class="mail-subject">הצעה<\/p>/);
  assert.match(b, /<p>שלום, זוהי הודעת <b>HTML<\/b> בעברית\.<\/p>/);
  assert.doesNotMatch(a + b, /\ufffd/);
});

test('a forwarded message is shown under the main one, with its own attachments', () => {
  const r = show('forwarded.eml').html;
  assert.match(r, /Please see the message below\./);
  const nested = r.slice(r.indexOf('mail-nested'));
  assert.match(nested, /Quarterly figures/);
  assert.match(nested, /The figures are attached\./);
  assert.match(nested, /figures\.csv<\/bdi><span class="mail-att-meta">text\/csv · 24 B/);
  assert.ok(r.indexOf('Please see') < r.indexOf('mail-nested'));
});

test('parts: boundaries that look alike, a missing closing line, base64 with line breaks, quoted-printable soft breaks', () => {
  const m = mail('From: a@b.c\nContent-Type: multipart/mixed; boundary=b1\n\n--b1x\nnot a boundary\n--b1\nContent-Type: text/plain\n\nfirst\n--b1\nContent-Type: text/plain\nContent-Transfer-Encoding: quoted-printable\n\nsecond =\nline =3D done\n--b1\nContent-Type: text/plain\nContent-Transfer-Encoding: base64\n\naGVs\nbG8=\n');
  assert.deepEqual(m.blocks.map((b) => b.text), ['first', 'second line = done', 'hello']);
});

test('a file that is not a message is refused; a message without a body shows its headers', () => {
  assert.throws(() => parseMail(read('damaged.eml')), (e) => e instanceof ZipError && e.code === 'notzip');
  assert.throws(() => parseMail(read('word.rtf')), ZipError);
  assert.throws(() => parseMail(new Uint8Array()), ZipError);
  assert.match(build(mail('Subject: Empty\nFrom: a@b.c\n')).html, /Empty/);
  assert.match(build(mail('Subject: Empty\nFrom: a@b.c\n\n')).html, /mail-subject/);
});

test('an mbox "From " line first is ignored; headers fold; charset labels are guessed when wrong', () => {
  const m = mail('From me@example.com Mon Jan  1 10:00:00 2026\nSubject: folded\n  subject line\nFrom: me@example.com\n\nhi');
  assert.equal(m.h.subject[0], 'folded subject line');
  assert.equal(text('\xf9\xec\xe5\xed', 'windows-1255'), 'שלום');
  assert.equal(text('\xf9\xec\xe5\xed', 'x-made-up'), 'שלום'); // the guess for files: Windows-1255
  assert.equal(text('caf\xc3\xa9', ''), 'café');
});

test('the note for the toolbar counts remote pictures', async () => {
  assert.match((await convert(read('newsletter.eml'), {})).note, /^3 remote pictures not loaded$/);
  assert.equal((await convert(read('plain.eml'), {})).note, '');
});

test('200 attachments are listed at once, and a huge list is cut', () => {
  const part = (i) => `--b\nContent-Type: application/octet-stream; name="f${i}.bin"\nContent-Transfer-Encoding: base64\n\nAAAA\n`;
  const body = (n) => `From: a@b.c\nContent-Type: multipart/mixed; boundary=b\n\n${Array.from({ length: n }, (_, i) => part(i)).join('')}--b--\n`;
  const t0 = Date.now();
  const r = build(mail(body(200)));
  assert.match(r.html, /Attachments \(200\)/);
  assert.equal((r.html.match(/mail-att-row/g) || []).length, 200);
  assert.match(build(mail(body(1200))).html, /and 200 more/);
  assert.ok(Date.now() - t0 < 1500);
});

const eml = (head, body = 'hi') => parseMail(new TextEncoder().encode(`From: a@b.c\n${head}\n\n${body}`));

test('a comma inside an encoded name does not make two people', () => {
  const h = build(eml('To: =?utf-8?Q?Doe=2C_John?= <john@x.org>, "Roe, Jane" <jane@x.org>, Zoé <zoe@x.org>')).html;
  assert.deepEqual([...h.matchAll(/<span class="mail-who">(.*?)<\/span>(?:<\/span>)?/g)].map((m) => m[1].replace(/<[^>]+>/g, '')), ['a@b.c', 'Doe, John &lt;john@x.org&gt;', 'Roe, Jane &lt;jane@x.org&gt;', 'Zoé &lt;zoe@x.org&gt;']);
});

test('remote video and sound are counted with the pictures', () => {
  const html = 'Content-Type: text/html';
  assert.equal(build(eml(html, '<video src="https://t.example/v.mp4"></video><audio src=//t.example/a.mp3></audio><video><source src="http://t.example/s.webm"></video><img src="cid:x"><a href="https://ok.example">link</a>')).remote, 3);
});

test('one inline picture used again and again stops at a total', () => {
  const m = eml('Content-Type: multipart/related; boundary=b', `--b\nContent-Type: text/html\n\n${'<img src=cid:p>'.repeat(400)}\n--b\nContent-Type: image/png\nContent-ID: <p>\nContent-Transfer-Encoding: base64\n\n${'A'.repeat(2.7e6)}\n--b--`);
  assert.equal((build(m).html.match(/src="data:/g) || []).length, 12); // 24 MB
});

test('hostile messages take no longer than others', () => {
  const html = 'Content-Type: text/html';
  for (const [name, head, body] of [['unclosed tags', html, '<img '.repeat(60000)], ['addresses', 'To: ' + '(<'.repeat(100000)], ['blanks', 'X: y', 'x' + ' '.repeat(300000) + 'x'], ['blanks in a link', html, '<img src=' + ' '.repeat(100000) + 'x> url(' + ' '.repeat(100000)]]) {
    const t = Date.now(); build(eml(head, body)); assert.ok(Date.now() - t < 5000, `${name}: ${Date.now() - t} ms`); // they took minutes
  }
});
