import { z } from "zod";
import { paginationSchema } from "../../common/pagination.js";

const nullableText = z.string().trim().nullable().optional();

export const createCandidateSchema = z.object({
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  phone: nullableText,
  skills: z.array(z.string().trim().min(1).max(80)).nullable().optional(),
  experience: z.number().finite().min(0).nullable().optional(),
  currentCompany: nullableText,
  noticePeriodDays: z.number().int().min(0).nullable().optional(),
  availabilityDate: z.iso.datetime({ offset: true }).nullable().optional(),
});

export const updateCandidateSchema = createCandidateSchema.partial().strict().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one field must be provided" },
);

export const candidateListQuerySchema = paginationSchema.extend({
  q: z.string().trim().min(1).optional(),
});

export type CreateCandidateInput = z.infer<typeof createCandidateSchema>;
export type UpdateCandidateInput = z.infer<typeof updateCandidateSchema>;
