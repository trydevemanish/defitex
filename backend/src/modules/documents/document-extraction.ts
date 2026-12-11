import mammoth from "mammoth";
import { createRequire } from "node:module";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { HttpError } from "../../common/http-error.js";

const require = createRequire(import.meta.url);
const pdfjsBuildDirectory = path.dirname(require.resolve("pdfjs-dist/legacy/build/pdf.mjs"));
const standardFontDataUrl =
  `${path.resolve(pdfjsBuildDirectory, "../../standard_fonts").replaceAll(path.sep, "/")}/`;

export type ExtractedPage = {
  text: string;
  pageNumber: number | null;
};

function assertFileSignature(buffer: Buffer, extension: string): void {
  if (extension === ".pdf") {
    const header = buffer.subarray(0, 1024).toString("latin1");
    if (!header.includes("%PDF-")) {
      throw new HttpError(400, "INVALID_FILE_CONTENT", "The uploaded file is not a valid PDF");
    }
    return;
  }

  if (extension === ".docx") {
    if (buffer.length < 4 || buffer.subarray(0, 2).toString("hex") !== "504b") {
      throw new HttpError(400, "INVALID_FILE_CONTENT", "The uploaded file is not a valid DOCX");
    }
  }
}

async function extractPdf(buffer: Buffer): Promise<ExtractedPage[]> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl,
    useSystemFonts: true,
  });

  try {
    const document = await loadingTask.promise;
    const pages: ExtractedPage[] = [];

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .flatMap((item) => ("str" in item ? [item.str] : []))
        .join(" ")
        .trim();

      pages.push({ text, pageNumber });
      page.cleanup();
    }

    return pages;
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractDocumentText(
  buffer: Buffer,
  extension: string,
): Promise<ExtractedPage[]> {
  assertFileSignature(buffer, extension);

  try {
    if (extension === ".pdf") {
      return await extractPdf(buffer);
    }

    if (extension === ".docx") {
      const result = await mammoth.extractRawText({ buffer });
      return [{ text: result.value.trim(), pageNumber: null }];
    }

    if (extension === ".txt") {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer).trim();
      return [{ text, pageNumber: null }];
    }

    throw new HttpError(400, "INVALID_FILE_TYPE", "Unsupported document type");
  } catch (error) {
    if (error instanceof HttpError) throw error;

    console.error("Document text extraction failed", {
      extension,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    throw new HttpError(
      422,
      "TEXT_EXTRACTION_FAILED",
      "Text could not be extracted from the uploaded document",
    );
  }
}
