import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import * as controller from "./job.controller.js";

export const jobRouter = Router();

jobRouter.use(requireAuth);
jobRouter.get("/", controller.listJobs);
jobRouter.post("/", requireRoles(UserRole.ADMIN, UserRole.RECRUITER), controller.createJob);
jobRouter.get("/:id", controller.getJob);
jobRouter.patch("/:id", requireRoles(UserRole.ADMIN, UserRole.RECRUITER), controller.updateJob);
jobRouter.delete("/:id", requireRoles(UserRole.ADMIN), controller.deleteJob);
