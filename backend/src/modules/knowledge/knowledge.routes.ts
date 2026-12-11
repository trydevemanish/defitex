import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import * as controller from "./knowledge.controller.js";

export const knowledgeRouter = Router();

knowledgeRouter.post(
  "/search",
  requireAuth,
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  controller.searchKnowledge,
);
