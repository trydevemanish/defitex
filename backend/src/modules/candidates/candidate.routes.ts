import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { candidateCsvUpload } from "../../middleware/csv-upload.js";
import { importCandidates } from "./candidate-import.controller.js";
import * as controller from "./candidate.controller.js";

export const candidateRouter = Router();

candidateRouter.use(requireAuth);
candidateRouter.get("/", controller.listCandidates);
candidateRouter.post(
  "/import",
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  candidateCsvUpload.single("file"),
  importCandidates,
);
candidateRouter.post(
  "/",
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  controller.createCandidate,
);
candidateRouter.get("/:id", controller.getCandidate);
candidateRouter.patch(
  "/:id",
  requireRoles(UserRole.ADMIN, UserRole.RECRUITER),
  controller.updateCandidate,
);
candidateRouter.delete("/:id", requireRoles(UserRole.ADMIN), controller.deleteCandidate);
