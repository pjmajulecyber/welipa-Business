import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

import { downloadWeb, printHtml } from '@/lib/documents';
import { buildTextPdf, pdfBase64, pdfBytes, type PdfLine } from '@/lib/pdf';

import { receiptHtml } from './html';
import { PAPER, receiptText, type PaperWidth, type ReceiptRow } from './model';

const MM_TO_PT = 72 / 25.4;

/** Lines for the PDF: the same text a thermal printer would print, bold where the slip is. */
export function receiptPdfLines(rows: ReceiptRow[], width: PaperWidth): PdfLine[] {
  const cols = PAPER[width].cols;
  const lines: PdfLine[] = [];
  for (const row of rows) {
    const bold = row.kind === 'title' || row.kind === 'heading' || row.kind === 'total' || row.kind === 'banner' || (row.kind === 'center' && !!row.bold);
    for (const text of receiptText([row], cols)) lines.push({ text, bold });
  }
  return lines;
}

export function receiptPdf(rows: ReceiptRow[], width: PaperWidth, title: string): string {
  const { mm, cols } = PAPER[width];
  const margin = width === 58 ? 2.5 : 4;
  // Courier is 0.6 em wide: pick the size that fits `cols` characters between the margins.
  const fontSize = Math.floor((((mm - margin * 2) * MM_TO_PT) / (cols * 0.6)) * 10) / 10;
  return buildTextPdf(receiptPdfLines(rows, width), { widthMm: mm, marginMm: margin, fontSize, title });
}

export function receiptFileName(reference: string): string {
  return `receipt-${reference.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
}

/** Prints the receipt slip only (never the app screen). */
export async function printReceipt(rows: ReceiptRow[], width: PaperWidth, title: string): Promise<void> {
  await printHtml(receiptHtml(rows, width, title), { widthPt: Math.round(PAPER[width].mm * MM_TO_PT) });
}

async function writePdfFile(rows: ReceiptRow[], width: PaperWidth, title: string, reference: string): Promise<string> {
  const uri = `${FileSystem.cacheDirectory ?? ''}${receiptFileName(reference)}`;
  await FileSystem.writeAsStringAsync(uri, pdfBase64(receiptPdf(rows, width, title)), { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}

/** Saves a PDF of the slip (web: browser download; phone: share sheet with the file). */
export async function downloadReceiptPdf(rows: ReceiptRow[], width: PaperWidth, title: string, reference: string): Promise<void> {
  if (Platform.OS === 'web') {
    downloadWeb(pdfBytes(receiptPdf(rows, width, title)), receiptFileName(reference), 'application/pdf');
    return;
  }
  const uri = await writePdfFile(rows, width, title, reference);
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: title, UTI: 'com.adobe.pdf' });
}

/**
 * Shares the receipt. Phones share the PDF; browsers use the Web Share API when available,
 * otherwise copy the receipt text to the clipboard.
 */
export async function shareReceipt(rows: ReceiptRow[], width: PaperWidth, title: string, reference: string): Promise<'shared' | 'copied'> {
  const text = receiptText(rows, PAPER[width].cols).join('\n');
  if (Platform.OS !== 'web') {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(await writePdfFile(rows, width, title, reference), { mimeType: 'application/pdf', dialogTitle: title, UTI: 'com.adobe.pdf' });
    } else await Share.share({ title, message: text });
    return 'shared';
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav?.share) {
    try {
      const file = new File([pdfBytes(receiptPdf(rows, width, title))], receiptFileName(reference), { type: 'application/pdf' });
      if (nav.canShare?.({ files: [file] })) await nav.share({ title, files: [file] });
      else await nav.share({ title, text });
      return 'shared';
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'shared';
    }
  }
  await Clipboard.setStringAsync(text);
  return 'copied';
}
