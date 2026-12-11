import { HttpError } from "../../common/http-error.js";

export function isPolicyRagEnabled(): boolean {
  return process.env.POLICY_DOCUMENTS_ENABLED === "true";
}

export function assertPolicyRagEnabled(): void {
  if (!isPolicyRagEnabled()) {
    throw new HttpError(
      503,
      "POLICY_RAG_DISABLED",
      "Company policy document search is disabled; the assistant can answer questions about live recruitment records.",
    );
  }
}
