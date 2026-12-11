import { randomUUID } from "node:crypto";
import { DocumentStatus, UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { getEmbeddingModel } from "../src/modules/documents/document-embedding.service.js";

const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("openai", () => ({
  default: class MockOpenAI {
    embeddings = { create: mocks.create };
  },
}));

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let recruiterId: string;
let viewerId: string;
let recruiterToken: string;
let viewerToken: string;
let previousApiKey: string | undefined;
let previousEmbeddingModel: string | undefined;
let previousThreshold: string | undefined;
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

function search(question: unknown, token = recruiterToken) {
  return request(app)
    .post("/api/knowledge/search")
    .set({ Authorization: `Bearer ${token}` })
    .send({ question });
}

async function createDocument(
  originalName: string,
  chunks: Array<{ content: string; embedding: number[]; pageNumber?: number | null }>,
  embeddingModel: string | null = getEmbeddingModel(),
) {
  return prisma.document.create({
    data: {
      filename: `${randomUUID()}.txt`,
      originalName,
      mimeType: "text/plain",
      status: DocumentStatus.READY,
      uploadedById: recruiterId,
      embeddingModel,
      chunks: {
        create: chunks.map((chunk, chunkIndex) => ({
          ...chunk,
          chunkIndex,
        })),
      },
    },
  });
}

beforeAll(async () => {
  previousApiKey = process.env.OPENAI_API_KEY;
  previousEmbeddingModel = process.env.OPENAI_EMBEDDING_MODEL;
  previousThreshold = process.env.RAG_SIMILARITY_THRESHOLD;
  previousPolicyDocumentsEnabled = process.env.POLICY_DOCUMENTS_ENABLED;
  process.env.OPENAI_API_KEY = "test-only-key";
  process.env.OPENAI_EMBEDDING_MODEL = "text-embedding-3-small";
  process.env.POLICY_DOCUMENTS_ENABLED = "true";

  const recruiter = await prisma.user.create({
    data: {
      name: "Knowledge Recruiter",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.RECRUITER,
    },
  });
  const viewer = await prisma.user.create({
    data: {
      name: "Knowledge Viewer",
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

beforeEach(async () => {
  await prisma.document.deleteMany({ where: { uploadedById: recruiterId } });
  process.env.RAG_SIMILARITY_THRESHOLD = "0.35";
  mocks.create.mockReset();
  mocks.create.mockImplementation(async ({ input }: { input: string[] }) => ({
    data: input.map((_text, index) => ({ index, embedding: [1, 0] })),
  }));
});

afterAll(async () => {
  await prisma.document.deleteMany({ where: { uploadedById: recruiterId } });
  await prisma.user.deleteMany({
    where: { id: { in: [recruiterId, viewerId] } },
  });
  if (previousApiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousApiKey;
  if (previousEmbeddingModel === undefined) delete process.env.OPENAI_EMBEDDING_MODEL;
  else process.env.OPENAI_EMBEDDING_MODEL = previousEmbeddingModel;
  if (previousThreshold === undefined) delete process.env.RAG_SIMILARITY_THRESHOLD;
  else process.env.RAG_SIMILARITY_THRESHOLD = previousThreshold;
  if (previousPolicyDocumentsEnabled === undefined) delete process.env.POLICY_DOCUMENTS_ENABLED;
  else process.env.POLICY_DOCUMENTS_ENABLED = previousPolicyDocumentsEnabled;
  await prisma.$disconnect();
});

describe("POST /api/knowledge/search", () => {
  it("does not embed policy queries when policy-document search is disabled", async () => {
    process.env.POLICY_DOCUMENTS_ENABLED = "false";
    try {
      const response = await search("What does our policy require?");
      expect(response.status).toBe(503);
      expect(response.body.error.code).toBe("POLICY_RAG_DISABLED");
      expect(mocks.create).not.toHaveBeenCalled();
    } finally {
      process.env.POLICY_DOCUMENTS_ENABLED = "true";
    }
  });

  it("retrieves relevant chunks from multiple documents with source metadata", async () => {
    await createDocument("recruitment-policy.txt", [
      {
        content: "Backend developer candidates need three years of experience.",
        embedding: [0.8, 0.6],
        pageNumber: 4,
      },
    ]);
    await createDocument("interview-guide.txt", [
      {
        content: "Interviewers should use the technical assessment rubric.",
        embedding: [0.6, 0.8],
      },
    ]);
    await createDocument("leave-policy.txt", [
      { content: "Annual leave procedures are described here.", embedding: [0, 1] },
    ]);

    const response = await search("Minimum backend developer experience?");

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      question: "Minimum backend developer experience?",
      threshold: 0.35,
    });
    expect(response.body.data.results).toEqual([
      expect.objectContaining({
        documentName: "recruitment-policy.txt",
        pageNumber: 4,
        text: "Backend developer candidates need three years of experience.",
        similarity: expect.closeTo(0.8),
      }),
      expect.objectContaining({
        documentName: "interview-guide.txt",
        pageNumber: null,
        text: "Interviewers should use the technical assessment rubric.",
        similarity: expect.closeTo(0.6),
      }),
    ]);
    expect(response.body.data.results[0]).toMatchObject({
      documentId: expect.any(String),
      chunkId: expect.any(String),
    });
    expect(response.body.data.results).toHaveLength(2);
    expect(mocks.create).toHaveBeenCalledWith({
      model: "text-embedding-3-small",
      input: ["Minimum backend developer experience?"],
    });
  });

  it("returns no chunks when all scores are below the threshold", async () => {
    await createDocument("unrelated.txt", [
      { content: "This document discusses leave requests.", embedding: [0, 1] },
    ]);

    const response = await search("What is the backend hiring experience?");

    expect(response.status).toBe(200);
    expect(response.body.data.results).toEqual([]);
  });

  it("applies the configured threshold without filling results with weak matches", async () => {
    process.env.RAG_SIMILARITY_THRESHOLD = "0.7";
    await createDocument("strong-match.txt", [
      { content: "Strong matching text.", embedding: [0.9, Math.sqrt(0.19)] },
    ]);
    await createDocument("weak-match.txt", [
      { content: "Weak matching text.", embedding: [0.6, 0.8] },
    ]);

    const response = await search("A question about matching content");

    expect(response.status).toBe(200);
    expect(response.body.data.threshold).toBe(0.7);
    expect(response.body.data.results).toHaveLength(1);
    expect(response.body.data.results[0].documentName).toBe("strong-match.txt");
  });

  it("rejects empty questions before calling the embedding API", async () => {
    const response = await search("  ");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("returns an explicit error when the query embedding provider fails", async () => {
    await createDocument("available.txt", [
      { content: "Stored information.", embedding: [1, 0] },
    ]);
    mocks.create.mockRejectedValueOnce(new Error("provider unavailable"));

    const response = await search("Find stored information");

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("EMBEDDING_FAILED");
  });

  it("does not compare vectors with incompatible dimensions", async () => {
    await createDocument("old-model.txt", [
      { content: "Incompatible vector.", embedding: [1, 0, 0] },
    ]);

    const response = await search("Search the knowledge base");

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMBEDDING_DIMENSION_MISMATCH");
  });

  it("only searches documents embedded with the configured model", async () => {
    const document = await createDocument("different-model.txt", [
      { content: "Must not compare across embedding models.", embedding: [1, 0] },
    ]);
    await prisma.document.update({
      where: { id: document.id },
      data: { embeddingModel: "text-embedding-3-large" },
    });

    const response = await search("Search the knowledge base");

    expect(response.status).toBe(200);
    expect(response.body.data.results).toEqual([]);
  });

  it("does not return legacy documents without recorded embedding models", async () => {
    await createDocument("legacy-policy.txt", [
      { content: "Unversioned legacy embedding.", embedding: [1, 0] },
    ], null);

    const response = await search("Search the knowledge base");

    expect(response.status).toBe(200);
    expect(response.body.data.results).toEqual([]);
  });

  it("restricts knowledge search to recruiters and admins", async () => {
    const response = await search("Search policies", viewerToken);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
