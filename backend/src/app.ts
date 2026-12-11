import express from "express";
import { errorHandler } from "./common/error-handler.js";
import { HttpError } from "./common/http-error.js";
import { applicationRouter } from "./modules/applications/application.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { candidateRouter } from "./modules/candidates/candidate.routes.js";
import { documentRouter } from "./modules/documents/document.routes.js";
import { jobRouter } from "./modules/jobs/job.routes.js";
import { knowledgeRouter } from "./modules/knowledge/knowledge.routes.js";
import { chatRouter } from "./modules/chat/chat.routes.js";
import { actionRouter } from "./modules/actions/action.routes.js";

export const app = express();

app.use(express.json({ limit: "1mb" }));
app.use("/api/auth", authRouter);
app.use("/api/jobs", jobRouter);
app.use("/api/candidates", candidateRouter);
app.use("/api/applications", applicationRouter);
app.use("/api/documents", documentRouter);
app.use("/api/knowledge", knowledgeRouter);
app.use("/api/chat", chatRouter);
app.use("/api/actions", actionRouter);
app.use((_req, _res, next) => {
  next(new HttpError(404, "NOT_FOUND", "Route not found"));
});
app.use(errorHandler);
