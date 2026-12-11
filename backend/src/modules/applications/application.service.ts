import { HiringStage, Prisma } from "@prisma/client";
import { HttpError } from "../../common/http-error.js";
import { paginationResult } from "../../common/pagination.js";
import { prisma } from "../../db/prisma.js";
import type {
  CreateApplicationInput,
  UpdateApplicationInput,
  UpdateApplicationStageInput,
} from "./application.validation.js";

const applicationRelations = {
  candidate: true,
  job: true,
  stageHistory: { orderBy: { createdAt: "asc" as const } },
};

const validTransitions: Record<HiringStage, readonly HiringStage[]> = {
  [HiringStage.APPLIED]: [HiringStage.SCREENING, HiringStage.REJECTED, HiringStage.WITHDRAWN],
  [HiringStage.SCREENING]: [HiringStage.INTERVIEW, HiringStage.REJECTED, HiringStage.WITHDRAWN],
  [HiringStage.INTERVIEW]: [HiringStage.OFFER, HiringStage.REJECTED, HiringStage.WITHDRAWN],
  [HiringStage.OFFER]: [HiringStage.HIRED, HiringStage.REJECTED, HiringStage.WITHDRAWN],
  [HiringStage.HIRED]: [],
  [HiringStage.REJECTED]: [],
  [HiringStage.WITHDRAWN]: [],
};

export function canTransitionApplicationStage(
  currentStage: HiringStage,
  newStage: HiringStage,
): boolean {
  return validTransitions[currentStage].includes(newStage);
}

export async function createApplication(input: CreateApplicationInput, userId: string) {
  const [candidate, job] = await Promise.all([
    prisma.candidate.findUnique({ where: { id: input.candidateId }, select: { id: true } }),
    prisma.job.findUnique({ where: { id: input.jobId }, select: { id: true } }),
  ]);
  if (!candidate) throw new HttpError(404, "CANDIDATE_NOT_FOUND", "Candidate not found");
  if (!job) throw new HttpError(404, "JOB_NOT_FOUND", "Job not found");

  return prisma.$transaction(async (transaction) => {
    const application = await transaction.application.create({
      data: { candidateId: input.candidateId, jobId: input.jobId },
    });
    await transaction.applicationStageHistory.create({
      data: {
        applicationId: application.id,
        previousStage: null,
        newStage: HiringStage.APPLIED,
        changedById: userId,
        note: input.note ?? null,
      },
    });
    return transaction.application.findUniqueOrThrow({
      where: { id: application.id },
      include: applicationRelations,
    });
  });
}

export async function listApplications(
  page: number,
  limit: number,
  filters: { jobId?: string; stage?: HiringStage },
) {
  const where: Prisma.ApplicationWhereInput = {
    ...(filters.jobId ? { jobId: filters.jobId } : {}),
    ...(filters.stage ? { currentStage: filters.stage } : {}),
  };
  const [data, total] = await prisma.$transaction([
    prisma.application.findMany({
      where,
      include: { candidate: true, job: true },
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { appliedAt: "desc" },
    }),
    prisma.application.count({ where }),
  ]);
  return { data, pagination: paginationResult(page, limit, total) };
}

export async function getApplication(id: string) {
  const application = await prisma.application.findUnique({
    where: { id },
    include: applicationRelations,
  });
  if (!application) throw new HttpError(404, "NOT_FOUND", "Application not found");
  return application;
}

export async function updateApplication(id: string, input: UpdateApplicationInput) {
  const current = await prisma.application.findUnique({ where: { id }, select: { id: true } });
  if (!current) throw new HttpError(404, "NOT_FOUND", "Application not found");

  if (input.candidateId) {
    const candidate = await prisma.candidate.findUnique({
      where: { id: input.candidateId },
      select: { id: true },
    });
    if (!candidate) throw new HttpError(404, "CANDIDATE_NOT_FOUND", "Candidate not found");
  }
  if (input.jobId) {
    const job = await prisma.job.findUnique({
      where: { id: input.jobId },
      select: { id: true },
    });
    if (!job) throw new HttpError(404, "JOB_NOT_FOUND", "Job not found");
  }

  try {
    return await prisma.application.update({
      where: { id },
      data: input,
      include: applicationRelations,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HttpError(404, "NOT_FOUND", "Application not found");
    }
    throw error;
  }
}

export async function updateApplicationStageInTransaction(
  transaction: Prisma.TransactionClient,
  id: string,
  input: UpdateApplicationStageInput,
  userId: string,
) {
  const application = await transaction.application.findUnique({
    where: { id },
    select: { id: true, currentStage: true },
  });
  if (!application) throw new HttpError(404, "NOT_FOUND", "Application not found");

  if (!canTransitionApplicationStage(application.currentStage, input.newStage)) {
    throw new HttpError(
      400,
      "INVALID_STAGE_TRANSITION",
      `Cannot move an application from ${application.currentStage} to ${input.newStage}`,
    );
  }

  const updated = await transaction.application.updateMany({
    where: { id, currentStage: application.currentStage },
    data: { currentStage: input.newStage },
  });
  if (updated.count !== 1) {
    throw new HttpError(409, "STAGE_CHANGED", "The application stage changed concurrently");
  }

  await transaction.applicationStageHistory.create({
    data: {
      applicationId: id,
      previousStage: application.currentStage,
      newStage: input.newStage,
      changedById: userId,
      note: input.note ?? null,
    },
  });

  return transaction.application.findUniqueOrThrow({
    where: { id },
    include: applicationRelations,
  });
}

export async function updateApplicationStage(
  id: string,
  input: UpdateApplicationStageInput,
  userId: string,
) {
  return prisma.$transaction((transaction) =>
    updateApplicationStageInTransaction(transaction, id, input, userId),
  );
}
