import { randomUUID } from "node:crypto";
import { UserRole } from "@prisma/client";
import { SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const secret = new TextEncoder().encode(process.env.JWT_SECRET);
let recruiterId: string;
let recruiterToken: string;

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

function uploadCsv(csv: string) {
  return request(app)
    .post("/api/candidates/import")
    .set({ Authorization: `Bearer ${recruiterToken}` })
    .attach("file", Buffer.from(csv), {
      filename: "candidates.csv",
      contentType: "text/csv",
    });
}

beforeAll(async () => {
  const recruiter = await prisma.user.create({
    data: {
      name: "CSV Recruiter",
      email: `${randomUUID()}@example.com`,
      passwordHash: "test-only",
      role: UserRole.RECRUITER,
    },
  });
  recruiterId = recruiter.id;
  recruiterToken = await createToken(recruiter.id);
});

beforeEach(async () => {
  await prisma.application.deleteMany();
  await prisma.candidate.deleteMany();
});

afterAll(async () => {
  await prisma.application.deleteMany();
  await prisma.candidate.deleteMany();
  await prisma.user.delete({ where: { id: recruiterId } });
  await prisma.$disconnect();
});

describe("POST /api/candidates/import", () => {
  it("normalizes candidate fields and imports valid rows", async () => {
    const response = await uploadCsv(
      [
        "Candidate Name,Email Address,Phone Number,Experience Years,Notice Period Days,Current Company",
        '"  Sam Applicant  "," SAM@EXAMPLE.COM ","+1 (555) 019-1234","4.5","30"," Example Corp "',
      ].join("\n"),
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      totalRows: 1,
      successfullyImported: 1,
      skippedDuplicates: 0,
      failedRows: 0,
      validationErrors: [],
    });

    const candidate = await prisma.candidate.findUniqueOrThrow({
      where: { email: "sam@example.com" },
    });
    expect(candidate).toMatchObject({
      name: "Sam Applicant",
      phone: "+15550191234",
      experience: 4.5,
      noticePeriodDays: 30,
      currentCompany: "Example Corp",
    });
  });

  it("reports invalid required fields, invalid numbers, and malformed column counts", async () => {
    const response = await uploadCsv(
      [
        "name,email,phone,experience",
        ",missing-name@example.com",
        "Bad Number,bad-number@example.com,,not-a-number",
      ].join("\n"),
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      totalRows: 2,
      successfullyImported: 0,
      skippedDuplicates: 0,
      failedRows: 2,
    });
    expect(response.body.data.validationErrors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 2, field: "row" }),
        expect.objectContaining({ row: 3, field: "experience" }),
      ]),
    );
    expect(await prisma.candidate.count()).toBe(0);
  });

  it("detects database and within-file duplicates without dropping other rows", async () => {
    await prisma.candidate.create({
      data: { name: "Existing", email: "EXISTING@example.com" },
    });
    const response = await uploadCsv(
      [
        "full_name,email",
        "Existing Duplicate,existing@example.com",
        "New Candidate,new@example.com",
        "Duplicate In File,NEW@example.com",
      ].join("\n"),
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      totalRows: 3,
      successfullyImported: 1,
      skippedDuplicates: 2,
      failedRows: 0,
    });
    expect(response.body.data.duplicateDetails).toEqual([
      { row: 2, email: "existing@example.com", source: "database" },
      { row: 4, email: "new@example.com", source: "csv" },
    ]);
    expect(await prisma.candidate.count()).toBe(2);
  });

  it("returns a partial-success summary for a CSV containing valid and invalid rows", async () => {
    const response = await uploadCsv(
      [
        "candidate_name,email_address,experience_years",
        "Valid One,one@example.com,2",
        "Invalid Experience,two@example.com,two years",
        "Valid Three,three@example.com,3.5",
      ].join("\n"),
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      totalRows: 3,
      successfullyImported: 2,
      skippedDuplicates: 0,
      failedRows: 1,
    });
    expect(response.body.data.validationErrors).toEqual([
      expect.objectContaining({ row: 3, field: "experience" }),
    ]);
    expect(await prisma.candidate.count()).toBe(2);
  });

  it("rejects a CSV without required headers and rejects missing files", async () => {
    const invalidHeaders = await uploadCsv("phone_number,experience\n555-0100,2");
    expect(invalidHeaders.status).toBe(400);
    expect(invalidHeaders.body.error.code).toBe("INVALID_CSV_HEADERS");

    const missingFile = await request(app)
      .post("/api/candidates/import")
      .set({ Authorization: `Bearer ${recruiterToken}` });
    expect(missingFile.status).toBe(400);
    expect(missingFile.body.error.code).toBe("FILE_REQUIRED");
  });

  it("rejects malformed CSV syntax instead of silently omitting rows", async () => {
    const response = await uploadCsv('name,email\n"Unclosed,broken@example.com');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_CSV");
    expect(await prisma.candidate.count()).toBe(0);
  });
});
