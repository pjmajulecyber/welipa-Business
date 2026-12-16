/**
 * A tiny PDF writer for monospace text documents (receipts). One page sized to the content,
 * built-in Courier fonts, no dependencies. Text is limited to Latin-1 (WinAnsi); anything else
 * becomes "?" so the file stays valid.
 */
export type PdfLine = { text: string; bold?: boolean; size?: number };

const MM = 72 / 25.4;

function pdfString(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 63;
    const code = ch === '\u2019' ? 39 : ch === '\u2014' || ch === '\u2013' ? 45 : ch === '\u2022' ? 42 : c;
    if (code === 40 || code === 41 || code === 92) out += `\\${String.fromCharCode(code)}`;
    else if (code >= 32 && code <= 126) out += String.fromCharCode(code);
    else if (code >= 160 && code <= 255) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += '?';
  }
  return `(${out})`;
}

/** Builds the PDF as a binary string (one byte per char). */
export function buildTextPdf(lines: PdfLine[], opts: { widthMm: number; marginMm?: number; fontSize: number; title?: string }): string {
  const margin = (opts.marginMm ?? 3) * MM;
  const width = opts.widthMm * MM;
  const leading = (size: number) => size * 1.3;
  const contentHeight = lines.reduce((h, l) => h + leading(l.size ?? opts.fontSize), 0);
  const height = Math.ceil(contentHeight + margin * 2);
  let y = height - margin;
  const ops: string[] = ['BT'];
  for (const l of lines) {
    const size = l.size ?? opts.fontSize;
    y -= leading(size);
    ops.push(`/${l.bold ? 'F2' : 'F1'} ${size} Tf`, `1 0 0 1 ${margin.toFixed(2)} ${(y + size * 0.25).toFixed(2)} Tm`, `${pdfString(l.text)} Tj`);
  }
  ops.push('ET');
  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width.toFixed(2)} ${height}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    `<< /Title ${pdfString(opts.title ?? 'Receipt')} /Producer (Welipa Business) >>`,
  ];
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

export function pdfBytes(binary: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
  return out;
}

export function pdfBase64(binary: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < binary.length; i += 3) {
    const a = binary.charCodeAt(i) & 0xff;
    const b = i + 1 < binary.length ? binary.charCodeAt(i + 1) & 0xff : 0;
    const c = i + 2 < binary.length ? binary.charCodeAt(i + 2) & 0xff : 0;
    const n = (a << 16) | (b << 8) | c;
    out += chars.charAt((n >> 18) & 63) + chars.charAt((n >> 12) & 63);
    out += i + 1 < binary.length ? chars.charAt((n >> 6) & 63) : '=';
    out += i + 2 < binary.length ? chars.charAt(n & 63) : '=';
  }
  return out;
}
