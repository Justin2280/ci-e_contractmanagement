/**
 * Bepaalt het type van een bijlage op de inhoud (magic bytes), nooit op wat de afzender opgeeft.
 * Het MIME-type van een mailbijlage kiest de afzender zelf; een `.pdf` met `text/html` mag dus
 * nooit als HTML (of als contract-PDF) worden behandeld.
 */

export const PDF_MIME = "application/pdf";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const DOC_MIME = "application/msword";
export const ONBEKEND_MIME = "application/octet-stream";

export function isPdf(buf: Uint8Array): boolean {
  return buf.length >= 5 && Buffer.from(buf.subarray(0, 5)).toString("latin1") === "%PDF-";
}

function begintMet(buf: Uint8Array, bytes: number[]): boolean {
  return buf.length >= bytes.length && bytes.every((b, i) => buf[i] === b);
}

/** MIME-type volgens de inhoud: PDF, Word (alleen met passende extensie) of `application/octet-stream`. */
export function mimeUitInhoud(buf: Uint8Array, naam: string): string {
  if (isPdf(buf)) return PDF_MIME;
  if (/\.docx$/i.test(naam) && begintMet(buf, [0x50, 0x4b, 0x03, 0x04])) return DOCX_MIME;
  if (/\.doc$/i.test(naam) && begintMet(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return DOC_MIME;
  return ONBEKEND_MIME;
}

/**
 * `Content-Disposition` met een ASCII-terugvalnaam en de echte naam als RFC 5987 `filename*`.
 * Aanhalingstekens, backslashes en regeleinden kunnen er niet in terechtkomen.
 */
export function contentDisposition(soort: "inline" | "attachment", naam: string): string {
  const schoon = naam.replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ").trim() || "bijlage";
  const ascii = schoon.normalize("NFKD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "_").trim() || "bijlage";
  const utf8 = encodeURIComponent(schoon).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${soort}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
