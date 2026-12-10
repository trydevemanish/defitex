import type { Request, Response } from "express";
import { parseResourceId } from "../../common/resource-id.js";
import { createJobSchema, jobListQuerySchema, updateJobSchema } from "./job.validation.js";
import * as jobs from "./job.service.js";

export async function createJob(req: Request, res: Response) {
  const input = createJobSchema.parse(req.body);
  res.status(201).json({ data: await jobs.createJob(input) });
}

export async function listJobs(req: Request, res: Response) {
  const { status } = jobListQuerySchema.parse(req.query);
  res.json({ data: await jobs.listJobs(status) });
}

export async function getJob(req: Request<{ id: string }>, res: Response) {
  res.json({ data: await jobs.getJob(parseResourceId(req.params.id)) });
}

export async function updateJob(req: Request<{ id: string }>, res: Response) {
  const input = updateJobSchema.parse(req.body);
  res.json({ data: await jobs.updateJob(parseResourceId(req.params.id), input) });
}

export async function deleteJob(req: Request<{ id: string }>, res: Response) {
  await jobs.deleteJob(parseResourceId(req.params.id));
  res.status(204).end();
}
