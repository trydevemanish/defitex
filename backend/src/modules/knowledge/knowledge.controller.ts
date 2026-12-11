import type { Request, Response } from "express";
import * as knowledge from "./knowledge.service.js";
import { knowledgeSearchSchema } from "./knowledge.validation.js";

export async function searchKnowledge(req: Request, res: Response) {
  const { question } = knowledgeSearchSchema.parse(req.body);
  res.json({ data: await knowledge.searchKnowledge(question) });
}
