import type { Request, Response } from "express";
import { HttpError } from "../../common/http-error.js";
import { runAssistant } from "./chat.service.js";
import { chatRequestSchema } from "./chat.validation.js";

export async function chat(req: Request, res: Response) {
  if (!req.user) {
    throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required");
  }

  const { message } = chatRequestSchema.parse(req.body);
  res.json({ data: await runAssistant(message, req.user) });
}
