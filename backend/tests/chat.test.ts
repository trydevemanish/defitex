import { randomUUID } from "node:crypto";
import { HiringStage, JobStatus, UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const mocks = vi.hoisted(() => ({
  completion: vi.fn(),
  searchKnowledge: vi.fn(),
}));
vi.mock("groq-sdk", () => ({
  default: class MockGroq {
    chat = { completions: { create: mocks.completion } };
  },
}));
vi.mock("../src/modules/knowledge/knowledge.service.js", () => ({
  searchKnowledge: mocks.searchKnowledge,
}));

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let recruiterId: string;
let viewerId: string;
let recruiterToken: string;
let viewerToken: string;
let candidateId: string;
let jobId: string;
let applicationId: string;
let candidateEmail: string;
let candidatePhone: string;
let previousApiKey: string | undefined;
let previousModel: string | undefined;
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

function chat(message: string, token = recruiterToken) {
  return request(app)
    .post("/api/chat")
    .set({ Authorization: `Bearer ${token}` })
    .send({ message });
}

function toolCall(name: string, args: unknown, id = "tool-call-1") {
  return {
    choices: [{
      message: {
        role: "assistant",
        content: null,
        tool_calls: [{
          id,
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

function retrievedPolicy() {
  return {
    question: "What is the backend experience policy?",
    threshold: 0.35,
    results: [{
      documentId: "policy-document-id",
      documentName: "recruitment-policy.pdf",
      chunkId: "policy-chunk-id",
      pageNumber: 3,
      similarity: 0.82,
      text: "Backend developer candidates need at least three years of experience.",
    }],
  };
}

beforeAll(async () => {
  previousApiKey = process.env.GROQ_API_KEY;
  previousModel = process.env.GROQ_MODEL;
  previousPolicyDocumentsEnabled = process.env.POLICY_DOCUMENTS_ENABLED;
  process.env.GROQ_API_KEY = "test-only-groq-key";
  process.env.GROQ_MODEL = "openai/gpt-oss-20b";
  process.env.POLICY_DOCUMENTS_ENABLED = "true";

  const suffix = randomUUID();
  const recruiter = await prisma.user.create({
    data: {
      name: "Chat Recruiter",
      email: `${suffix}-recruiter@example.com`,
      passwordHash: "test-only",
      role: UserRole.RECRUITER,
    },
  });
  const viewer = await prisma.user.create({
    data: {
      name: "Chat Viewer",
      email: `${suffix}-viewer@example.com`,
      passwordHash: "test-only",
      role: UserRole.VIEWER,
    },
  });
  const candidate = await prisma.candidate.create({
    data: {
      name: `Assistant Candidate ${suffix}`,
      email: `${suffix}@example.com`,
      phone: "+15550190000",
      skills: ["TypeScript", "Node.js"],
      experience: 5,
      currentCompany: "Example Engineering",
    },
  });
  const job = await prisma.job.create({
    data: {
      title: `Assistant Backend Developer ${suffix}`,
      department: "Engineering",
      location: "Remote",
      description: "Build backend services.",
      status: JobStatus.OPEN,
    },
  });
  const application = await prisma.application.create({
    data: {
      candidateId: candidate.id,
      jobId: job.id,
      currentStage: HiringStage.INTERVIEW,
    },
  });

  recruiterId = recruiter.id;
  viewerId = viewer.id;
  recruiterToken = await createToken(recruiter.id);
  viewerToken = await createToken(viewer.id);
  candidateId = candidate.id;
  jobId = job.id;
  applicationId = application.id;
  candidateEmail = candidate.email;
  candidatePhone = candidate.phone ?? "";
});

beforeEach(() => {
  mocks.completion.mockReset();
  mocks.searchKnowledge.mockReset();
  mocks.searchKnowledge.mockResolvedValue({
    question: "",
    threshold: 0.35,
    results: [],
  });
});

afterAll(async () => {
  await prisma.application.deleteMany({ where: { id: applicationId } });
  await prisma.candidate.deleteMany({ where: { id: candidateId } });
  await prisma.job.deleteMany({ where: { id: jobId } });
  await prisma.user.deleteMany({ where: { id: { in: [recruiterId, viewerId] } } });
  if (previousApiKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = previousApiKey;
  if (previousModel === undefined) delete process.env.GROQ_MODEL;
  else process.env.GROQ_MODEL = previousModel;
  if (previousPolicyDocumentsEnabled === undefined) delete process.env.POLICY_DOCUMENTS_ENABLED;
  else process.env.POLICY_DOCUMENTS_ENABLED = previousPolicyDocumentsEnabled;
  await prisma.$disconnect();
});

describe("POST /api/chat", () => {
  it("tells the assistant policy search is disabled without calling the embedding service", async () => {
    process.env.POLICY_DOCUMENTS_ENABLED = "false";
    mocks.completion
      .mockResolvedValueOnce(toolCall("search_policy_documents", {
        question: "What does our hiring policy require?",
      }))
      .mockResolvedValueOnce(assistantAnswer("Company policy-document search is disabled in this deployment."));

    try {
      const response = await chat("What does our hiring policy require?");
      expect(response.status).toBe(200);
      expect(response.body.data.message).toContain("policy-document search is disabled");
      expect(mocks.searchKnowledge).not.toHaveBeenCalled();
      const toolMessage = mocks.completion.mock.calls[1][0].messages
        .find((message: { role: string }) => message.role === "tool");
      expect(JSON.parse(toolMessage.content)).toMatchObject({
        available: false,
        message: expect.stringContaining("Do not infer company policies"),
      });
    } finally {
      process.env.POLICY_DOCUMENTS_ENABLED = "true";
    }
  });

  it("uses the candidate tool for candidate questions without exposing contact data", async () => {
    mocks.completion
      .mockResolvedValueOnce(toolCall("get_candidates", { search: "Assistant Candidate" }))
      .mockResolvedValueOnce(assistantAnswer("The candidate has five years of experience."));

    const response = await chat("How experienced is the candidate?");

    expect(response.status).toBe(200);
    expect(response.body.data.message).toContain("five years");
    expect(response.body.data.metadata.toolsUsed).toEqual(["get_candidates"]);
    expect(mocks.completion).toHaveBeenCalledTimes(2);
    const messages = mocks.completion.mock.calls[1][0].messages;
    const toolResult = messages.find((item: { role: string }) => item.role === "tool");
    expect(toolResult.content).toContain("Assistant Candidate");
    expect(toolResult.content).not.toContain(candidateEmail);
    expect(toolResult.content).not.toContain(candidatePhone);
    expect(mocks.completion.mock.calls[0][0]).toMatchObject({
      model: "openai/gpt-oss-20b",
      tool_choice: "auto",
      parallel_tool_calls: false,
    });
  });

  it("uses the jobs tool for current job questions", async () => {
    mocks.completion
      .mockResolvedValueOnce(toolCall("get_jobs", {
        search: "Assistant Backend Developer",
        status: "OPEN",
      }))
      .mockResolvedValueOnce(assistantAnswer("There is one open backend developer job."));

    const response = await chat("Which backend developer role is open?");

    expect(response.status).toBe(200);
    expect(response.body.data.message).toContain("one open");
    expect(response.body.data.metadata.toolsUsed).toEqual(["get_jobs"]);
    const messages = mocks.completion.mock.calls[1][0].messages;
    expect(messages.find((item: { role: string }) => item.role === "tool").content)
      .toContain("Assistant Backend Developer");
  });

  it("uses the applications-by-stage tool for pipeline questions", async () => {
    mocks.completion
      .mockResolvedValueOnce(toolCall("get_applications_by_stage", {
        stage: "INTERVIEW",
      }))
      .mockResolvedValueOnce(assistantAnswer("The candidate is currently at interview stage."));

    const response = await chat("Which candidates are in interview? ");

    expect(response.status).toBe(200);
    expect(response.body.data.message).toContain("interview stage");
    expect(response.body.data.metadata.toolsUsed).toEqual(["get_applications_by_stage"]);
    const messages = mocks.completion.mock.calls[1][0].messages;
    const result = JSON.parse(messages.find((item: { role: string }) => item.role === "tool").content);
    expect(result.items.some((item: { id: string }) => item.id === applicationId)).toBe(true);
  });

  it("uses RAG and returns only trusted document citations", async () => {
    mocks.searchKnowledge.mockResolvedValue(retrievedPolicy());
    mocks.completion
      .mockResolvedValueOnce(toolCall("search_policy_documents", {
        question: "What is the backend experience policy?",
      }))
      .mockResolvedValueOnce(assistantAnswer(
        "The policy requires three years of experience [S1]. It is on page 99 [S99].",
      ));

    const response = await chat("What experience does the hiring policy require?");

    expect(response.status).toBe(200);
    expect(response.body.data.message).toContain("[S1]");
    expect(response.body.data.message).not.toContain("[S99]");
    expect(response.body.data.message).not.toContain("page 99");
    expect(response.body.data.sources).toEqual([
      expect.objectContaining({
        citationId: "S1",
        documentId: "policy-document-id",
        documentName: "recruitment-policy.pdf",
        chunkId: "policy-chunk-id",
        pageNumber: 3,
        similarity: 0.82,
        text: "Backend developer candidates need at least three years of experience.",
      }),
    ]);
    expect(response.body.data.metadata.toolsUsed).toEqual(["search_policy_documents"]);
  });

  it("combines live application data and policy context in one answer", async () => {
    mocks.searchKnowledge.mockResolvedValue(retrievedPolicy());
    mocks.completion
      .mockResolvedValueOnce(toolCall("get_applications_by_stage", { stage: "INTERVIEW" }))
      .mockResolvedValueOnce(toolCall(
        "search_policy_documents",
        { question: "What experience is required for this role?" },
        "tool-call-2",
      ))
      .mockResolvedValueOnce(assistantAnswer(
        "The candidate is in the interview stage, and policy requires three years [S1].",
      ));

    const response = await chat("Is the interview candidate eligible under the policy?");

    expect(response.status).toBe(200);
    expect(response.body.data.metadata.toolsUsed).toEqual([
      "get_applications_by_stage",
      "search_policy_documents",
    ]);
    expect(response.body.data.sources[0].documentName).toBe("recruitment-policy.pdf");
    expect(mocks.completion).toHaveBeenCalledTimes(3);
    const finalMessages = mocks.completion.mock.calls[2][0].messages;
    expect(finalMessages.filter((item: { role: string }) => item.role === "tool"))
      .toHaveLength(2);
    expect(finalMessages.at(-1).content).toContain("Backend developer candidates");
  });

  it("passes no-match results to the LLM so it can answer honestly", async () => {
    mocks.completion
      .mockResolvedValueOnce(toolCall("get_candidate_by_id", { id: "missing-candidate-id" }))
      .mockResolvedValueOnce(assistantAnswer("I could not find that candidate in the database."));

    const response = await chat("Tell me about candidate missing-candidate-id.");

    expect(response.status).toBe(200);
    expect(response.body.data.message).toContain("could not find");
    expect(response.body.data.sources).toEqual([]);
    const messages = mocks.completion.mock.calls[1][0].messages;
    const result = JSON.parse(messages.find((item: { role: string }) => item.role === "tool").content);
    expect(result).toMatchObject({ item: null, notFound: true });
  });

  it("returns argument validation errors to the model without querying the database", async () => {
    mocks.completion
      .mockResolvedValueOnce(toolCall("get_candidates", {
        limit: 500,
        arbitrarySql: "SELECT * FROM Candidate",
      }))
      .mockResolvedValueOnce(assistantAnswer("I could not query candidates with those filters."));

    const response = await chat("Find candidates.");

    expect(response.status).toBe(200);
    const messages = mocks.completion.mock.calls[1][0].messages;
    const result = JSON.parse(messages.find((item: { role: string }) => item.role === "tool").content);
    expect(result.error.code).toBe("INVALID_TOOL_ARGUMENTS");
    expect(result.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: "limit" }),
      expect.objectContaining({ message: expect.stringContaining("arbitrarySql") }),
    ]));
  });

  it("validates the chat message and rejects viewers before calling Groq", async () => {
    const emptyMessage = await chat("  ");
    const forbidden = await chat("Find candidates", viewerToken);

    expect(emptyMessage.status).toBe(400);
    expect(emptyMessage.body.error.code).toBe("VALIDATION_ERROR");
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe("FORBIDDEN");
    expect(mocks.completion).not.toHaveBeenCalled();
  });

  it("returns explicit errors for Groq failures and timeouts", async () => {
    mocks.completion.mockRejectedValueOnce(new Error("provider unavailable"));
    const providerFailure = await chat("Hello");
    const timeout = Object.assign(new Error("request timed out"), {
      name: "APIConnectionTimeoutError",
    });
    mocks.completion.mockRejectedValueOnce(timeout);
    const providerTimeout = await chat("Hello again");

    expect(providerFailure.status).toBe(502);
    expect(providerFailure.body.error.code).toBe("LLM_PROVIDER_ERROR");
    expect(providerTimeout.status).toBe(504);
    expect(providerTimeout.body.error.code).toBe("LLM_TIMEOUT");
  });
});
