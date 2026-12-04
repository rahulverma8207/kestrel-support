import { parse as parseCsv } from 'csv-parse/sync';
import mammoth from 'mammoth';
import path from 'path';
import { PDFParse } from 'pdf-parse';
import { cleanExtractedText } from './chunker.ts';

export async function extractTextFromFile(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<string> {
  const ext = path.extname(originalName).toLowerCase();

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const textResult = await parser.getText();
      return cleanExtractedText(textResult.text || '');
    } finally {
      await parser.destroy();
    }
  }

  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return cleanExtractedText(result.value || '');
  }

  if (ext === '.csv' || mimeType === 'text/csv' || mimeType === 'application/csv') {
    const rows = parseCsv(buffer.toString('utf8'), {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as Record<string, string>[];

    if (rows.length === 0) {
      return cleanExtractedText(buffer.toString('utf8'));
    }

    const formatted = rows.map((row, idx) => {
      const pairs = Object.entries(row)
        .filter(([, v]) => v !== undefined && String(v).trim() !== '')
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ');
      return `Row ${idx + 1}: ${pairs}`;
    });
    return cleanExtractedText(formatted.join('\n'));
  }

  // .txt, .md, and plain text fallback
  return cleanExtractedText(buffer.toString('utf8'));
}
