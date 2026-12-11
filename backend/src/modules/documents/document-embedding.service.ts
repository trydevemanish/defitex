import OpenAI from "openai";
import { HttpError } from "../../common/http-error.js";

const batchSize = 64;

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
    console.error("Document embedding request failed", {
      model,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    throw new HttpError(
      502,
      "EMBEDDING_FAILED",
      "The embedding provider could not process the input",
    );
  }

  return embeddings;
}
