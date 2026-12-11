import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import bcrypt from "bcryptjs";
import { ActionProposalStatus, HiringStage, JobStatus, UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const mocks = vi.hoisted(() => ({
  embeddings: vi.fn(),
  completion: vi.fn(),
}));
vi.mock("openai", () => ({
  default: class MockOpenAI {
    embeddings = { create: mocks.embeddings };
  },
}));
vi.mock("groq-sdk", () => ({
  default: class MockGroq {
    chat = { completions: { create: mocks.completion } };
  },
}));

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const password = "Recruitment-Integration-2026!";
const userIds: string[] = [];
const applicationIds: string[] = [];
const candidateIds: string[] = [];
const jobIds: string[] = [];
const proposalIds: string[] = [];
let recruiterId: string;
let adminId: string;
let recruiterToken: string;
let adminToken: string;
let uploadDirectory: string;
let previousOpenAiKey: string | undefined;
let previousOpenAiModel: string | undefined;
let previousGroqKey: string | undefined;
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

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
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

function toolCall(name: string, args: unknown) {
  return {
    choices: [{
      message: {
        role: "assistant",
        content: null,
        tool_calls: [{
          id: "integration-tool-call",
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        }],
      },
    }],
  };
}

function assistantAnswer(content: string) {
  return { choices: [{ message: { role: "assistant", content } }] };
}

beforeAll(async () => {
  previousOpenAiKey = process.env.OPENAI_API_KEY;
  previousOpenAiModel = process.env.OPENAI_EMBEDDING_MODEL;
  previousGroqKey = process.env.GROQ_API_KEY;
  previousUploadDirectory = process.env.DOCUMENT_UPLOAD_DIR;
  previousPolicyDocumentsEnabled = process.env.POLICY_DOCUMENTS_ENABLED;
  process.env.OPENAI_API_KEY = "test-only-openai-key";
  process.env.OPENAI_EMBEDDING_MODEL = "integration-embedding-model";
  process.env.GROQ_API_KEY = "test-only-groq-key";
  process.env.POLICY_DOCUMENTS_ENABLED = "true";
  uploadDirectory = await mkdtemp(path.join(tmpdir(), "recruitment-integration-"));
  process.env.DOCUMENT_UPLOAD_DIR = uploadDirectory;

  const suffix = randomUUID();
  const passwordHash = await bcrypt.hash(password, 4);
  const recruiter = await prisma.user.create({
    data: {
      name: "Integration Recruiter",
      email: `${suffix}-recruiter@example.com`,
      passwordHash,
      role: UserRole.RECRUITER,
    },
  });
  const admin = await prisma.user.create({
    data: {
      name: "Integration Admin",
      email: `${suffix}-admin@example.com`,
      passwordHash,
      role: UserRole.ADMIN,
    },
  });
  recruiterId = recruiter.id;
  adminId = admin.id;
  userIds.push(recruiter.id, admin.id);

  const recruiterLogin = await request(app)
    .post("/api/auth/login")
    .send({ email: recruiter.email, password });
  const adminLogin = await request(app)
    .post("/api/auth/login")
    .send({ email: admin.email, password });
  expect(recruiterLogin.status).toBe(200);
  expect(adminLogin.status).toBe(200);
  recruiterToken = recruiterLogin.body.data.accessToken as string;
  adminToken = adminLogin.body.data.accessToken as string;
});

beforeEach(() => {
  mocks.embeddings.mockReset();
  mocks.embeddings.mockImplementation(({ input }: { input: string[] }) => ({
    data: input.map((text, index) => ({
      index,
      embedding: /backend|experience/i.test(text) ? [1, 0] : [0, 1],
    })),
  }));
  mocks.completion.mockReset();
  mocks.completion.mockImplementation(
    async ({ messages }: { messages: Array<{ role: string; content?: string | null }> }) => {
      const lastUserMessage = [...messages].reverse().find(({ role }) => role === "user")?.content ?? "";
      if (!messages.some(({ role }) => role === "tool")) {
        const action = lastUserMessage.match(/^Move application ([\w-]+) to Interview/i);
        if (action?.[1]) {
          return toolCall("propose_application_stage_change", {
            applicationId: action[1],
            proposedStage: HiringStage.INTERVIEW,
          });
        }
        return toolCall("search_policy_documents", { question: lastUserMessage });
      }

      const toolResult = [...messages].reverse().find(({ role }) => role === "tool")?.content ?? "{}";
      const parsed = JSON.parse(toolResult) as { results?: Array<{ citationId: string }> };
      return assistantAnswer(parsed.results?.length
        ? "The policy requires backend candidates to have at least three years of experience [S1]."
        : "I don't know based on the uploaded documents.");
    },
  );
});

afterAll(async () => {
  await prisma.actionProposal.deleteMany({ where: { id: { in: proposalIds } } });
  await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.applicationStageHistory.deleteMany({
    where: { applicationId: { in: applicationIds } },
  });
  await prisma.application.deleteMany({ where: { id: { in: applicationIds } } });
  await prisma.document.deleteMany({ where: { uploadedById: recruiterId } });
  await prisma.candidate.deleteMany({ where: { id: { in: candidateIds } } });
  await prisma.job.deleteMany({ where: { id: { in: jobIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await rm(uploadDirectory, { recursive: true, force: true });
  if (previousOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = previousOpenAiKey;
  if (previousOpenAiModel === undefined) delete process.env.OPENAI_EMBEDDING_MODEL;
  else process.env.OPENAI_EMBEDDING_MODEL = previousOpenAiModel;
  if (previousGroqKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = previousGroqKey;
  if (previousUploadDirectory === undefined) delete process.env.DOCUMENT_UPLOAD_DIR;
  else process.env.DOCUMENT_UPLOAD_DIR = previousUploadDirectory;
  if (previousPolicyDocumentsEnabled === undefined) delete process.env.POLICY_DOCUMENTS_ENABLED;
  else process.env.POLICY_DOCUMENTS_ENABLED = previousPolicyDocumentsEnabled;
  await prisma.$disconnect();
});

describe("end-to-end recruitment workflows", () => {
  it("creates a job, imports candidates, manages applications, and approves an assistant action", async () => {
    const suffix = randomUUID();
    const jobResponse = await request(app)
      .post("/api/jobs")
      .set(auth(recruiterToken))
      .send({
        title: "Integration Backend Engineer",
        department: "Engineering",
        location: "Remote",
        status: JobStatus.OPEN,
      });
    expect(jobResponse.status).toBe(201);
    const jobId = jobResponse.body.data.id as string;
    jobIds.push(jobId);

    const csv = [
      "candidate_name,email_address,experience_years,skills",
      `Taylor Integration,taylor-${suffix}@example.com,5,"TypeScript;Node.js"`,
      `Morgan Integration,morgan-${suffix}@example.com,3,"Python;SQL"`,
    ].join("\n");
    const importResponse = await request(app)
      .post("/api/candidates/import")
      .set(auth(recruiterToken))
      .attach("file", Buffer.from(csv), { filename: "candidates.csv", contentType: "text/csv" });
    expect(importResponse.status).toBe(200);
    expect(importResponse.body.data).toMatchObject({
      totalRows: 2,
      successfullyImported: 2,
      failedRows: 0,
    });

    const firstCandidateList = await request(app)
      .get(`/api/candidates?page=1&limit=10&q=${encodeURIComponent(`taylor-${suffix}@example.com`)}`)
      .set(auth(recruiterToken));
    const secondCandidateList = await request(app)
      .get(`/api/candidates?page=1&limit=10&q=${encodeURIComponent(`morgan-${suffix}@example.com`)}`)
      .set(auth(recruiterToken));
    expect(firstCandidateList.status).toBe(200);
    expect(secondCandidateList.status).toBe(200);
    const firstCandidate = (firstCandidateList.body.data as Array<{ id: string; name: string }>)[0];
    const secondCandidate = (secondCandidateList.body.data as Array<{ id: string; name: string }>)[0];
    expect(firstCandidate).toBeDefined();
    expect(secondCandidate).toBeDefined();
    candidateIds.push(firstCandidate!.id, secondCandidate!.id);

    const jobDetails = await request(app).get(`/api/jobs/${jobId}`).set(auth(recruiterToken));
    expect(jobDetails.body.data._count.applications).toBe(0);

    const firstApplicationResponse = await request(app)
      .post("/api/applications")
      .set(auth(recruiterToken))
      .send({ candidateId: firstCandidate!.id, jobId });
    const secondApplicationResponse = await request(app)
      .post("/api/applications")
      .set(auth(recruiterToken))
      .send({ candidateId: secondCandidate!.id, jobId });
    expect(firstApplicationResponse.status).toBe(201);
    expect(secondApplicationResponse.status).toBe(201);
    const firstApplicationId = firstApplicationResponse.body.data.id as string;
    const secondApplicationId = secondApplicationResponse.body.data.id as string;
    applicationIds.push(firstApplicationId, secondApplicationId);

    for (const newStage of [HiringStage.SCREENING, HiringStage.INTERVIEW]) {
      const stageResponse = await request(app)
        .patch(`/api/applications/${firstApplicationId}/stage`)
        .set(auth(recruiterToken))
        .send({ newStage });
      expect(stageResponse.status).toBe(200);
    }
    const applicationDetails = await request(app)
      .get(`/api/applications/${firstApplicationId}`)
      .set(auth(recruiterToken));
    expect(applicationDetails.body.data.currentStage).toBe(HiringStage.INTERVIEW);
    expect(applicationDetails.body.data.stageHistory.map(
      ({ newStage }: { newStage: HiringStage }) => newStage,
    )).toEqual([HiringStage.APPLIED, HiringStage.SCREENING, HiringStage.INTERVIEW]);

    const screening = await request(app)
      .patch(`/api/applications/${secondApplicationId}/stage`)
      .set(auth(recruiterToken))
      .send({ newStage: HiringStage.SCREENING });
    expect(screening.status).toBe(200);
    const proposed = await request(app)
      .post("/api/chat")
      .set(auth(recruiterToken))
      .send({ message: `Move application ${secondApplicationId} to Interview.` });
    expect(proposed.status).toBe(200);
    expect(proposed.body.data.proposals).toHaveLength(1);
    const actionProposal = proposed.body.data.proposals[0] as {
      id: string;
      status: ActionProposalStatus;
    };
    proposalIds.push(actionProposal.id);
    expect(actionProposal.status).toBe(ActionProposalStatus.PENDING_APPROVAL);
    expect((await prisma.application.findUniqueOrThrow({
      where: { id: secondApplicationId },
    })).currentStage).toBe(HiringStage.SCREENING);

    const approved = await request(app)
      .post(`/api/actions/${actionProposal.id}/approve`)
      .set(auth(adminToken));
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe(ActionProposalStatus.EXECUTED);
    const finalApplication = await prisma.application.findUniqueOrThrow({
      where: { id: secondApplicationId },
      include: { stageHistory: { orderBy: { createdAt: "asc" } } },
    });
    expect(finalApplication.currentStage).toBe(HiringStage.INTERVIEW);
    expect(finalApplication.stageHistory).toHaveLength(3);
    expect(finalApplication.stageHistory[2].changedById).toBe(adminId);
    expect(await prisma.auditLog.count({
      where: {
        userId: adminId,
        entityId: secondApplicationId,
        action: "APPROVED_ASSISTANT_ACTION",
      },
    })).toBe(1);

    const finalJob = await request(app).get(`/api/jobs/${jobId}`).set(auth(recruiterToken));
    expect(finalJob.body.data._count.applications).toBe(2);
  });

  it("uploads a policy PDF, retrieves a cited answer, and admits when unrelated information is missing", async () => {
    const documentText =
      "Recruitment policy: backend developer candidates must have a minimum of three years of experience.";
    const upload = await request(app)
      .post("/api/documents/upload")
      .set(auth(recruiterToken))
      .attach("file", createPdf(documentText), {
        filename: "recruitment-policy.pdf",
        contentType: "application/pdf",
      });

    expect(upload.status).toBe(201);
    expect(upload.body.data.status).toBe("READY");
    const document = await prisma.document.findUniqueOrThrow({
      where: { id: upload.body.data.id as string },
      include: { chunks: true },
    });
    expect(document.chunks.length).toBeGreaterThan(0);
    expect(document.chunks[0].embedding).toEqual([1, 0]);

    const answer = await request(app)
      .post("/api/chat")
      .set(auth(recruiterToken))
      .send({ message: "What is the minimum experience for a backend developer?" });
    expect(answer.status).toBe(200);
    expect(answer.body.data.message).toContain("three years");
    expect(answer.body.data.message).toContain("[S1]");
    expect(answer.body.data.sources).toEqual([
      expect.objectContaining({
        documentId: document.id,
        documentName: "recruitment-policy.pdf",
        pageNumber: 1,
        citationId: "S1",
      }),
    ]);

    const unrelated = await request(app)
      .post("/api/chat")
      .set(auth(recruiterToken))
      .send({ message: "Does our policy provide benefits for pet travel?" });
    expect(unrelated.status).toBe(200);
    expect(unrelated.body.data.message).toContain("I don't know");
    expect(unrelated.body.data.sources).toEqual([]);
  });
});
