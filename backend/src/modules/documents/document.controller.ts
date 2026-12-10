import type { Request, Response } from "express";
import { HttpError } from "../../common/http-error.js";
import { parseResourceId } from "../../common/resource-id.js";
import * as documents from "./document.service.js";

function authenticatedUserId(req: Request): string {
  if (!req.user) throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required");
  return req.user.id;
}

export async function uploadDocument(req: Request, res: Response) {
  if (!req.file) {
    throw new HttpError(400, "FILE_REQUIRED", "Attach a document in the 'file' field");
  }

  const document = await documents.uploadDocument(req.file, authenticatedUserId(req));
  res.status(201).json({ data: document });
}

export async function listDocuments(_req: Request, res: Response) {
  res.json({ data: await documents.listDocuments() });
}

export async function getDocument(req: Request<{ id: string }>, res: Response) {
  res.json({ data: await documents.getDocument(parseResourceId(req.params.id)) });
}

export async function deleteDocument(req: Request<{ id: string }>, res: Response) {
  res.json({ data: await documents.deleteDocument(parseResourceId(req.params.id)) });
}
