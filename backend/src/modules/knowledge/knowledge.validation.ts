import { z } from "zod";

export const knowledgeSearchSchema = z.object({
  question: z.string().trim().min(1).max(2000),
});

export type KnowledgeSearchInput = z.infer<typeof knowledgeSearchSchema>;
