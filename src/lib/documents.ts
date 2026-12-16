import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { IS_MOCK } from '@/api/config';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/**
 * Printable document (receipt, statement, report): black on white, tabular numbers, with a
 * DEMO DATA stamp whenever the app runs on the mock backend.
 */
export function documentHtml(opts: { title: string; subtitle?: string; sections: { heading?: string; rows: [string, string][] }[]; footer: string; demoLabel: string }): string {
  const sections = opts.sections
    .map((s) => `${s.heading ? `<h2>${esc(s.heading)}</h2>` : ''}<table>${s.rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="v">${esc(v)}</td></tr>`).join('')}</table>`)
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(opts.title)}</title>
<style>
body{font-family:Figtree,Helvetica,Arial,sans-serif;color:#17131C;margin:32px;font-size:13px}
h1{font-size:20px;margin:0} h2{font-size:14px;margin:20px 0 0;color:#4A1B4F}
.sub{color:#5C5664;margin:4px 0 0}
.mark{display:inline-block;width:28px;height:28px;border-radius:7px;background:#4A1B4F;color:#fff;font-weight:700;text-align:center;line-height:28px;margin-right:8px;vertical-align:middle}
table{width:100%;border-collapse:collapse;margin-top:8px} td{padding:7px 0;border-bottom:1px solid #DDDAE1;vertical-align:top} td.v{text-align:right;font-weight:600;font-variant-numeric:tabular-nums}
.demo{border:2px dashed #855400;color:#855400;padding:8px;font-weight:700;text-align:center;margin-bottom:16px}
p.f{color:#5C5664;margin-top:24px;font-size:11px}
</style></head><body>
${IS_MOCK ? `<div class="demo">${esc(opts.demoLabel)}</div>` : ''}
<h1><span class="mark">W</span>${esc(opts.title)}</h1>${opts.subtitle ? `<p class="sub">${esc(opts.subtitle)}</p>` : ''}
${sections}
<p class="f">${esc(opts.footer)}</p>
</body></html>`;
}

/**
 * Prints exactly this HTML document, never the app screen around it. On the web it is loaded
 * into a hidden frame and that frame is printed; natively it goes to the system print dialog.
 */
export async function printHtml(html: string, opts: { widthPt?: number } = {}): Promise<void> {
  if (Platform.OS !== 'web') {
    await Print.printAsync({ html, width: opts.widthPt });
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('data-print-frame', '');
    Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
    const cleanup = () => setTimeout(() => frame.remove(), 1000);
    frame.onload = () => {
      try {
        const win = frame.contentWindow;
        if (!win) throw new Error('Print frame unavailable');
        win.focus();
        win.print();
        resolve();
      } catch (e) {
        reject(e);
      } finally {
        cleanup();
      }
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

/** Saves a file in the browser (web preview only). */
export function downloadWeb(data: BlobPart, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Creates a PDF and opens the share sheet. On the web preview, prints just this document. */
export async function sharePdf(html: string, title: string): Promise<void> {
  if (Platform.OS === 'web') {
    // WEB PREVIEW ONLY: browsers can't share files from here; "Save as PDF" in the print dialog.
    await printHtml(html);
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: title, UTI: 'com.adobe.pdf' });
}

/** RFC 4180 CSV. Amounts stay as exact decimal strings. */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Guard against spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

export async function shareCsv(csv: string, fileName: string): Promise<void> {
  if (Platform.OS === 'web') {
    // WEB PREVIEW ONLY: download through the browser.
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const uri = `${FileSystem.cacheDirectory ?? ''}${fileName}`;
  await FileSystem.writeAsStringAsync(uri, csv);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'text/csv', dialogTitle: fileName, UTI: 'public.comma-separated-values-text' });
}
