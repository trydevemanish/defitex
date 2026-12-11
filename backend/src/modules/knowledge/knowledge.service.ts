import { DocumentStatus, Prisma } from "@prisma/client";
import { HttpError } from "../../common/http-error.js";
import { prisma } from "../../db/prisma.js";
import {
  generateEmbeddings,
  getEmbeddingModel,
} from "../documents/document-embedding.service.js";
import { assertPolicyRagEnabled } from "./policy-rag.config.js";

const defaultSimilarityThreshold = 0.35;
const maximumResults = 5;

export type KnowledgeSearchResult = {
  documentId: string;
  documentName: string;
  chunkId: string;
  pageNumber: number | null;
  similarity: number;
  text: string;
};

export type KnowledgeSearchResponse = {
  question: string;
  threshold: number;
  results: KnowledgeSearchResult[];
};

function getSimilarityThreshold(): number {
  const configured = process.env.RAG_SIMILARITY_THRESHOLD;
  if (configured === undefined) return defaultSimilarityThreshold;

  const threshold = Number(configured);
  if (
    configured.trim().length === 0 ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1
  ) {
    throw new HttpError(
      500,
      "RETRIEVAL_CONFIGURATION_ERROR",
      "RAG_SIMILARITY_THRESHOLD must be a number between 0 and 1",
    );
  }
  return threshold;
}

function readEmbedding(value: Prisma.JsonValue | null): number[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;

  const vector: number[] = [];
  for (const component of value) {
    if (typeof component !== "number" || !Number.isFinite(component)) return null;
    vector.push(component);
  }
  return vector;
}

function cosineSimilarity(left: number[], right: number[]): number | null {
  if (left.length === 0 || left.length !== right.length) return null;

  let dotProduct = 0;
  let leftMagnitudeSquared = 0;
  let rightMagnitudeSquared = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    if (leftValue === undefined || rightValue === undefined) return null;

    dotProduct += leftValue * rightValue;
    leftMagnitudeSquared += leftValue * leftValue;
    rightMagnitudeSquared += rightValue * rightValue;
  }

  if (leftMagnitudeSquared === 0 || rightMagnitudeSquared === 0) return null;
  const score = dotProduct / Math.sqrt(leftMagnitudeSquared * rightMagnitudeSquared);
  return Number.isFinite(score) ? Math.min(1, Math.max(-1, score)) : null;
}

export async function searchKnowledge(question: string): Promise<KnowledgeSearchResponse> {
  assertPolicyRagEnabled();
  const threshold = getSimilarityThreshold();
  const embeddingModel = getEmbeddingModel();
  const [queryEmbedding] = await generateEmbeddings([question], embeddingModel);
  if (!queryEmbedding) {
    throw new HttpError(502, "EMBEDDING_FAILED", "The question could not be embedded");
  }

  const chunks = await prisma.documentChunk.findMany({
    where: {
      document: {
        status: DocumentStatus.READY,
        embeddingModel,
      },
    },
    select: {
      id: true,
      documentId: true,
      content: true,
      pageNumber: true,
      embedding: true,
      document: { select: { originalName: true } },
    },
  });

  const results: KnowledgeSearchResult[] = [];
  let invalidEmbeddingCount = 0;
  let incompatibleDimensionCount = 0;

  for (const chunk of chunks) {
    const embedding = readEmbedding(chunk.embedding);
    if (!embedding) {
      if (chunk.embedding !== null) invalidEmbeddingCount += 1;
      continue;
    }

    const similarity = cosineSimilarity(queryEmbedding, embedding);
    if (similarity === null) {
      incompatibleDimensionCount += 1;
      continue;
    }
    if (similarity < threshold) continue;

    results.push({
      documentId: chunk.documentId,
      documentName: chunk.document.originalName,
      chunkId: chunk.id,
      pageNumber: chunk.pageNumber,
      similarity,
      text: chunk.content,
    });
  }

  if (invalidEmbeddingCount > 0) {
    console.error("Skipped document chunks with invalid stored embeddings", {
      count: invalidEmbeddingCount,
    });
  }
  if (incompatibleDimensionCount > 0) {
    throw new HttpError(
      409,
      "EMBEDDING_DIMENSION_MISMATCH",
      "Stored document embeddings do not match the configured embedding model",
      { incompatibleChunks: incompatibleDimensionCount },
    );
  }

  results.sort((left, right) =>
    right.similarity - left.similarity ||
    left.documentId.localeCompare(right.documentId) ||
    left.chunkId.localeCompare(right.chunkId),
  );

  return {
    question,
    threshold,
    results: results.slice(0, maximumResults),
  };
}
