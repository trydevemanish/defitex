import type { Request, Response } from "express";
import { HttpError } from "../../common/http-error.js";
import { parseResourceId } from "../../common/resource-id.js";
import {
  applicationListQuerySchema,
  createApplicationSchema,
  updateApplicationSchema,
  updateApplicationStageSchema,
} from "./application.validation.js";
import * as applications from "./application.service.js";

function authenticatedUserId(req: Request): string {
  if (!req.user) throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required");
  return req.user.id;
}

export async function createApplication(req: Request, res: Response) {
  const input = createApplicationSchema.parse(req.body);
  res.status(201).json({
    data: await applications.createApplication(input, authenticatedUserId(req)),
  });
}

export async function listApplications(req: Request, res: Response) {
  const { page, limit, jobId, stage } = applicationListQuerySchema.parse(req.query);
  res.json({
    ...(await applications.listApplications(page, limit, { jobId, stage })),
  });
}

export async function getApplication(req: Request<{ id: string }>, res: Response) {
  res.json({ data: await applications.getApplication(parseResourceId(req.params.id)) });
}

export async function updateApplication(req: Request<{ id: string }>, res: Response) {
  const input = updateApplicationSchema.parse(req.body);
  res.json({
    data: await applications.updateApplication(parseResourceId(req.params.id), input),
  });
}

export async function updateApplicationStage(req: Request<{ id: string }>, res: Response) {
  const input = updateApplicationStageSchema.parse(req.body);
  res.json({
    data: await applications.updateApplicationStage(
      parseResourceId(req.params.id),
      input,
      authenticatedUserId(req),
    ),
  });
}
