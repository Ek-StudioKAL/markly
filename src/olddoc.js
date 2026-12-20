// .doc files. Many are really another format under the old name (Word saves RTF and web pages that
// way, and some programs rename .docx). A true Word 97–2003 file is converted by the system (macOS);
// elsewhere the reader is told what to do with it.
import { OfficeError } from './office.js';
import { isZip } from './zipguard.js';
import { decodeBytes } from './encoding.js';

export async function convert(bytes, { doc, host }) {
  if (isZip(bytes)) return (await import('./docx.js')).convert(bytes);
  const head = String.fromCharCode(...bytes.subarray(0, 512));
  if (head.startsWith('{\\rtf')) return (await import('./rtf.js')).convert(bytes);
  if (/^\s*(<\?xml|<!doctype html|<html)/i.test(head.replace(/^\xef\xbb\xbf/, ''))) return decodeBytes(bytes).content;
  const html = await host.oldWord(doc.path); // rejects for a damaged or protected file
  if (html == null) throw new OfficeError("Can't show this document", 'Markly can read Word 97–2003 files only on a Mac. Open it in Word or LibreOffice, and save it as .docx to read it here.');
  return html;
}
