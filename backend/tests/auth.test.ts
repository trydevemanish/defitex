import { randomUUID } from "node:crypto";
import { HiringStage, JobStatus, UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
const registeredEmails: string[] = [];
let recruiterId: string;
let recruiterToken: string;

async function createToken(
  subject: string,
  options: { secret?: Uint8Array; expiresIn?: string } = {},
) {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(subject)
    .setIssuer("recruitment-api")
    .setAudience("recruitment-app")
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? "1h")
    .sign(options.secret ?? secret);
}

beforeAll(async () => {
  const recruiter = await prisma.user.create({
    data: {
      name: "Auth Test Recruiter",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.RECRUITER,
    },
  });
  recruiterId = recruiter.id;
  recruiterToken = await createToken(recruiter.id);
});

afterAll(async () => {
  await prisma.application.deleteMany({
    where: { candidate: { email: { endsWith: "@auth-test.example.com" } } },
  });
  await prisma.candidate.deleteMany({
    where: { email: { endsWith: "@auth-test.example.com" } },
  });
  await prisma.job.deleteMany({ where: { title: { startsWith: "Auth test " } } });
  await prisma.user.deleteMany({
    where: {
      OR: [
        { id: recruiterId },
        { email: { in: registeredEmails } },
      ],
    },
  });
  await prisma.$disconnect();
});

describe("POST /api/auth/register", () => {
  it("registers a viewer, hashes the password, and returns a usable token without the hash", async () => {
    const email = `${randomUUID()}@example.com`;
    registeredEmails.push(email);
    const response = await request(app)
      .post("/api/auth/register")
      .send({ name: "  New User  ", email: ` ${email.toUpperCase()} `, password: "a-secure-password" });

    expect(response.status).toBe(201);
    expect(response.body.data.user).toMatchObject({
      name: "New User",
      email,
      role: UserRole.VIEWER,
    });
    expect(response.body.data.user).not.toHaveProperty("passwordHash");
    expect(response.body.data).toMatchObject({ tokenType: "Bearer", expiresIn: 3600 });

    const stored = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(stored.passwordHash).not.toBe("a-secure-password");
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$12\$/);

    const me = await request(app)
      .get("/api/auth/me")
      .set({ Authorization: `Bearer ${response.body.data.accessToken}` });
    expect(me.status).toBe(200);
    expect(me.body.data).not.toHaveProperty("passwordHash");
  });

  it("does not allow public registration to assign a privileged role", async () => {
    const response = await request(app)
      .post("/api/auth/register")
      .send({
        name: "Role Escalation Attempt",
        email: `${randomUUID()}@example.com`,
        password: "a-secure-password",
        role: UserRole.ADMIN,
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns a conflict for a duplicate email", async () => {
    const email = `${randomUUID()}@example.com`;
    registeredEmails.push(email);
    const input = { name: "Duplicate Test", email, password: "a-secure-password" };

    expect((await request(app).post("/api/auth/register").send(input)).status).toBe(201);
    const duplicate = await request(app).post("/api/auth/register").send(input);

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("CONFLICT");
  });

  it("validates registration fields", async () => {
    const response = await request(app)
      .post("/api/auth/register")
      .send({ name: "", email: "not-an-email", password: "short" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("POST /api/auth/login", () => {
  it("logs in with case-insensitive email and returns a token", async () => {
    const email = `${randomUUID()}@example.com`;
    registeredEmails.push(email);
    await request(app)
      .post("/api/auth/register")
      .send({ name: "Login Test", email, password: "correct-horse-battery" });

    const response = await request(app)
      .post("/api/auth/login")
      .send({ email: email.toUpperCase(), password: "correct-horse-battery" });

    expect(response.status).toBe(200);
    expect(response.body.data.user.email).toBe(email);
    expect(response.body.data.user).not.toHaveProperty("passwordHash");
    expect(response.body.data.accessToken).toEqual(expect.any(String));
  });

  it("returns the same generic error for an unknown email and a wrong password", async () => {
    const email = `${randomUUID()}@example.com`;
    registeredEmails.push(email);
    await request(app)
      .post("/api/auth/register")
      .send({ name: "Login Test", email, password: "correct-horse-battery" });

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email, password: "incorrect-password" });
    const unknownEmail = await request(app)
      .post("/api/auth/login")
      .send({ email: `${randomUUID()}@example.com`, password: "incorrect-password" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toEqual(unknownEmail.body.error);
    expect(wrongPassword.body.error.message).toBe("Invalid email or password");
  });
});

describe("authentication and authorization", () => {
  it("rejects missing, invalid, expired, and unknown-user tokens", async () => {
    const missing = await request(app).get("/api/auth/me");
    const invalid = await request(app)
      .get("/api/auth/me")
      .set({ Authorization: "Bearer not-a-jwt" });
    const wrongSignature = await request(app)
      .get("/api/auth/me")
      .set({
        Authorization: `Bearer ${await createToken(recruiterId, {
          secret: new TextEncoder().encode("a-different-secret-long-enough-for-tests"),
        })}`,
      });
    const expired = await request(app)
      .get("/api/auth/me")
      .set({
        Authorization: `Bearer ${await createToken(recruiterId, { expiresIn: "-1s" })}`,
      });
    const unknownUser = await request(app)
      .get("/api/auth/me")
      .set({ Authorization: `Bearer ${await createToken("deleted-user")}` });

    for (const response of [missing, invalid, wrongSignature, expired, unknownUser]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe("UNAUTHENTICATED");
    }
  });

  it("allows viewers to read but not write recruitment data", async () => {
    const email = `${randomUUID()}@example.com`;
    registeredEmails.push(email);
    const registration = await request(app)
      .post("/api/auth/register")
      .send({ name: "Viewer", email, password: "viewer-password-123" });
    const token = registration.body.data.accessToken;

    const listJobs = await request(app)
      .get("/api/jobs")
      .set({ Authorization: `Bearer ${token}` });
    const createJob = await request(app)
      .post("/api/jobs")
      .set({ Authorization: `Bearer ${token}` })
      .send({ title: "Not allowed", department: "Engineering" });

    expect(listJobs.status).toBe(200);
    expect(createJob.status).toBe(403);
    expect(createJob.body.error.code).toBe("FORBIDDEN");
  });

  it("uses the verified user rather than body-supplied actor IDs for stage history", async () => {
    const candidate = await prisma.candidate.create({
      data: {
        name: "Auth test candidate",
        email: `${randomUUID()}@auth-test.example.com`,
      },
    });
    const job = await prisma.job.create({
      data: { title: "Auth test job", department: "Testing", status: JobStatus.OPEN },
    });
    const application = await prisma.application.create({
      data: { candidateId: candidate.id, jobId: job.id, currentStage: HiringStage.APPLIED },
    });

    const response = await request(app)
      .patch(`/api/applications/${application.id}/stage`)
      .set({ Authorization: `Bearer ${recruiterToken}` })
      .send({
        newStage: HiringStage.SCREENING,
        changedById: "forged-user-id",
        userId: "forged-user-id",
      });

    expect(response.status).toBe(200);
    expect(response.body.data.stageHistory[0].changedById).toBe(recruiterId);
  });
});
