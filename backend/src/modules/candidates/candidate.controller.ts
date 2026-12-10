import type { Request, Response } from "express";
import { parseResourceId } from "../../common/resource-id.js";
import {
  candidateListQuerySchema,
  createCandidateSchema,
  updateCandidateSchema,
} from "./candidate.validation.js";
import * as candidates from "./candidate.service.js";

export async function createCandidate(req: Request, res: Response) {
  const input = createCandidateSchema.parse(req.body);
  res.status(201).json({ data: await candidates.createCandidate(input) });
}

export async function listCandidates(req: Request, res: Response) {
  const { page, limit, q } = candidateListQuerySchema.parse(req.query);
  res.json({ ...(await candidates.listCandidates(page, limit, q)) });
}

export async function getCandidate(req: Request<{ id: string }>, res: Response) {
  res.json({ data: await candidates.getCandidate(parseResourceId(req.params.id)) });
}

export async function updateCandidate(req: Request<{ id: string }>, res: Response) {
  const input = updateCandidateSchema.parse(req.body);
  res.json({
    data: await candidates.updateCandidate(parseResourceId(req.params.id), input),
  });
}

export async function deleteCandidate(req: Request<{ id: string }>, res: Response) {
  await candidates.deleteCandidate(parseResourceId(req.params.id));
  res.status(204).end();
}
