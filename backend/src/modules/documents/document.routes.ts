import { Router } from "express";
import { UserRole } from "@prisma/client";
import { requireAuth, requireRoles } from "../../middleware/auth.js";
import { documentUpload } from "../../middleware/document-upload.js";
import * as controller from "./document.controller.js";

export const documentRouter = Router();

documentRouter.use(requireAuth, requireRoles(UserRole.ADMIN, UserRole.RECRUITER));
documentRouter.post("/upload", documentUpload.single("file"), controller.uploadDocument);
documentRouter.get("/", controller.listDocuments);
documentRouter.get("/:id", controller.getDocument);
documentRouter.delete("/:id", controller.deleteDocument);
