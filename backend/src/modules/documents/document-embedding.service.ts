import OpenAI from "openai";
import { HttpError } from "../../common/http-error.js";

const batchSize = 64;

type ProviderErrorDetails = {
  errorName: string;
  status?: number;
  code?: string;
  type?: string;
  requestId?: string;
};

function getProviderErrorDetails(error: unknown): ProviderErrorDetails {
  const details: ProviderErrorDetails = {
    errorName: error instanceof Error ? error.name : "UnknownError",
  };
  if (typeof error !== "object" || error === null) return details;

  if ("status" in error && typeof error.status === "number") details.status = error.status;
  if ("code" in error && typeof error.code === "string") details.code = error.code;
  if ("type" in error && typeof error.type === "string") details.type = error.type;
  if ("requestID" in error && typeof error.requestID === "string") {
    details.requestId = error.requestID;
  }
  return details;
}

function getProviderErrorMessage(status: number | undefined, errorName: string): string {
  if (status === 401) {
    return "The embedding provider rejected its credentials. Check OPENAI_API_KEY.";
  }
  if (status === 403) {
    return "The embedding provider denied access. Check the API key permissions and account settings.";
  }
  if (status === 404) {
    return "The embedding model was not found. Check OPENAI_EMBEDDING_MODEL.";
  }
  if (status === 429) {
    return "The embedding provider rate limit or usage quota was reached. Check your OpenAI account.";
  }
  if (errorName.includes("Connection") || errorName.includes("Timeout")) {
    return "Could not connect to the embedding provider. Check the backend network connection.";
  }
  return "The embedding provider could not process the input.";
}

export function getEmbeddingModel(): string {
  return process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small";
}

function createEmbeddingClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new HttpError(
      503,
      "EMBEDDING_NOT_CONFIGURED",
      "Document embeddings are not configured",
    );
  }

  return new OpenAI({ apiKey });
}

export async function generateEmbeddings(
  texts: string[],
  model = getEmbeddingModel(),
): Promise<number[][]> {
  const client = createEmbeddingClient();
  const embeddings: number[][] = [];
  let dimensions: number | undefined;

  try {
    for (let offset = 0; offset < texts.length; offset += batchSize) {
      const input = texts.slice(offset, offset + batchSize);
      const response = await client.embeddings.create({ model, input });
      const batch = new Array<number[] | undefined>(input.length);

      for (const item of response.data) {
        if (
          !Number.isInteger(item.index) ||
          item.index < 0 ||
          item.index >= input.length ||
          batch[item.index] !== undefined ||
          item.embedding.length === 0 ||
          (dimensions !== undefined && dimensions !== item.embedding.length) ||
          item.embedding.some((value) => !Number.isFinite(value))
        ) {
          throw new Error("Embedding response contained invalid vectors");
        }
        dimensions ??= item.embedding.length;
        batch[item.index] = item.embedding;
      }

      for (const embedding of batch) {
        if (embedding === undefined) {
          throw new Error("Embedding response omitted one or more vectors");
        }
        embeddings.push(embedding);
      }
    }
  } catch (error) {
    const details = getProviderErrorDetails(error);
    console.error("Document embedding request failed", {
      model,
      ...details,
    });
    throw new HttpError(
      502,
      "EMBEDDING_FAILED",
      getProviderErrorMessage(details.status, details.errorName),
    );
  }

  return embeddings;
}
