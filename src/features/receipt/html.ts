import { PAPER, type PaperWidth, type ReceiptRow } from './model';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Receipt-only print document: a thermal slip sized to the roll (58 or 80 mm), black on white,
 * monospace details. Printing this never prints the app screen around it.
 */
export function receiptHtml(rows: ReceiptRow[], width: PaperWidth, title: string): string {
  const mm = PAPER[width].mm;
  const fontPt = width === 58 ? 8.5 : 10;
  const body = rows
    .map((r) => {
      switch (r.kind) {
        case 'banner':
          return `<div class="c b banner">${esc(r.text)}</div>`;
        case 'title':
          return `<div class="c b title">${esc(r.text)}</div>`;
        case 'center':
          return `<div class="c${r.bold ? ' b' : ''}">${esc(r.text)}</div>`;
        case 'heading':
          return `<div class="c b">${esc(r.text)}</div>`;
        case 'pair':
          return `<div class="p"><span>${esc(r.label)}</span><span class="v">${esc(r.value)}</span></div>`;
        case 'total':
          return `<div class="p b total"><span>${esc(r.label)}</span><span class="v">${esc(r.value)}</span></div>`;
        case 'divider':
          return '<hr/>';
        case 'space':
          return '<div class="sp"></div>';
      }
    })
    .join('\n');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
@page { size: ${mm}mm auto; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #000; }
body { font-family: "Courier New", Courier, ui-monospace, monospace; font-size: ${fontPt}pt; line-height: 1.35;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.slip { width: ${mm}mm; padding: 4mm ${width === 58 ? 2.5 : 4}mm 6mm; margin: 0 auto; }
.c { text-align: center; overflow-wrap: anywhere; }
.b { font-weight: 700; }
.title { font-size: 1.25em; letter-spacing: 0.02em; }
.banner { letter-spacing: 0.06em; }
.p { display: flex; justify-content: space-between; gap: 2mm; }
.p .v { text-align: right; overflow-wrap: anywhere; }
.total { font-size: 1.2em; margin: 1mm 0; }
hr { border: 0; border-top: 1px dashed #333; margin: 1.6mm 0; }
.sp { height: 2mm; }
@media screen { body { background: #eee; } .slip { background: #fff; margin: 16px auto; } }
</style></head><body><div class="slip">
${body}
</div></body></html>`;
}
