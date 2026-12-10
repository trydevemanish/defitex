import { randomUUID } from "node:crypto";
import { HiringStage, JobStatus, UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let recruiterId: string;
let recruiterToken: string;
let viewerToken: string;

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

async function createAdminToken() {
  const admin = await prisma.user.create({
    data: {
      name: "Admin",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.ADMIN,
    },
  });
  return createToken(admin.id);
}

async function createJob(overrides: { title?: string; status?: JobStatus } = {}) {
  return prisma.job.create({
    data: {
      title: overrides.title ?? `Engineer ${randomUUID()}`,
      department: "Engineering",
      status: overrides.status ?? JobStatus.OPEN,
    },
  });
}

async function createCandidate(email = `${randomUUID()}@example.com`) {
  return prisma.candidate.create({
    data: { name: "Alex Candidate", email },
  });
}

async function createApplication() {
  const candidate = await createCandidate();
  const job = await createJob();
  const application = await prisma.application.create({
    data: { candidateId: candidate.id, jobId: job.id },
  });
  return { application, candidate, job };
}

const recruiterAuth = () => ({ Authorization: `Bearer ${recruiterToken}` });
const viewerAuth = () => ({ Authorization: `Bearer ${viewerToken}` });

beforeAll(async () => {
  const recruiter = await prisma.user.create({
    data: {
      name: "Recruiter",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.RECRUITER,
    },
  });
  const viewer = await prisma.user.create({
    data: {
      name: "Viewer",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.VIEWER,
    },
  });
  recruiterId = recruiter.id;
  recruiterToken = await createToken(recruiter.id);
  viewerToken = await createToken(viewer.id);
});

beforeEach(async () => {
  await prisma.application.deleteMany();
  await prisma.candidate.deleteMany();
  await prisma.job.deleteMany();
});

afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe("authentication and validation", () => {
  it("requires a valid bearer token", async () => {
    const response = await request(app).get("/api/jobs");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects write access for a viewer", async () => {
    const response = await request(app)
      .post("/api/jobs")
      .set(viewerAuth())
      .send({ title: "Engineer", department: "Engineering" });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("returns structured Zod errors", async () => {
    const response = await request(app)
      .post("/api/jobs")
      .set(recruiterAuth())
      .send({ title: "", department: "" });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.error.details.length).toBeGreaterThan(0);
  });
});

describe("jobs API", () => {
  it("creates, lists, fetches, updates, and deletes jobs", async () => {
    const created = await request(app)
      .post("/api/jobs")
      .set(recruiterAuth())
      .send({ title: "Backend Engineer", department: "Engineering" });
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe(JobStatus.DRAFT);

    const listed = await request(app).get("/api/jobs").set(recruiterAuth());
    expect(listed.body.data).toHaveLength(1);

    const fetched = await request(app)
      .get(`/api/jobs/${created.body.data.id}`)
      .set(recruiterAuth());
    expect(fetched.status).toBe(200);
    expect(fetched.body.data._count.applications).toBe(0);

    const updated = await request(app)
      .patch(`/api/jobs/${created.body.data.id}`)
      .set(recruiterAuth())
      .send({ status: JobStatus.OPEN, location: "Remote" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.status).toBe(JobStatus.OPEN);
    expect(updated.body.data.location).toBe("Remote");

    const deleted = await request(app)
      .delete(`/api/jobs/${created.body.data.id}`)
      .set({ ...recruiterAuth(), "content-type": "application/json" });
    expect(deleted.status).toBe(403);

    const adminToken = await createAdminToken();
    const adminDeleted = await request(app)
      .delete(`/api/jobs/${created.body.data.id}`)
      .set({ Authorization: `Bearer ${adminToken}` });
    expect(adminDeleted.status).toBe(204);
  });

  it("returns 404 for missing jobs and 409 when an application exists", async () => {
    const missing = await request(app)
      .get("/api/jobs/not-a-job")
      .set(recruiterAuth());
    expect(missing.status).toBe(404);

    const { job } = await createApplication();
    const adminToken = await createAdminToken();
    const conflict = await request(app)
      .delete(`/api/jobs/${job.id}`)
      .set({ Authorization: `Bearer ${adminToken}` });
    expect(conflict.status).toBe(409);
  });
});

describe("candidates API", () => {
  it("creates, reads, updates, and deletes candidates", async () => {
    const created = await request(app)
      .post("/api/candidates")
      .set(recruiterAuth())
      .send({
        name: "Sam Applicant",
        email: "  SAM@example.com ",
        skills: ["TypeScript", "Node.js"],
        experience: 4.5,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.email).toBe("sam@example.com");

    const listed = await request(app)
      .get("/api/candidates?page=1&limit=5&q=sam")
      .set(recruiterAuth());
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.pagination.total).toBe(1);

    const fetched = await request(app)
      .get(`/api/candidates/${created.body.data.id}`)
      .set(recruiterAuth());
    expect(fetched.body.data.skills).toEqual(["TypeScript", "Node.js"]);

    const updated = await request(app)
      .patch(`/api/candidates/${created.body.data.id}`)
      .set(recruiterAuth())
      .send({ currentCompany: "Example Corp", availabilityDate: "2027-01-15T00:00:00.000Z" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.currentCompany).toBe("Example Corp");

    const deleted = await request(app)
      .delete(`/api/candidates/${created.body.data.id}`)
      .set({ Authorization: `Bearer ${await createAdminToken()}` });
    expect(deleted.status).toBe(204);
  });

  it("rejects duplicate emails and prevents deleting applied candidates", async () => {
    const candidate = await createCandidate("duplicate@example.com");
    const duplicate = await request(app)
      .post("/api/candidates")
      .set(recruiterAuth())
      .send({ name: "Another Candidate", email: "DUPLICATE@example.com" });
    expect(duplicate.status).toBe(409);

    const adminToken = await createAdminToken();
    await prisma.application.create({
      data: { candidateId: candidate.id, jobId: (await createJob()).id },
    });
    const conflict = await request(app)
      .delete(`/api/candidates/${candidate.id}`)
      .set({ Authorization: `Bearer ${adminToken}` });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe("RELATED_RECORDS_EXIST");
  });

  it("paginates candidate results", async () => {
    await Promise.all([createCandidate(), createCandidate(), createCandidate()]);
    const response = await request(app)
      .get("/api/candidates?page=2&limit=2")
      .set(recruiterAuth());
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.pagination).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
  });
});

describe("applications API", () => {
  it("creates applications with an initial history entry and rejects duplicates", async () => {
    const candidate = await createCandidate();
    const job = await createJob();
    const created = await request(app)
      .post("/api/applications")
      .set(recruiterAuth())
      .send({ candidateId: candidate.id, jobId: job.id });
    expect(created.status).toBe(201);
    expect(created.body.data.currentStage).toBe(HiringStage.APPLIED);
    expect(created.body.data.stageHistory).toHaveLength(1);
    expect(created.body.data.stageHistory[0].changedById).toBe(recruiterId);

    const duplicate = await request(app)
      .post("/api/applications")
      .set(recruiterAuth())
      .send({ candidateId: candidate.id, jobId: job.id });
    expect(duplicate.status).toBe(409);
  });

  it("filters and paginates applications by job and stage", async () => {
    const one = await createApplication();
    const two = await createApplication();
    await prisma.application.update({
      where: { id: two.application.id },
      data: { currentStage: HiringStage.INTERVIEW },
    });

    const response = await request(app)
      .get(`/api/applications?jobId=${one.job.id}&stage=APPLIED&page=1&limit=10`)
      .set(recruiterAuth());
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].id).toBe(one.application.id);
    expect(response.body.pagination.total).toBe(1);
  });

  it("gets, patches, and reports missing applications", async () => {
    const first = await createApplication();
    const second = await createApplication();
    const fetched = await request(app)
      .get(`/api/applications/${first.application.id}`)
      .set(recruiterAuth());
    expect(fetched.status).toBe(200);

    const patched = await request(app)
      .patch(`/api/applications/${first.application.id}`)
      .set(recruiterAuth())
      .send({ candidateId: second.candidate.id, jobId: second.job.id });
    expect(patched.status).toBe(409);

    const missing = await request(app)
      .get("/api/applications/missing")
      .set(recruiterAuth());
    expect(missing.status).toBe(404);
  });

  it("updates stage and writes history atomically", async () => {
    const { application } = await createApplication();
    const response = await request(app)
      .patch(`/api/applications/${application.id}/stage`)
      .set(recruiterAuth())
      .send({ newStage: HiringStage.SCREENING, note: "Initial review passed" });

    expect(response.status).toBe(200);
    expect(response.body.data.currentStage).toBe(HiringStage.SCREENING);
    expect(response.body.data.stageHistory).toHaveLength(1);

    const history = await prisma.applicationStageHistory.findMany({
      where: { applicationId: application.id },
    });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      previousStage: HiringStage.APPLIED,
      newStage: HiringStage.SCREENING,
      changedById: recruiterId,
      note: "Initial review passed",
    });
  });

  it("rejects invalid and terminal transitions without changing state or history", async () => {
    const { application } = await createApplication();
    const response = await request(app)
      .patch(`/api/applications/${application.id}/stage`)
      .set(recruiterAuth())
      .send({ newStage: HiringStage.HIRED });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_STAGE_TRANSITION");

    const unchanged = await prisma.application.findUniqueOrThrow({
      where: { id: application.id },
    });
    expect(unchanged.currentStage).toBe(HiringStage.APPLIED);
    expect(await prisma.applicationStageHistory.count({
      where: { applicationId: application.id },
    })).toBe(0);
  });

  it("returns 404 for stage changes to a missing application", async () => {
    const response = await request(app)
      .patch("/api/applications/missing/stage")
      .set(recruiterAuth())
      .send({ newStage: HiringStage.SCREENING });
    expect(response.status).toBe(404);
  });
});
