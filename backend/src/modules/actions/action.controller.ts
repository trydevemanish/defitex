import type { Request, Response } from "express";
import { HttpError } from "../../common/http-error.js";
import {
  approveActionProposal,
  listPendingActionProposals,
  rejectActionProposal,
} from "./action.service.js";
import { actionIdSchema } from "./action.validation.js";

function getActor(req: Request) {
  if (!req.user) throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required");
  return req.user;
}

export async function listPending(_req: Request, res: Response) {
  const actor = getActor(_req);
  res.json({ data: await listPendingActionProposals(actor) });
}

export async function approve(req: Request, res: Response) {
  const actor = getActor(req);
  const id = actionIdSchema.parse(req.params.id);
  res.json({ data: await approveActionProposal(id, actor) });
}

export async function reject(req: Request, res: Response) {
  const actor = getActor(req);
  const id = actionIdSchema.parse(req.params.id);
  res.json({ data: await rejectActionProposal(id, actor) });
}
