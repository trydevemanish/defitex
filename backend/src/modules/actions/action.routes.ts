import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import * as controller from "./action.controller.js";

export const actionRouter = Router();

actionRouter.use(requireAuth, requireRoles(UserRole.ADMIN, UserRole.RECRUITER));
actionRouter.get("/pending", controller.listPending);
actionRouter.post("/:id/approve", controller.approve);
actionRouter.post("/:id/reject", controller.reject);
