import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import mammoth from 'mammoth';
import { env } from '../config/env.js';

export function chunkText(text, options = {}) {
  const { chunkSize = 900, overlap = 150, pageNumber = null, sectionTitle = '' } = options;
  const cleaned = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  const chunks = [];
  let start = 0;
  let index = 0;

  while (start < cleaned.length) {
    let end = Math.min(start + chunkSize, cleaned.length);
    if (end < cleaned.length) {
      const lastPeriod = cleaned.lastIndexOf('.', end);
      const lastNewline = cleaned.lastIndexOf('\n', end);
      const boundary = Math.max(lastPeriod, lastNewline);
      if (boundary > start + Math.floor(chunkSize * 0.5)) {
        end = boundary + 1;
      }
    }
    const slice = cleaned.slice(start, end).trim();
    if (slice) {
      chunks.push({
        chunkIndex: index++,
        pageNumber,
        sectionTitle,
        content: slice,
      });
    }
    if (end >= cleaned.length) break;
    start = Math.max(0, end - overlap);
  }
  return chunks;
}

export async function extractDocumentText({ buffer, mimeType, fileName = '' }) {
  const lower = (mimeType || '').toLowerCase();
  const ext = fileName.toLowerCase().split('.').pop();

  if (lower === 'text/plain' || lower === 'text/markdown' || ext === 'txt' || ext === 'md') {
    const text = buffer.toString('utf8');
    return { extracted: true, text, pages: [{ pageNumber: 1, text }], ocrPerformed: false };
  }

  if (lower === 'application/pdf' || ext === 'pdf') {
    try {
      const parsed = await pdfParse(buffer);
      const text = (parsed.text || '').trim();
      return {
        extracted: text.length > 0,
        text,
        pageCount: parsed.numpages || 1,
        pages: [{ pageNumber: 1, text }],
        ocrPerformed: false,
      };
    } catch (err) {
      return {
        extracted: false,
        text: '',
        error: `PDF text extraction failed: ${err.message}`,
        ocrPerformed: false,
      };
    }
  }

  if (
    lower === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    try {
      const result = await mammoth.extractRawText({ buffer });
      const text = (result.value || '').trim();
      return {
        extracted: text.length > 0,
        text,
        pages: [{ pageNumber: 1, text }],
        ocrPerformed: false,
      };
    } catch (err) {
      return {
        extracted: false,
        text: '',
        error: `DOCX text extraction failed: ${err.message}`,
        ocrPerformed: false,
      };
    }
  }

  if (lower.startsWith('image/')) {
    if (!env.ai.ocrEnabled) {
      return {
        extracted: false,
        text: '',
        ocrPerformed: false,
        reason: 'OCR is not configured for handwritten image text extraction on this server.',
      };
    }
    return {
      extracted: false,
      text: '',
      ocrPerformed: false,
      reason: 'OCR extraction did not produce readable text.',
    };
  }

  return {
    extracted: false,
    text: '',
    ocrPerformed: false,
    reason: 'Unsupported document format for text extraction.',
  };
}
