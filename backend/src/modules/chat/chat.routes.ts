import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { chat } from "./chat.controller.js";

export const chatRouter = Router();

chatRouter.post(
  "/",
  requireAuth,
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  chat,
);
