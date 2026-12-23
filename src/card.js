// What is shown in place of a file Markly can't show, or won't load unasked because it is large: what
// the file is, a picture of it where the system has one, and the programs that open it. Loaded on
// first use. The card is on screen at once; the picture and the programs are filled in when they come.
let ctx, doc, el = null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const btn = (act, label, primary) => `<button type="button" class="${primary ? 'primary-btn' : 'card-btn'}" data-card="${act}">${esc(label)}</button>`;
const a = (s) => (/^(Excel|Illustrator|InDesign|Adobe|Affinity|Audio|Icon|Office|AutoCAD|Outlook|OpenD|[AEIOFLMNRSX][A-Z0-9-]*\b)/.test(s) && !/^(F|L|M|N|R|S|X)[a-z]/.test(s) && !/^(RAR|RTF)/.test(s) ? 'an' : 'a');

/** Where a card leads: to the whole file, its beginning, its bytes as text. Set by app.js (doc.card). */
export function html(d, c, icon) {
  ctx = c; doc = d;
  const { kind, title, message, whole, start, text, found = {} } = d.card;
  const changed = d.modified ? ` · Changed ${new Date(d.modified).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : '';
  const what = found.label || d.card.label;
  const say = message || (kind === 'large'
    ? `This file is large, so Markly waits for your word before opening it.${whole ? '' : ` It opens files like this whole up to ${ctx.fmtSize(d.card.max)}.`}`
    : found.program ? 'Markly shows documents and data. It never runs programs.'
      : /video|audio/i.test(what) ? 'Markly doesn’t play video or sound.'
      : found.unknown ? 'Markly doesn’t know this type, and it isn’t text.'
        : `Markly can’t show ${a(what)} ${/^[A-Z][a-z]+ (picture|audio|archive|drawing|photo|table|database|music)$/.test(what) ? what : what[0] + what.slice(1)}.`);
  return `<div class="vw-card">
    <div class="card-pic">${icon}</div>
    <h2 dir="auto">${esc(title || d.name)}</h2>
    <p class="card-meta">${esc(what ? `${what} · ` : '')}${esc(ctx.fmtSize(d.size ?? 0))}${esc(changed)}</p>
    <p class="card-say">${esc(say)}</p>
    <div class="card-acts"><span class="card-app"></span>${start ? btn('start', 'Show the beginning', true) + btn('end', 'Show the end') : ''}${whole ? btn('whole', 'Open anyway', !start) : ''}${text ? btn('text', 'Show as text') : ''}${btn('reveal', ctx.revealLabel)}</div>
    <p class="card-also" hidden></p></div>`;
}

/** The card is on the page: ask the system for a picture and for programs, each in its own time. */
export function mount(root) {
  el = root.querySelector('.vw-card');
  if (!el) return;
  const me = el, d = doc, { found = {}, kind } = d.card, live = () => me.isConnected;
  if (d.revision) return;
  if (!found.program && !found.unknown && (kind !== 'large' || d.binary || d.card.picture)) {
    ctx.host.thumbnail(d.path, 320).then((b) => {
      if (!b || !live()) return;
      const img = new Image();
      const url = URL.createObjectURL(b);
      img.onload = () => { if (live()) { const p = me.querySelector('.card-pic'); p.replaceChildren(img); p.classList.add('real'); } URL.revokeObjectURL(url); };
      img.onerror = () => URL.revokeObjectURL(url);
      img.alt = ''; img.src = url;
    }).catch(() => {});
  }
  if (found.program || ctx.unsafe(d.path)) return; // could run something: never offered
  ctx.host.fileApps(d.path).catch(() => []).then((apps) => {
    if (!live()) return;
    const slot = me.querySelector('.card-app'), first = apps[0];
    // for a large text file, reading its beginning here comes first
    if (first || !ctx.IS_MAC) slot.innerHTML = btn('app', first ? `Open in ${first.name}` : 'Open in the default app', !d.card.start && !d.card.whole);
    if (d.card.start || d.card.whole) me.querySelector('.card-acts').append(slot);
    else if (!first && found.apps) me.querySelector('.card-say').textContent += `${ctx.IS_MAC ? ' You have no program for it.' : ''} It opens in ${found.apps}.`; // only macOS names every program
    if (first) slot.firstChild.dataset.app = first.path;
    const also = me.querySelector('.card-also');
    if (apps.length > 1) {
      also.innerHTML = `Or in ${apps.slice(1).map((x) => `<button type="button" data-card="app" data-app="${esc(x.path)}">${esc(x.name)}</button>`).join(', ')}`;
      also.hidden = false;
    }
  });
}

/** A click on one of the card's buttons. */
export async function click(b) {
  const { card, app } = b.dataset, { host, toast } = ctx, d = doc;
  if (card === 'whole') return ctx.reopen({ load: 'whole' });
  if (card === 'start') return ctx.reopen({ load: 'start' });
  if (card === 'end') return ctx.reopen({ load: 'end' });
  if (card === 'text') return ctx.reopen({ force: true, load: 'start' });
  if (card === 'reveal') return host.showInFolder(d.path).catch(() => toast('Couldn’t show this file'));
  if (card === 'app') return (app ? host.openWith(d.path, app) : host.openPath(d.path)).catch(() => toast(`Couldn’t open ${d.name}`));
}
