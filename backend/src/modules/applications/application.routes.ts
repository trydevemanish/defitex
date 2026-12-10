import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import * as controller from "./application.controller.js";

export const applicationRouter = Router();

applicationRouter.use(requireAuth);
applicationRouter.get("/", controller.listApplications);
applicationRouter.post(
  "/",
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  controller.createApplication,
);
applicationRouter.get("/:id", controller.getApplication);
applicationRouter.patch(
  "/:id",
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  controller.updateApplication,
);
applicationRouter.patch(
  "/:id/stage",
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  controller.updateApplicationStage,
);
