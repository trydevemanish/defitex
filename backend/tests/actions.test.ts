import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { ActionProposalStatus, ActionProposalType, HiringStage, JobStatus, UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import {
  proposeCandidateUpdate,
  proposeJobUpdate,
} from "../src/modules/actions/action.service.js";

const mocks = vi.hoisted(() => ({ completion: vi.fn() }));
vi.mock("groq-sdk", () => ({
  default: class MockGroq {
    chat = { completions: { create: mocks.completion } };
  },
}));

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let requesterId: string;
let reviewerId: string;
let viewerId: string;
let requesterToken: string;
let reviewerToken: string;
let viewerToken: string;
const proposalIds: string[] = [];
const applicationIds: string[] = [];
const candidateIds: string[] = [];
const jobIds: string[] = [];
let previousGroqApiKey: string | undefined;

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

async function createFixture() {
  const suffix = randomUUID();
  const candidate = await prisma.candidate.create({
    data: {
      name: "Original candidate",
      email: `${suffix}@example.com`,
      currentCompany: "Original company",
      experience: 4,
    },
  });
  const job = await prisma.job.create({
    data: {
      title: "Original role",
      department: "Engineering",
      status: JobStatus.OPEN,
    },
  });
  const application = await prisma.application.create({
    data: {
      candidateId: candidate.id,
      jobId: job.id,
      currentStage: HiringStage.APPLIED,
    },
  });
  candidateIds.push(candidate.id);
  jobIds.push(job.id);
  applicationIds.push(application.id);
  return { candidate, job, application };
}

function auth(token: string) {
  return { Authorization: `Bearer ${token}` };
}

function toolCall(name: string, args: unknown) {
  return {
    choices: [{
      message: {
        role: "assistant",
        content: null,
        tool_calls: [{
          id: "proposal-call",
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        }],
      },
    }],
  };
}

beforeAll(async () => {
  previousGroqApiKey = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = "test-only-groq-key";
  const suffix = randomUUID();
  const requester = await prisma.user.create({
    data: { name: "Proposal requester", email: `${suffix}-requester@example.com`, passwordHash: "test", role: UserRole.RECRUITER },
  });
  const reviewer = await prisma.user.create({
    data: { name: "Proposal reviewer", email: `${suffix}-reviewer@example.com`, passwordHash: "test", role: UserRole.ADMIN },
  });
  const viewer = await prisma.user.create({
    data: { name: "Proposal viewer", email: `${suffix}-viewer@example.com`, passwordHash: "test", role: UserRole.VIEWER },
  });
  requesterId = requester.id;
  reviewerId = reviewer.id;
  viewerId = viewer.id;
  requesterToken = await createToken(requester.id);
  reviewerToken = await createToken(reviewer.id);
  viewerToken = await createToken(viewer.id);
});

beforeEach(() => {
  mocks.completion.mockReset();
});

afterAll(async () => {
  const database = new Database(process.env.DATABASE_URL?.replace(/^file:/, "") ?? "test.db");
  database.exec("DROP TRIGGER IF EXISTS fail_action_execution");
  database.close();
  await prisma.actionProposal.deleteMany({
    where: { id: { in: proposalIds } },
  });
  await prisma.auditLog.deleteMany({
    where: { userId: { in: [requesterId, reviewerId, viewerId] } },
  });
  await prisma.applicationStageHistory.deleteMany({
    where: { applicationId: { in: applicationIds } },
  });
  await prisma.application.deleteMany({ where: { id: { in: applicationIds } } });
  await prisma.candidate.deleteMany({ where: { id: { in: candidateIds } } });
  await prisma.job.deleteMany({ where: { id: { in: jobIds } } });
  await prisma.user.deleteMany({ where: { id: { in: [requesterId, reviewerId, viewerId] } } });
  if (previousGroqApiKey === undefined) delete process.env.GROQ_API_KEY;
  else process.env.GROQ_API_KEY = previousGroqApiKey;
  await prisma.$disconnect();
});

describe("approval-based assistant actions", () => {
  it("creates a stage proposal through chat without changing recruitment data", async () => {
    const { application } = await createFixture();
    mocks.completion
      .mockResolvedValueOnce(toolCall("propose_application_stage_change", {
        applicationId: application.id,
        proposedStage: HiringStage.SCREENING,
      }));

    const response = await request(app)
      .post("/api/chat")
      .set(auth(requesterToken))
      .send({ message: `Move application ${application.id} to screening.` });

    expect(response.status).toBe(200);
    expect(response.body.data.proposals).toHaveLength(1);
    expect(response.body.data.proposals[0]).toMatchObject({
      action: ActionProposalType.UPDATE_APPLICATION_STAGE,
      targetId: application.id,
      currentValues: { currentStage: HiringStage.APPLIED },
      proposedValues: { proposedStage: HiringStage.SCREENING },
      status: ActionProposalStatus.PENDING_APPROVAL,
      proposedById: requesterId,
    });
    expect(mocks.completion).toHaveBeenCalledTimes(1);
    const unchanged = await prisma.application.findUniqueOrThrow({ where: { id: application.id } });
    expect(unchanged.currentStage).toBe(HiringStage.APPLIED);
    expect(await prisma.applicationStageHistory.count({ where: { applicationId: application.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: application.id } })).toBe(0);
    proposalIds.push(response.body.data.proposals[0].id as string);
  });

  it("executes approval once, records stage history and audit, and rejects duplicate or self approval", async () => {
    const { application } = await createFixture();
    const proposal = await prisma.actionProposal.create({
      data: {
        action: ActionProposalType.UPDATE_APPLICATION_STAGE,
        targetId: application.id,
        currentValues: { currentStage: HiringStage.APPLIED },
        proposedValues: { proposedStage: HiringStage.SCREENING },
        proposedById: requesterId,
      },
    });
    proposalIds.push(proposal.id);

    const selfApproval = await request(app)
      .post(`/api/actions/${proposal.id}/approve`)
      .set(auth(requesterToken));
    expect(selfApproval.status).toBe(403);
    expect(selfApproval.body.error.code).toBe("SELF_APPROVAL_FORBIDDEN");

    const approved = await request(app)
      .post(`/api/actions/${proposal.id}/approve`)
      .set(auth(reviewerToken));
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe(ActionProposalStatus.EXECUTED);

    const applicationAfter = await prisma.application.findUniqueOrThrow({ where: { id: application.id } });
    expect(applicationAfter.currentStage).toBe(HiringStage.SCREENING);
    expect(await prisma.applicationStageHistory.count({ where: { applicationId: application.id } })).toBe(1);
    expect(await prisma.auditLog.count({
      where: {
        userId: reviewerId,
        entityId: application.id,
        action: "APPROVED_ASSISTANT_ACTION",
      },
    })).toBe(1);

    const duplicate = await request(app)
      .post(`/api/actions/${proposal.id}/approve`)
      .set(auth(reviewerToken));
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("PROPOSAL_ALREADY_REVIEWED");
  });

  it("rejects proposals without changing candidate data", async () => {
    const { candidate } = await createFixture();
    const proposal = await proposeCandidateUpdate(
      { id: requesterId, role: UserRole.RECRUITER },
      { candidateId: candidate.id, changes: { name: "Proposed name" } },
    );
    proposalIds.push(proposal.id);

    const pending = await request(app)
      .get("/api/actions/pending")
      .set(auth(reviewerToken));
    expect(pending.status).toBe(200);
    expect(pending.body.data.some((item: { id: string }) => item.id === proposal.id)).toBe(true);

    const response = await request(app)
      .post(`/api/actions/${proposal.id}/reject`)
      .set(auth(reviewerToken));

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe(ActionProposalStatus.REJECTED);
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: candidate.id } })).name)
      .toBe("Original candidate");
  });

  it("enforces role restrictions on approval and pending-proposal access", async () => {
    const { job } = await createFixture();
    const proposal = await proposeJobUpdate(
      { id: requesterId, role: UserRole.RECRUITER },
      { jobId: job.id, changes: { title: "Proposed role" } },
    );
    proposalIds.push(proposal.id);

    const pending = await request(app).get("/api/actions/pending").set(auth(viewerToken));
    const approve = await request(app)
      .post(`/api/actions/${proposal.id}/approve`)
      .set(auth(viewerToken));
    expect(pending.status).toBe(403);
    expect(approve.status).toBe(403);
  });

  it("rejects invalid hiring-stage transitions before creating a proposal", async () => {
    const { application } = await createFixture();
    mocks.completion
      .mockResolvedValueOnce(toolCall("propose_application_stage_change", {
        applicationId: application.id,
        proposedStage: HiringStage.HIRED,
      }))
      .mockResolvedValueOnce({
        choices: [{ message: { role: "assistant", content: "No proposal was created." } }],
      });

    const response = await request(app)
      .post("/api/chat")
      .set(auth(requesterToken))
      .send({ message: "Move this application directly to hired." });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_STAGE_TRANSITION");
    expect(await prisma.application.findUniqueOrThrow({ where: { id: application.id } }).then(({ currentStage }) => currentStage))
      .toBe(HiringStage.APPLIED);
    expect(await prisma.actionProposal.count({ where: { targetId: application.id } })).toBe(0);
  });

  it("marks changed targets stale and does not overwrite the latest candidate data", async () => {
    const { candidate } = await createFixture();
    const proposal = await proposeCandidateUpdate(
      { id: requesterId, role: UserRole.RECRUITER },
      { candidateId: candidate.id, changes: { name: "Stale proposal name" } },
    );
    proposalIds.push(proposal.id);
    await prisma.candidate.update({
      where: { id: candidate.id },
      data: { name: "Changed after proposal" },
    });

    const response = await request(app)
      .post(`/api/actions/${proposal.id}/approve`)
      .set(auth(reviewerToken));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("STALE_PROPOSAL");
    expect((await prisma.actionProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status)
      .toBe(ActionProposalStatus.STALE);
    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: candidate.id } })).name)
      .toBe("Changed after proposal");
    expect(await prisma.auditLog.count({ where: { entityId: candidate.id } })).toBe(0);
  });

  it("updates candidate and job fields only after independent approvals", async () => {
    const { candidate, job } = await createFixture();
    const candidateProposal = await proposeCandidateUpdate(
      { id: requesterId, role: UserRole.RECRUITER },
      { candidateId: candidate.id, changes: { currentCompany: "New company", experience: 6 } },
    );
    const jobProposal = await proposeJobUpdate(
      { id: requesterId, role: UserRole.RECRUITER },
      { jobId: job.id, changes: { title: "Updated role", location: "Remote" } },
    );
    proposalIds.push(candidateProposal.id, jobProposal.id);

    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: candidate.id } })).currentCompany)
      .toBe("Original company");
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).title).toBe("Original role");

    for (const proposal of [candidateProposal, jobProposal]) {
      const response = await request(app)
        .post(`/api/actions/${proposal.id}/approve`)
        .set(auth(reviewerToken));
      expect(response.status).toBe(200);
      expect(response.body.data.status).toBe(ActionProposalStatus.EXECUTED);
    }

    expect((await prisma.candidate.findUniqueOrThrow({ where: { id: candidate.id } })).currentCompany)
      .toBe("New company");
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).title).toBe("Updated role");
    expect(await prisma.auditLog.count({
      where: { userId: reviewerId, action: "APPROVED_ASSISTANT_ACTION" },
    })).toBeGreaterThanOrEqual(2);
  });

  it("rolls back the recruitment update when marking the proposal executed fails", async () => {
    const { application } = await createFixture();
    const proposal = await prisma.actionProposal.create({
      data: {
        action: ActionProposalType.UPDATE_APPLICATION_STAGE,
        targetId: application.id,
        currentValues: { currentStage: HiringStage.APPLIED },
        proposedValues: { proposedStage: HiringStage.SCREENING },
        proposedById: requesterId,
      },
    });
    proposalIds.push(proposal.id);
    const database = new Database(process.env.DATABASE_URL?.replace(/^file:/, "") ?? "test.db");
    database.exec(`
      CREATE TRIGGER fail_action_execution
      BEFORE INSERT ON AuditLog
      WHEN NEW.action = 'APPROVED_ASSISTANT_ACTION'
      BEGIN
        SELECT RAISE(ABORT, 'forced audit failure');
      END
    `);
    database.close();

    const response = await request(app)
      .post(`/api/actions/${proposal.id}/approve`)
      .set(auth(reviewerToken));

    expect(response.status).toBe(409);
    expect((await prisma.application.findUniqueOrThrow({ where: { id: application.id } })).currentStage)
      .toBe(HiringStage.APPLIED);
    expect(await prisma.applicationStageHistory.count({ where: { applicationId: application.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { entityId: application.id } })).toBe(0);
    expect((await prisma.actionProposal.findUniqueOrThrow({ where: { id: proposal.id } })).status)
      .toBe(ActionProposalStatus.PENDING_APPROVAL);

    const cleanup = new Database(process.env.DATABASE_URL?.replace(/^file:/, "") ?? "test.db");
    cleanup.exec("DROP TRIGGER IF EXISTS fail_action_execution");
    cleanup.close();
  });
});
