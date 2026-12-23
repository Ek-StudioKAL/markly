// Imitates the engine of an older macOS in a new browser: takes away the built-ins WebKit gained after macOS 13.7
// (about Safari 16.6), on the page and in pdf.js's worker. It can't imitate syntax, CSS, fonts or picture formats.
const strip = (keepHighlights) => {
  const g = globalThis, del = (o, ...keys) => { if (o) for (const k of keys) delete o[k]; };
  del(Promise, 'withResolvers', 'try'); del(Object, 'groupBy'); del(Map, 'groupBy');
  del(Map.prototype, 'getOrInsert', 'getOrInsertComputed'); del(WeakMap.prototype, 'getOrInsert', 'getOrInsertComputed');
  del(Math, 'sumPrecise', 'f16round'); del(g, 'Float16Array', 'ImageDecoder'); del(DataView.prototype, 'getFloat16', 'setFloat16');
  del(Uint8Array, 'fromBase64', 'fromHex'); del(Uint8Array.prototype, 'toBase64', 'toHex', 'setFromBase64', 'setFromHex');
  del(Set.prototype, 'union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom');
  del(ArrayBuffer.prototype, 'transfer', 'transferToFixedLength', 'detached');
  const iter = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
  del(g, 'Iterator'); del(iter, 'map', 'filter', 'take', 'drop', 'flatMap', 'reduce', 'toArray', 'forEach', 'some', 'every', 'find', 'constructor', Symbol.toStringTag);
  del(URL, 'canParse', 'parse'); del(g.AbortSignal, 'any'); del(RegExp, 'escape'); del(Error, 'isError'); del(JSON, 'rawJSON', 'isRawJSON');
  for (const c of ['Response', 'Request', 'Blob']) del(g[c]?.prototype, 'bytes');
  del(g.ReadableStream, 'from'); del(g.ReadableStream?.prototype, 'values', Symbol.asyncIterator);
  del(g.Element?.prototype, 'checkVisibility'); if (!keepHighlights) del(g.CSS, 'highlights');
};
/** Every page opened in `ctx` (a Playwright context) from now on runs on the older engine. `highlights`: keep the
 *  CSS highlights, without which Markly offers no Highlight. */
export async function oldWebkit(ctx, { highlights = false } = {}) {
  await ctx.addInitScript(strip, highlights);
  await ctx.route('**/pdf.worker.min.js', async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, body: `(${strip})();\n${await res.text()}` });
  });
}
