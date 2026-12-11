import Groq from "groq-sdk";
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "groq-sdk/resources/chat/completions";
import { HttpError } from "../../common/http-error.js";

const requestTimeoutMs = 30_000;

function getErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error)) return undefined;
  return typeof error.status === "number" ? error.status : undefined;
}

export async function createAssistantCompletion(
  messages: ChatCompletionMessageParam[],
  tools: ChatCompletionTool[],
) {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new HttpError(503, "LLM_NOT_CONFIGURED", "The assistant provider is not configured");
  }

  const model = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
  const client = new Groq({
    apiKey,
    maxRetries: 0,
    timeout: requestTimeoutMs,
  });

  try {
    return await client.chat.completions.create({
      model,
      messages,
      tools,
      tool_choice: "auto",
      parallel_tool_calls: false,
      temperature: 0.1,
      max_tokens: 1200,
    });
  } catch (error) {
    const status = getErrorStatus(error);
    const name = error instanceof Error ? error.name : "UnknownError";
    if (name === "APIConnectionTimeoutError" || name === "TimeoutError" || status === 408 || status === 504) {
      throw new HttpError(504, "LLM_TIMEOUT", "The assistant provider timed out");
    }
    if (status === 429) {
      throw new HttpError(503, "LLM_RATE_LIMITED", "The assistant provider is temporarily rate-limited");
    }

    console.error("Groq chat completion failed", { errorName: name, status });
    throw new HttpError(502, "LLM_PROVIDER_ERROR", "The assistant provider request failed");
  }
}
