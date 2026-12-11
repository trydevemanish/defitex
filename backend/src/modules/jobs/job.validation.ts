import { JobStatus } from "@prisma/client";
import { z } from "zod";

const nullableText = z.string().trim().nullable().optional();

export const createJobSchema = z.object({
  title: z.string().trim().min(1).max(200),
  department: z.string().trim().min(1).max(120),
  location: nullableText,
  description: nullableText,
  status: z.nativeEnum(JobStatus).optional(),
});

export const updateJobSchema = createJobSchema.partial().strict().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one field must be provided" },
);

export const jobListQuerySchema = z.object({
  status: z.nativeEnum(JobStatus).optional(),
});

export type CreateJobInput = z.infer<typeof createJobSchema>;
export type UpdateJobInput = z.infer<typeof updateJobSchema>;
