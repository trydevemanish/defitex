import { Prisma, type JobStatus } from "@prisma/client";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../common/http-error.js";
import type { CreateJobInput, UpdateJobInput } from "./job.validation.js";

export async function createJob(input: CreateJobInput) {
  return prisma.job.create({ data: input });
}

export async function listJobs(status?: JobStatus) {
  return prisma.job.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
  });
}

export async function getJob(id: string) {
  const job = await prisma.job.findUnique({
    where: { id },
    include: { _count: { select: { applications: true } } },
  });
  if (!job) throw new HttpError(404, "NOT_FOUND", "Job not found");
  return job;
}

export async function updateJobInTransaction(
  transaction: Prisma.TransactionClient,
  id: string,
  input: UpdateJobInput,
) {
  try {
    return await transaction.job.update({ where: { id }, data: input });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HttpError(404, "NOT_FOUND", "Job not found");
    }
    throw error;
  }
}

export async function updateJob(id: string, input: UpdateJobInput) {
  return updateJobInTransaction(prisma, id, input);
}

export async function deleteJob(id: string) {
  try {
    await prisma.job.delete({ where: { id } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new HttpError(404, "NOT_FOUND", "Job not found");
    }
    throw error;
  }
}
