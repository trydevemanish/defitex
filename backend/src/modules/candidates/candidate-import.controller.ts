import type { Request, Response } from "express";
import { HttpError } from "../../common/http-error.js";
import { importCandidatesFromCsv } from "./candidate-import.service.js";

export async function importCandidates(req: Request, res: Response) {
  if (!req.file) {
    throw new HttpError(400, "FILE_REQUIRED", "Attach a CSV file in the 'file' field");
  }

  const summary = await importCandidatesFromCsv(req.file.buffer);
  res.status(200).json({ data: summary });
}
