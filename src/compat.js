// Built-ins that WebKit added after Safari 15.4 (the oldest the macOS app supports) and that libraries call
// without checking. The app runs in the WebKit of macOS itself, which a newer Safari doesn't bring along: on
// macOS 13 it stays at about Safari 16.6. In Mermaid, a diagram with a link calls URL.canParse (Safari 17), and use case
// diagrams call Object.groupBy (Safari 17.4) when their parser starts. Imported first by
// app.js, and by pdfworker.js: pdf.js carries core-js for most of what it needs, but not for the last five here.
// (esbuild lowers newer syntax for the build target, but doesn't add missing built-ins.)
if (!Object.groupBy) {
  Object.groupBy = (items, keyOf) => {
    const groups = Object.create(null);
    let i = 0;
    for (const item of items) (groups[keyOf(item, i++)] ||= []).push(item);
    return groups;
  };
}
if (!URL.canParse) {
  URL.canParse = (url, base) => {
    try { new URL(url, base); return true; } catch { return false; }
  };
}
if (!Promise.withResolvers) { // Safari 17.4
  Promise.withResolvers = function () {
    let resolve, reject;
    const promise = new this((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
  };
}
if (globalThis.AbortSignal && !AbortSignal.any) { // Safari 17.4
  AbortSignal.any = (signals) => {
    const all = [...signals], c = new AbortController(), done = all.find((s) => s.aborted);
    if (done) c.abort(done.reason);
    else for (const s of all) s.addEventListener('abort', () => c.abort(s.reason), { once: true, signal: c.signal });
    return c.signal;
  };
}
if (!ArrayBuffer.prototype.transferToFixedLength) { // Safari 17.4; a copy, which leaves the original as it was
  Object.defineProperty(ArrayBuffer.prototype, 'transferToFixedLength', { configurable: true, writable: true, value(length = this.byteLength) {
    const out = new Uint8Array(length);
    out.set(new Uint8Array(this, 0, Math.min(length, this.byteLength)));
    return out.buffer;
  } });
}
if (globalThis.Response && !Response.prototype.bytes) { // Safari 18
  Object.defineProperty(Response.prototype, 'bytes', { configurable: true, writable: true, async value() { return new Uint8Array(await this.arrayBuffer()); } });
}
if (globalThis.ReadableStream && !ReadableStream.prototype[Symbol.asyncIterator]) {
  Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, { configurable: true, writable: true, async *value() {
    const r = this.getReader();
    let ended = false;
    try {
      for (;;) {
        const { done, value } = await r.read();
        if (done) { ended = true; return; }
        yield value;
      }
    } finally { if (!ended) r.cancel().catch(() => {}); r.releaseLock(); }
  } });
}
