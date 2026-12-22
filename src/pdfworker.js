// pdf.js's worker, with the built-ins older WebKit lacks filled in first. A bundle of its own (build.mjs).
import './compat.js';
export * from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
