import { HiringStage } from "@prisma/client";
import { z } from "zod";
import { paginationSchema } from "../../common/pagination.js";

export const createApplicationSchema = z.object({
  candidateId: z.string().min(1),
  jobId: z.string().min(1),
  note: z.string().trim().max(2000).nullable().optional(),
});

export const updateApplicationSchema = z
  .object({
    candidateId: z.string().min(1).optional(),
    jobId: z.string().min(1).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided",
  });

export const updateApplicationStageSchema = z.object({
  newStage: z.nativeEnum(HiringStage),
  note: z.string().trim().max(2000).nullable().optional(),
});

export const applicationListQuerySchema = paginationSchema.extend({
  jobId: z.string().min(1).optional(),
  stage: z.nativeEnum(HiringStage).optional(),
});

export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;
export type UpdateApplicationInput = z.infer<typeof updateApplicationSchema>;
export type UpdateApplicationStageInput = z.infer<typeof updateApplicationStageSchema>;
