import type { Request, Response } from "express";
import { HttpError } from "../../common/http-error.js";
import * as auth from "./auth.service.js";
import { loginSchema, registerSchema } from "./auth.validation.js";

export async function register(req: Request, res: Response) {
  const input = registerSchema.parse(req.body);
  const result = await auth.register(input);
  res.status(201).json({ data: result });
}

export async function login(req: Request, res: Response) {
  const input = loginSchema.parse(req.body);
  const result = await auth.login(input);
  res.status(200).json({ data: result });
}

export async function me(req: Request, res: Response) {
  if (!req.user) {
    throw new HttpError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  res.json({ data: await auth.getCurrentUser(req.user.id) });
}
