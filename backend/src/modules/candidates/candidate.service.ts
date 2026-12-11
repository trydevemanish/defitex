import { Prisma } from "@prisma/client";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../common/http-error.js";
import { paginationResult } from "../../common/pagination.js";
import type { CreateCandidateInput, UpdateCandidateInput } from "./candidate.validation.js";

type CandidateFields = {
  name?: string;
  email?: string;
  phone?: string | null;
  skills?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  experience?: number | null;
  currentCompany?: string | null;
  noticePeriodDays?: number | null;
  availabilityDate?: Date | null;
};

function normalizeCandidateInput(
  input: CreateCandidateInput | UpdateCandidateInput,
): CandidateFields {
  return {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.email === undefined ? {} : { email: input.email }),
    ...(input.phone === undefined ? {} : { phone: input.phone }),
    ...(input.skills === undefined
      ? {}
      : { skills: input.skills === null ? Prisma.DbNull : input.skills }),
    ...(input.experience === undefined ? {} : { experience: input.experience }),
    ...(input.currentCompany === undefined ? {} : { currentCompany: input.currentCompany }),
    ...(input.noticePeriodDays === undefined
      ? {}
      : { noticePeriodDays: input.noticePeriodDays }),
    ...(input.availabilityDate === undefined
      ? {}
      : {
          availabilityDate:
            input.availabilityDate === null ? null : new Date(input.availabilityDate),
        }),
  };
}

export async function createCandidate(input: CreateCandidateInput) {
  return prisma.candidate.create({
    data: {
      name: input.name,
      email: input.email,
      ...normalizeCandidateInput(input),
    },
  });
}

export async function listCandidates(page: number, limit: number, query?: string) {
  const where = query
    ? {
        OR: [
          { name: { contains: query } },
          { email: { contains: query } },
          { currentCompany: { contains: query } },
        ],
      }
    : undefined;

  const [data, total] = await prisma.$transaction([
    prisma.candidate.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: "desc" },
    }),
    prisma.candidate.count({ where }),
  ]);

  return { data, pagination: paginationResult(page, limit, total) };
}

export async function getCandidate(id: string) {
  const candidate = await prisma.candidate.findUnique({
    where: { id },
    include: {
      applications: {
        include: { job: true },
        orderBy: { appliedAt: "desc" },
      },
    },
  });
  if (!candidate) throw new HttpError(404, "NOT_FOUND", "Candidate not found");
  return candidate;
}

export async function updateCandidateInTransaction(
  transaction: Prisma.TransactionClient,
  id: string,
  input: UpdateCandidateInput,
) {
  try {
    return await transaction.candidate.update({
      where: { id },
      data: normalizeCandidateInput(input),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HttpError(404, "NOT_FOUND", "Candidate not found");
    }
    throw error;
  }
}

export async function updateCandidate(id: string, input: UpdateCandidateInput) {
  return updateCandidateInTransaction(prisma, id, input);
}

export async function deleteCandidate(id: string) {
  try {
    await prisma.candidate.delete({ where: { id } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HttpError(404, "NOT_FOUND", "Candidate not found");
    }
    throw error;
  }
}
