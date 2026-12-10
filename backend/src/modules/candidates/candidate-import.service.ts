import { Prisma } from "@prisma/client";
import { HttpError } from "../../common/http-error.js";
import { prisma } from "../../db/prisma.js";
import type {
  CandidateImportError,
  ValidCandidateCsvRow,
} from "./candidate-import.validation.js";
import { parseCandidateCsv } from "./candidate-import.validation.js";

const maxRows = 5000;
const batchSize = 250;

type DuplicateCandidateRow = {
  row: number;
  email: string;
  source: "csv" | "database";
};

async function findExistingEmails(emails: string[]): Promise<Set<string>> {
  const existingEmails = new Set<string>();

  for (let offset = 0; offset < emails.length; offset += batchSize) {
    const batch = emails.slice(offset, offset + batchSize);
    const existing = await prisma.$queryRaw<Array<{ email: string }>>`
      SELECT "email"
      FROM "Candidate"
      WHERE lower("email") IN (${Prisma.join(batch)})
    `;
    for (const candidate of existing) {
      existingEmails.add(candidate.email.toLowerCase());
    }
  }

  return existingEmails;
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += size) {
    result.push(items.slice(offset, offset + size));
  }
  return result;
}

export async function importCandidatesFromCsv(buffer: Buffer) {
  const parsed = parseCandidateCsv(buffer);
  if (parsed.totalRows > maxRows) {
    throw new HttpError(
      413,
      "TOO_MANY_ROWS",
      `CSV files may contain at most ${maxRows} data rows`,
    );
  }

  const errors: CandidateImportError[] = [...parsed.errors];
  const duplicateRows: DuplicateCandidateRow[] = [];
  const failedRowNumbers = new Set(errors.map(({ row }) => row));
  const seenEmails = new Set<string>();
  const uniqueRows: ValidCandidateCsvRow[] = [];

  for (const row of parsed.validRows) {
    const email = row.candidate.email.toLowerCase();
    if (seenEmails.has(email)) {
      duplicateRows.push({ row: row.row, email, source: "csv" });
      continue;
    }
    seenEmails.add(email);
    uniqueRows.push(row);
  }

  const existingEmails = await findExistingEmails(
    uniqueRows.map(({ candidate }) => candidate.email.toLowerCase()),
  );
  const rowsToCreate: ValidCandidateCsvRow[] = [];

  for (const row of uniqueRows) {
    const email = row.candidate.email.toLowerCase();
    if (existingEmails.has(email)) {
      duplicateRows.push({ row: row.row, email, source: "database" });
    } else {
      rowsToCreate.push(row);
    }
  }

  let successfullyImported = 0;
  for (const batch of chunks(rowsToCreate, batchSize)) {
    const batchErrors: CandidateImportError[] = [];
    const batchDuplicates: DuplicateCandidateRow[] = [];
    let batchImported = 0;

    await prisma.$transaction(async (transaction) => {
      for (const row of batch) {
        try {
          await transaction.candidate.create({
            data: {
              ...row.candidate,
              skills: row.candidate.skills === null ? Prisma.DbNull : row.candidate.skills,
            },
          });
          batchImported += 1;
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            batchDuplicates.push({
              row: row.row,
              email: row.candidate.email,
              source: "database",
            });
            continue;
          }

          if (error instanceof Prisma.PrismaClientKnownRequestError) {
            batchErrors.push({
              row: row.row,
              field: "database",
              message: "The database rejected this candidate row",
            });
            console.error("Candidate CSV row rejected by database", {
              row: row.row,
              code: error.code,
            });
            continue;
          }

          throw error;
        }
      }
    });

    successfullyImported += batchImported;
    duplicateRows.push(...batchDuplicates);
    errors.push(...batchErrors);
    for (const { row } of batchErrors) failedRowNumbers.add(row);
  }

  duplicateRows.sort((left, right) => left.row - right.row);

  return {
    totalRows: parsed.totalRows,
    successfullyImported,
    skippedDuplicates: duplicateRows.length,
    failedRows: failedRowNumbers.size,
    duplicateDetails: duplicateRows,
    validationErrors: errors,
  };
}
