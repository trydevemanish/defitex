import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { DocumentStatus } from "@prisma/client";
import { HttpError } from "../../common/http-error.js";
import { prisma } from "../../db/prisma.js";
import { assertPolicyRagEnabled } from "../knowledge/policy-rag.config.js";
import type { DocumentTextChunk } from "./document-chunking.js";
import { chunkDocumentPages } from "./document-chunking.js";
import { extractDocumentText } from "./document-extraction.js";
import {
  generateEmbeddings,
  getEmbeddingModel,
} from "./document-embedding.service.js";

const fileTypes = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".txt": "text/plain",
} as const;
const maximumFilenameLength = 255;
const maximumChunks = 2000;
const storedFilenamePattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|docx|txt)$/;
const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

type UploadedDocument = {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
};

function getStorageDirectory(): string {
  return path.resolve(backendDirectory, process.env.DOCUMENT_UPLOAD_DIR || "uploads");
}

function cleanOriginalName(value: string): string {
  const basename = value.replaceAll("\\", "/").split("/").at(-1)?.trim() ?? "";
  if (
    basename.length === 0 ||
    basename.length > maximumFilenameLength ||
    /[\u0000-\u001f\u007f]/.test(basename)
  ) {
    throw new HttpError(400, "INVALID_FILENAME", "The uploaded filename is invalid");
  }
  return basename;
}

function getFileExtension(file: UploadedDocument): keyof typeof fileTypes {
  const originalName = cleanOriginalName(file.originalname);
  const extension = path.extname(originalName).toLowerCase();
  const expectedMimeType = fileTypes[extension as keyof typeof fileTypes];

  if (
    !expectedMimeType ||
    expectedMimeType !== file.mimetype.split(";")[0].trim().toLowerCase()
  ) {
    throw new HttpError(400, "INVALID_FILE_TYPE", "Upload a PDF, DOCX, or TXT file");
  }

  return extension as keyof typeof fileTypes;
}

async function getDocumentOrThrow(id: string) {
  const document = await prisma.document.findUnique({
    where: { id },
    include: {
      uploadedBy: { select: { id: true, name: true } },
      chunks: {
        orderBy: { chunkIndex: "asc" },
        select: {
          id: true,
          content: true,
          chunkIndex: true,
          pageNumber: true,
          createdAt: true,
        },
      },
    },
  });
  if (!document) throw new HttpError(404, "NOT_FOUND", "Document not found");
  return document;
}

function assertChunkCount(chunks: DocumentTextChunk[]): void {
  if (chunks.length > maximumChunks) {
    throw new HttpError(
      413,
      "DOCUMENT_TOO_LARGE",
      "The extracted document has too much text to process",
    );
  }
}

export async function uploadDocument(file: UploadedDocument, uploadedById: string) {
  assertPolicyRagEnabled();
  const originalName = cleanOriginalName(file.originalname);
  const extension = getFileExtension(file);
  const filename = `${randomUUID()}${extension}`;
  const embeddingModel = getEmbeddingModel();
  const storageDirectory = getStorageDirectory();
  const filePath = path.join(storageDirectory, filename);
  const document = await prisma.document.create({
    data: {
      filename,
      originalName,
      mimeType: fileTypes[extension],
      status: DocumentStatus.UPLOADING,
      uploadedById,
      embeddingModel,
    },
  });
  let fileStored = false;

  try {
    await mkdir(storageDirectory, { recursive: true, mode: 0o700 });
    await writeFile(filePath, file.buffer, { flag: "wx", mode: 0o600 });
    fileStored = true;
    await prisma.document.update({
      where: { id: document.id },
      data: { status: DocumentStatus.PROCESSING },
    });

    const pages = await extractDocumentText(file.buffer, extension);
    const chunks = chunkDocumentPages(pages);
    if (chunks.length === 0) {
      throw new HttpError(422, "EMPTY_DOCUMENT", "The document contains no readable text");
    }
    assertChunkCount(chunks);

    const embeddings = await generateEmbeddings(
      chunks.map(({ content }) => content),
      embeddingModel,
    );
    if (embeddings.length !== chunks.length) {
      throw new HttpError(502, "EMBEDDING_FAILED", "The embedding response was incomplete");
    }
    const chunkData = chunks.map((chunk, index) => {
      const embedding = embeddings[index];
      if (!embedding) {
        throw new HttpError(502, "EMBEDDING_FAILED", "The embedding response was incomplete");
      }
      return { ...chunk, documentId: document.id, embedding };
    });

    await prisma.$transaction(async (transaction) => {
      await transaction.documentChunk.createMany({
        data: chunkData,
      });
      await transaction.document.update({
        where: { id: document.id },
        data: { status: DocumentStatus.READY },
      });
    });
  } catch (error) {
    try {
      await prisma.document.update({
        where: { id: document.id },
        data: { status: DocumentStatus.FAILED },
      });
    } catch (statusError) {
      console.error("Failed to mark document processing as failed", {
        documentId: document.id,
        errorName: statusError instanceof Error ? statusError.name : "UnknownError",
      });
    }

    if (fileStored) {
      try {
        await unlink(filePath);
      } catch (cleanupError) {
        console.error("Failed to remove a failed document upload", {
          documentId: document.id,
          errorName: cleanupError instanceof Error ? cleanupError.name : "UnknownError",
        });
      }
    }
    throw error;
  }

  return getDocumentOrThrow(document.id);
}

export async function listDocuments() {
  return prisma.document.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      uploadedBy: { select: { id: true, name: true } },
      _count: { select: { chunks: true } },
    },
  });
}

export async function getDocument(id: string) {
  return getDocumentOrThrow(id);
}

export async function deleteDocument(id: string) {
  const document = await prisma.document.findUnique({ where: { id } });
  if (!document) throw new HttpError(404, "NOT_FOUND", "Document not found");

  if (!storedFilenamePattern.test(document.filename)) {
    throw new HttpError(500, "INVALID_STORED_FILENAME", "The stored document filename is invalid");
  }

  const directory = getStorageDirectory();
  const filePath = path.join(directory, document.filename);
  const stagedPath = path.join(directory, `.deleting-${randomUUID()}`);
  let staged = false;

  try {
    await rename(filePath, stagedPath);
    staged = true;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
      throw new HttpError(500, "DOCUMENT_FILE_DELETE_FAILED", "The document file could not be staged for deletion");
    }
  }

  try {
    await prisma.document.delete({ where: { id } });
  } catch (error) {
    if (staged) {
      try {
        await rename(stagedPath, filePath);
      } catch (restoreError) {
        console.error("Failed to restore document file after database deletion failure", {
          documentId: id,
          errorName: restoreError instanceof Error ? restoreError.name : "UnknownError",
        });
      }
    }
    throw error;
  }

  if (staged) {
    try {
      await rm(stagedPath);
    } catch (error) {
      console.error("Document was deleted but its staged file could not be removed", {
        documentId: id,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      return {
        id,
        warning: "Document metadata was deleted, but its stored file needs cleanup.",
      };
    }
  }

  return { id };
}
