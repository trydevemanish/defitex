import type { ExtractedPage } from "./document-extraction.js";

export type DocumentTextChunk = {
  content: string;
  chunkIndex: number;
  pageNumber: number | null;
};

const chunkSize = 1000;
const overlapSize = 150;

function splitPage(page: ExtractedPage): string[] {
  const text = page.text.trim();
  const chunks: string[] = [];
  let start = 0;

  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length) {
      const preferredEnd = text.lastIndexOf(" ", end);
      if (preferredEnd > start + chunkSize / 2) end = preferredEnd;
    }

    const content = text.slice(start, end).trim();
    if (content.length > 0) chunks.push(content);
    if (end >= text.length) break;

    start = Math.max(start + 1, end - overlapSize);
  }

  return chunks;
}

export function chunkDocumentPages(pages: ExtractedPage[]): DocumentTextChunk[] {
  const chunks: DocumentTextChunk[] = [];
  for (const page of pages) {
    for (const content of splitPage(page)) {
      chunks.push({ content, chunkIndex: chunks.length, pageNumber: page.pageNumber });
    }
  }
  return chunks;
}
