import { HiringStage } from "@prisma/client";
import { z } from "zod";
import { updateCandidateSchema } from "../candidates/candidate.validation.js";
import { updateJobSchema } from "../jobs/job.validation.js";

const recordIdSchema = z.string().trim().min(1).max(64);

export const proposeApplicationStageSchema = z.object({
  applicationId: recordIdSchema,
  proposedStage: z.nativeEnum(HiringStage),
  note: z.string().trim().max(1000).optional(),
}).strict();

export const proposeCandidateUpdateSchema = z.object({
  candidateId: recordIdSchema,
  changes: updateCandidateSchema,
}).strict();

export const proposeJobUpdateSchema = z.object({
  jobId: recordIdSchema,
  changes: updateJobSchema,
}).strict();

export const actionIdSchema = recordIdSchema;

export type ProposeApplicationStageInput = z.infer<typeof proposeApplicationStageSchema>;
export type ProposeCandidateUpdateInput = z.infer<typeof proposeCandidateUpdateSchema>;
export type ProposeJobUpdateInput = z.infer<typeof proposeJobUpdateSchema>;
