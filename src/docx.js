// Word documents: .docx (and .docm, which holds macros that are never run) turned into HTML by
// mammoth. Loaded lazily by office.js, only when such a file is opened. Mammoth reads the zip with
// its own library, so office.js has already run the zip guard on the bytes.
//
// What mammoth gives us is simple HTML (headings, paragraphs, lists, tables, images as data: URLs,
// links, footnotes). It does not sanitize (it passes `javascript:` links through), and it drops the
// right-to-left direction of paragraphs: office.js deals with both, for every Office format.
import mammoth from 'mammoth';

/** Mammoth's options: underline is dropped by default, and the Quote style is not known to it. */
export const OPTIONS = { styleMap: ['u => u', "p[style-name='Quote'] => blockquote:fresh"] };

/** The document as unsanitized HTML. Rejects when mammoth can't read the file. */
export async function convert(bytes) {
  const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
  // Mammoth reads files linked from the document only when asked to (externalFileAccess), and never
  // fetches anything over the network: linked images and templates are ignored.
  const r = await mammoth.convertToHtml({ arrayBuffer: buffer }, OPTIONS);
  return r.value;
}
