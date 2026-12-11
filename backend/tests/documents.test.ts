import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { tmpdir } from "node:os";
import { UserRole, DocumentStatus } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import request from "supertest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { chunkDocumentPages } from "../src/modules/documents/document-chunking.js";

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("openai", () => ({
  default: class MockOpenAI {
    embeddings = { create: mocks.create };
  },
}));

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const require = createRequire(import.meta.url);
const docxFixturePath = path.resolve(
  path.dirname(require.resolve("mammoth")),
  "..",
  "test",
  "test-data",
  "simple-list.docx",
);
let recruiterId: string;
let viewerId: string;
let recruiterToken: string;
let viewerToken: string;
let uploadDirectory: string;
let previousApiKey: string | undefined;
let previousUploadDirectory: string | undefined;
let previousPolicyDocumentsEnabled: string | undefined;

async function createToken(subject: string) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(subject)
    .setIssuer("recruitment-api")
    .setAudience("recruitment-app")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(secret);
}

function attachDocument(
  buffer: Buffer,
  filename: string,
  contentType: string,
  token = recruiterToken,
) {
  return request(app)
    .post("/api/documents/upload")
    .set({ Authorization: `Bearer ${token}` })
    .attach("file", buffer, { filename, contentType });
}

function createPdf(text: string): Buffer {
  const escapedText = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  const stream = `BT /F1 12 Tf 2 Tz 72 720 Td (${escapedText}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
}

beforeAll(async () => {
  previousApiKey = process.env.OPENAI_API_KEY;
  previousUploadDirectory = process.env.DOCUMENT_UPLOAD_DIR;
  previousPolicyDocumentsEnabled = process.env.POLICY_DOCUMENTS_ENABLED;
  process.env.OPENAI_API_KEY = "test-only-key";
  process.env.POLICY_DOCUMENTS_ENABLED = "true";
  uploadDirectory = await mkdtemp(path.join(tmpdir(), "recruitment-documents-"));
  process.env.DOCUMENT_UPLOAD_DIR = uploadDirectory;

  const recruiter = await prisma.user.create({
    data: {
      name: "Document Recruiter",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.RECRUITER,
    },
  });
  const viewer = await prisma.user.create({
    data: {
      name: "Document Viewer",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.VIEWER,
    },
  });
  recruiterId = recruiter.id;
  viewerId = viewer.id;
  recruiterToken = await createToken(recruiter.id);
  viewerToken = await createToken(viewer.id);
});

beforeEach(() => {
  mocks.create.mockReset();
  mocks.create.mockImplementation(async ({ input }: { input: string[] }) => ({
    data: input.map((_text, index) => ({ index, embedding: [0.1, 0.2, 0.3] })),
  }));
});

afterAll(async () => {
  await prisma.document.deleteMany({ where: { uploadedById: recruiterId } });
  await prisma.user.deleteMany({
    where: { id: { in: [recruiterId, viewerId] } },
  });
  await rm(uploadDirectory, { recursive: true, force: true });
  if (previousApiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousApiKey;
  if (previousUploadDirectory === undefined) delete process.env.DOCUMENT_UPLOAD_DIR;
  else process.env.DOCUMENT_UPLOAD_DIR = previousUploadDirectory;
  if (previousPolicyDocumentsEnabled === undefined) delete process.env.POLICY_DOCUMENTS_ENABLED;
  else process.env.POLICY_DOCUMENTS_ENABLED = previousPolicyDocumentsEnabled;
  await prisma.$disconnect();
});

describe("document upload and management API", () => {
  it("rejects uploads when policy-document search is disabled", async () => {
    process.env.POLICY_DOCUMENTS_ENABLED = "false";
    try {
      const response = await attachDocument(Buffer.from("Policy content."), "policy.txt", "text/plain");
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe("POLICY_RAG_DISABLED");
      expect(mocks.create).not.toHaveBeenCalled();
      expect(await prisma.document.findFirst({
        where: { uploadedById: recruiterId, originalName: "policy.txt" },
      })).toBeNull();
    } finally {
      process.env.POLICY_DOCUMENTS_ENABLED = "true";
    }
  });

  it("extracts a PDF, stores ordered overlapping chunks and page numbers", async () => {
    const text = "Hiring policy and eligibility standards. ".repeat(80);
    const response = await attachDocument(createPdf(text), "policy.pdf", "application/pdf");

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      originalName: "policy.pdf",
      mimeType: "application/pdf",
      status: DocumentStatus.READY,
    });
    const document = await prisma.document.findUniqueOrThrow({
      where: { id: response.body.data.id },
      include: { chunks: { orderBy: { chunkIndex: "asc" } } },
    });
    expect(document.filename).toMatch(/^[0-9a-f-]+\.pdf$/);
    expect(document.chunks.length).toBeGreaterThan(1);
    expect(document.chunks.map(({ chunkIndex }) => chunkIndex)).toEqual(
      document.chunks.map((_chunk, index) => index),
    );
    expect(document.chunks.every(({ pageNumber }) => pageNumber === 1)).toBe(true);
    expect(document.chunks.every(({ embedding }) => Array.isArray(embedding))).toBe(true);
    expect(document.chunks[1].content).toContain(document.chunks[0].content.slice(-80));
  });

  it("extracts a DOCX and persists chunks without unsupported page numbers", async () => {
    const docx = await readFile(docxFixturePath);
    const response = await attachDocument(
      docx,
      "interview-guidelines.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );

    expect(response.status).toBe(201);
    expect(response.body.data.status).toBe(DocumentStatus.READY);
    expect(response.body.data.chunks.length).toBeGreaterThan(0);
    expect(response.body.data.chunks[0].content).toBeTruthy();
    expect(response.body.data.chunks[0].pageNumber).toBeNull();
  });

  it("extracts plain text uploads", async () => {
    const response = await attachDocument(
      Buffer.from("  Interviewers must use the approved scorecard.  "),
      "guidelines.txt",
      "text/plain",
    );

    expect(response.status).toBe(201);
    expect(response.body.data.chunks).toEqual([
      expect.objectContaining({
        content: "Interviewers must use the approved scorecard.",
        chunkIndex: 0,
        pageNumber: null,
      }),
    ]);
  });

  it("uses a generated storage filename and stores only the uploaded basename", async () => {
    const response = await attachDocument(
      Buffer.from("Hiring policy."),
      "../../outside-policy.txt",
      "text/plain",
    );

    expect(response.status).toBe(201);
    expect(response.body.data.originalName).toBe("outside-policy.txt");
    expect(response.body.data.filename).not.toContain("outside-policy");
    await expect(
      readFile(path.join(uploadDirectory, response.body.data.filename)),
    ).resolves.toEqual(Buffer.from("Hiring policy."));
  });

  it("rejects unsupported file types and users without document permissions", async () => {
    const invalidType = await attachDocument(Buffer.from("data"), "policy.csv", "text/csv");
    const forbidden = await attachDocument(
      Buffer.from("policy"),
      "policy.txt",
      "text/plain",
      viewerToken,
    );

    expect(invalidType.status).toBe(400);
    expect(invalidType.body.error.code).toBe("INVALID_FILE_TYPE");
    expect(forbidden.status).toBe(403);
    expect(await prisma.document.findFirst({
      where: { uploadedById: recruiterId, originalName: "policy.csv" },
    })).toBeNull();
  });

  it("rejects files larger than the upload limit", async () => {
    const response = await attachDocument(
      Buffer.alloc(10 * 1024 * 1024 + 1),
      "oversized.txt",
      "text/plain",
    );

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("FILE_TOO_LARGE");
  });

  it("marks empty documents as failed without storing chunks", async () => {
    const response = await attachDocument(Buffer.from(" \r\n\t "), "empty.txt", "text/plain");
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("EMPTY_DOCUMENT");
    const document = await prisma.document.findFirstOrThrow({
      where: { uploadedById: recruiterId, originalName: "empty.txt" },
      include: { chunks: true },
    });
    expect(document.status).toBe(DocumentStatus.FAILED);
    expect(document.chunks).toHaveLength(0);
  });

  it("reports PDF extraction errors instead of marking invalid input ready", async () => {
    const response = await attachDocument(
      Buffer.from("%PDF-1.4\nnot a valid PDF"),
      "broken.pdf",
      "application/pdf",
    );
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe("TEXT_EXTRACTION_FAILED");
    const document = await prisma.document.findFirstOrThrow({
      where: { uploadedById: recruiterId, originalName: "broken.pdf" },
    });
    expect(document.status).toBe(DocumentStatus.FAILED);
    expect(await prisma.documentChunk.count({ where: { documentId: document.id } })).toBe(0);
  });

  it("marks embedding failures as failed and does not persist partial chunks", async () => {
    mocks.create.mockRejectedValueOnce(new Error("provider unavailable"));
    const response = await attachDocument(
      Buffer.from("Policy content for embedding."),
      "embedding-failure.txt",
      "text/plain",
    );

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("EMBEDDING_FAILED");
    const document = await prisma.document.findFirstOrThrow({
      where: { uploadedById: recruiterId, originalName: "embedding-failure.txt" },
    });
    expect(document.status).toBe(DocumentStatus.FAILED);
    expect(await prisma.documentChunk.count({ where: { documentId: document.id } })).toBe(0);
    expect(await readdir(uploadDirectory)).not.toContain(document.filename);
  });

  it("explains rejected embedding credentials without exposing provider response details", async () => {
    mocks.create.mockRejectedValueOnce(
      Object.assign(new Error("Unauthorized"), { status: 401, code: "invalid_api_key" }),
    );
    const response = await attachDocument(
      Buffer.from("Policy content for embedding."),
      "invalid-embedding-key.txt",
      "text/plain",
    );

    expect(response.status).toBe(502);
    expect(response.body.error).toMatchObject({
      code: "EMBEDDING_FAILED",
      message: "The embedding provider rejected its credentials. Check OPENAI_API_KEY.",
    });
    expect(response.body.error.message).not.toContain("Unauthorized");
  });

  it("lists and retrieves documents, then deletes the document and its chunks", async () => {
    const upload = await attachDocument(
      Buffer.from("Policy content for deletion."),
      "delete-me.txt",
      "text/plain",
    );
    const id = upload.body.data.id as string;
    const detail = await request(app)
      .get(`/api/documents/${id}`)
      .set({ Authorization: `Bearer ${recruiterToken}` });
    const list = await request(app)
      .get("/api/documents")
      .set({ Authorization: `Bearer ${recruiterToken}` });
    const deletion = await request(app)
      .delete(`/api/documents/${id}`)
      .set({ Authorization: `Bearer ${recruiterToken}` });

    expect(detail.status).toBe(200);
    expect(detail.body.data.chunks[0].content).toContain("Policy content");
    expect(list.status).toBe(200);
    expect(list.body.data.some((document: { id: string }) => document.id === id)).toBe(true);
    expect(deletion.status).toBe(200);
    expect(await prisma.document.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.documentChunk.count({ where: { documentId: id } })).toBe(0);
    expect(await readdir(uploadDirectory)).not.toContain(upload.body.data.filename);
  });

  it("creates ordered chunks with overlapping text", () => {
    const text = "Hiring policy standards. ".repeat(100);
    const chunks = chunkDocumentPages([{ text, pageNumber: null }]);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map(({ chunkIndex }) => chunkIndex)).toEqual(
      chunks.map((_chunk, index) => index),
    );
    expect(chunks[1].content).toContain(chunks[0].content.slice(-80));
  });
});
