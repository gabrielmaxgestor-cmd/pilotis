import { createPdfDocument, pdfText } from './pdfDocument.ts';
import { pdfLogoObject } from './pilotisPdfLogo.ts';

export const pdfGreen = '0 0.1765 0.0941';
export const placePdfLogo = (x: number, y: number) => 'q 56 0 0 54.94 ' + x + ' ' + y + ' cm /Logo Do Q';

export function createBrandedTextPdf(title: string, detail: string, lines: string[], strictText = false) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (pt-BR) >>', '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    pdfLogoObject,
  ];
  const pages: string[] = [];
  const perPage = 46;
  const count = Math.max(1, Math.ceil(lines.length / perPage));
  const text = (value: string, x: number, y: number, size: number, bold = false) =>
    'BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x + ' ' + y + ' Td <' + pdfText(value, !strictText) + '> Tj ET';
  for (let index = 0; index < count; index++) {
    const content = [
      placePdfLogo(42, 756), pdfGreen + ' rg', text(title, 114, 790, 14, true),
      text(detail, 114, 769, 9), pdfGreen + ' RG 1.25 w 42 742 m 553 742 l S',
      '0.031 0.031 0.031 rg',
      ...lines.slice(index * perPage, (index + 1) * perPage).map((line, i) =>
        text(line, 42, 720 - i * 14, 10, /^\d+\. /.test(line))),
      '0.608 0.788 0.667 RG 0.75 w 42 57 m 553 57 l S',
      text('Pilotis Soluções Construtivas', 42, 39, 9), text((index + 1) + '/' + count, 508, 39, 9),
    ].join('\n') + '\n';
    const page = objects.length + 1;
    pages.push(page + ' 0 R');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R >> >> /Contents ' + (page + 1) + ' 0 R >>',
      '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
  }
  objects[1] = '<< /Type /Pages /Kids [' + pages.join(' ') + '] /Count ' + count + ' >>';
  return createPdfDocument(objects);
}
