import {
  ActionProposalStatus,
  ActionProposalType,
  HiringStage,
  JobStatus,
  Prisma,
  UserRole,
} from "@prisma/client";
import type { ChatCompletionTool } from "groq-sdk/resources/chat/completions";
import { z } from "zod";
import { HttpError } from "../../common/http-error.js";
import { prisma } from "../../db/prisma.js";
import { isPolicyRagEnabled } from "../knowledge/policy-rag.config.js";
import {
  searchKnowledge,
  type KnowledgeSearchResult,
} from "../knowledge/knowledge.service.js";
import {
  proposeApplicationStageChange,
  proposeCandidateUpdate,
  proposeJobUpdate,
} from "../actions/action.service.js";
import {
  proposeApplicationStageSchema,
  proposeCandidateUpdateSchema,
  proposeJobUpdateSchema,
} from "../actions/action.validation.js";

type AssistantPrincipal = {
  id: string;
  role: UserRole;
};

type AssistantToolOutput = {
  result: unknown;
  sources?: KnowledgeSearchResult[];
  proposal?: {
    id: string;
    action: ActionProposalType;
    targetId: string;
    currentValues: Prisma.JsonValue;
    proposedValues: Prisma.JsonValue;
    status: ActionProposalStatus;
    proposedById: string;
    createdAt: Date;
    proposedBy: { id: string; name: string };
  };
};

const limitSchema = z.number().int().min(1).max(50).default(20);

const candidateListArgs = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  minExperience: z.number().finite().min(0).optional(),
  maxExperience: z.number().finite().min(0).optional(),
  limit: limitSchema,
}).strict().refine(
  ({ minExperience, maxExperience }) =>
    minExperience === undefined ||
    maxExperience === undefined ||
    minExperience <= maxExperience,
  { message: "minExperience must not exceed maxExperience" },
);
const candidateIdArgs = z.object({ id: z.string().trim().min(1).max(64) }).strict();
const jobListArgs = z.object({
  search: z.string().trim().min(1).max(100).optional(),
  status: z.nativeEnum(JobStatus).optional(),
  limit: limitSchema,
}).strict();
const jobIdArgs = z.object({ id: z.string().trim().min(1).max(64) }).strict();
const applicationListArgs = z.object({
  jobId: z.string().trim().min(1).max(64).optional(),
  stage: z.nativeEnum(HiringStage).optional(),
  limit: limitSchema,
}).strict();
const applicationsByStageArgs = z.object({
  stage: z.nativeEnum(HiringStage),
  limit: limitSchema,
}).strict();
const applicationIdArgs = z.object({ id: z.string().trim().min(1).max(64) }).strict();
const policySearchArgs = z.object({
  question: z.string().trim().min(1).max(2000),
}).strict();
const applicationStageProposalArgs = proposeApplicationStageSchema;
const candidateUpdateProposalArgs = proposeCandidateUpdateSchema;
const jobUpdateProposalArgs = proposeJobUpdateSchema;

const listProperties = {
  search: { type: "string", description: "Optional partial name or title filter." },
  limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
};
const idProperties = {
  id: { type: "string", minLength: 1, maxLength: 64 },
};
const applicationProperties = {
  jobId: { type: "string", minLength: 1, maxLength: 64 },
  stage: { type: "string", enum: Object.values(HiringStage) },
  limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
};

export const assistantTools: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "get_candidates",
      description: "Find candidates by name/company and optional experience range. Contact details are never returned.",
      parameters: {
        type: "object",
        properties: {
          ...listProperties,
          minExperience: { type: "number", minimum: 0 },
          maxExperience: { type: "number", minimum: 0 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_candidate_by_id",
      description: "Get a candidate's recruitment profile by candidate ID, excluding contact details.",
      parameters: { type: "object", properties: idProperties, required: ["id"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "get_jobs",
      description: "List jobs, optionally filtered by title/department text or job status.",
      parameters: {
        type: "object",
        properties: {
          ...listProperties,
          status: { type: "string", enum: Object.values(JobStatus) },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_job_by_id",
      description: "Get a job's details and application count by job ID.",
      parameters: { type: "object", properties: idProperties, required: ["id"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "get_applications",
      description: "List applications, optionally filtered by job ID or hiring stage.",
      parameters: {
        type: "object",
        properties: applicationProperties,
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_applications_by_stage",
      description: "Find applications at a specific hiring stage.",
      parameters: {
        type: "object",
        properties: {
          stage: { type: "string", enum: Object.values(HiringStage) },
          limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
        },
        required: ["stage"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_application_details",
      description: "Get an application's candidate, job, current stage, and stage history by application ID.",
      parameters: { type: "object", properties: idProperties, required: ["id"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_application_stage_change",
      description: "Create a pending proposal to move an application to a new hiring stage. Never claim this updates the application until another authorized user approves it.",
      parameters: {
        type: "object",
        properties: {
          applicationId: { type: "string", minLength: 1, maxLength: 64 },
          proposedStage: { type: "string", enum: Object.values(HiringStage) },
          note: { type: "string", maxLength: 1000 },
        },
        required: ["applicationId", "proposedStage"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_candidate_update",
      description: "Create a pending proposal for a permitted candidate-field update. Never execute it or claim it changed the candidate until approval.",
      parameters: {
        type: "object",
        properties: {
          candidateId: { type: "string", minLength: 1, maxLength: 64 },
          changes: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1, maxLength: 200 },
              email: { type: "string", format: "email" },
              phone: { type: ["string", "null"] },
              skills: { type: ["array", "null"], items: { type: "string" } },
              experience: { type: ["number", "null"], minimum: 0 },
              currentCompany: { type: ["string", "null"] },
              noticePeriodDays: { type: ["integer", "null"], minimum: 0 },
              availabilityDate: { type: ["string", "null"], format: "date-time" },
            },
            additionalProperties: false,
            minProperties: 1,
          },
        },
        required: ["candidateId", "changes"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "propose_job_update",
      description: "Create a pending proposal for permitted job-field updates. Never execute it or claim it changed the job until approval.",
      parameters: {
        type: "object",
        properties: {
          jobId: { type: "string", minLength: 1, maxLength: 64 },
          changes: {
            type: "object",
            properties: {
              title: { type: "string", minLength: 1, maxLength: 200 },
              department: { type: "string", minLength: 1, maxLength: 120 },
              location: { type: ["string", "null"] },
              description: { type: ["string", "null"] },
              status: { type: "string", enum: Object.values(JobStatus) },
            },
            additionalProperties: false,
            minProperties: 1,
          },
        },
        required: ["jobId", "changes"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_policy_documents",
      description: "Search uploaded recruitment policy documents for relevant passages. Use for questions about policies, procedures, eligibility, or interview guidelines.",
      parameters: {
        type: "object",
        properties: {
          question: { type: "string", minLength: 1, maxLength: 2000 },
        },
        required: ["question"],
        additionalProperties: false,
      },
    },
  },
];

type ParseToolArguments<T> =
  | { success: true; data: T }
  | { success: false; result: { error: { code: string; details?: unknown } } };

function parseToolArguments<T>(
  rawArguments: string,
  schema: z.ZodType<T>,
): ParseToolArguments<T> {
  let input: unknown;
  try {
    if (rawArguments.length > 10_000) throw new Error("Arguments exceed the supported size");
    input = JSON.parse(rawArguments);
  } catch {
    return {
      success: false,
      result: { error: { code: "INVALID_TOOL_ARGUMENTS", details: "Arguments must be valid JSON" } },
    };
  }

  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      result: {
        error: {
          code: "INVALID_TOOL_ARGUMENTS",
          details: parsed.error.issues.map(({ path, message }) => ({
            path: path.join("."),
            message,
          })),
        },
      },
    };
  }
  return { success: true, data: parsed.data };
}

function ensureAssistantPermission(user: AssistantPrincipal): void {
  if (user.role !== UserRole.ADMIN && user.role !== UserRole.RECRUITER) {
    throw new HttpError(403, "FORBIDDEN", "You do not have permission to use the recruitment assistant");
  }
}

function withTruncation<T>(items: T[], limit: number) {
  return { items: items.slice(0, limit), truncated: items.length > limit };
}

const candidateSelect = {
  id: true,
  name: true,
  skills: true,
  experience: true,
  currentCompany: true,
  noticePeriodDays: true,
  availabilityDate: true,
  createdAt: true,
} satisfies Prisma.CandidateSelect;

const applicationSelect = {
  id: true,
  currentStage: true,
  appliedAt: true,
  updatedAt: true,
  candidate: {
    select: {
      id: true,
      name: true,
      skills: true,
      experience: true,
      currentCompany: true,
    },
  },
  job: { select: { id: true, title: true, department: true } },
} satisfies Prisma.ApplicationSelect;

export async function executeAssistantTool(
  name: string,
  rawArguments: string,
  user: AssistantPrincipal,
): Promise<AssistantToolOutput> {
  ensureAssistantPermission(user);

  switch (name) {
    case "get_candidates": {
      const parsed = parseToolArguments(rawArguments, candidateListArgs);
      if (!parsed.success) return { result: parsed.result };
      const { search, minExperience, maxExperience, limit } = parsed.data;
      const where: Prisma.CandidateWhereInput = {
        ...(search
          ? {
              OR: [
                { name: { contains: search } },
                { currentCompany: { contains: search } },
              ],
            }
          : {}),
        ...(minExperience !== undefined || maxExperience !== undefined
          ? {
              experience: {
                ...(minExperience === undefined ? {} : { gte: minExperience }),
                ...(maxExperience === undefined ? {} : { lte: maxExperience }),
              },
            }
          : {}),
      };
      const candidates = await prisma.candidate.findMany({
        where,
        select: candidateSelect,
        orderBy: { createdAt: "desc" },
        take: limit + 1,
      });
      return { result: withTruncation(candidates, limit) };
    }

    case "get_candidate_by_id": {
      const parsed = parseToolArguments(rawArguments, candidateIdArgs);
      if (!parsed.success) return { result: parsed.result };
      const candidate = await prisma.candidate.findUnique({
        where: { id: parsed.data.id },
        select: candidateSelect,
      });
      return { result: candidate ? { item: candidate } : { item: null, notFound: true } };
    }

    case "get_jobs": {
      const parsed = parseToolArguments(rawArguments, jobListArgs);
      if (!parsed.success) return { result: parsed.result };
      const { search, status, limit } = parsed.data;
      const jobs = await prisma.job.findMany({
        where: {
          ...(status ? { status } : {}),
          ...(search
            ? {
                OR: [
                  { title: { contains: search } },
                  { department: { contains: search } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          title: true,
          department: true,
          location: true,
          description: true,
          status: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: limit + 1,
      });
      return { result: withTruncation(jobs, limit) };
    }

    case "get_job_by_id": {
      const parsed = parseToolArguments(rawArguments, jobIdArgs);
      if (!parsed.success) return { result: parsed.result };
      const job = await prisma.job.findUnique({
        where: { id: parsed.data.id },
        select: {
          id: true,
          title: true,
          department: true,
          location: true,
          description: true,
          status: true,
          createdAt: true,
          _count: { select: { applications: true } },
        },
      });
      return { result: job ? { item: job } : { item: null, notFound: true } };
    }

    case "get_applications":
    case "get_applications_by_stage": {
      const schema = name === "get_applications"
        ? applicationListArgs
        : applicationsByStageArgs;
      const parsed = parseToolArguments(rawArguments, schema);
      if (!parsed.success) return { result: parsed.result };
      const args = parsed.data;
      const applications = await prisma.application.findMany({
        where: {
          ...(args.stage ? { currentStage: args.stage } : {}),
          ...("jobId" in args && args.jobId ? { jobId: args.jobId } : {}),
        },
        select: applicationSelect,
        orderBy: { appliedAt: "desc" },
        take: args.limit + 1,
      });
      return { result: withTruncation(applications, args.limit) };
    }

    case "get_application_details": {
      const parsed = parseToolArguments(rawArguments, applicationIdArgs);
      if (!parsed.success) return { result: parsed.result };
      const application = await prisma.application.findUnique({
        where: { id: parsed.data.id },
        select: {
          ...applicationSelect,
          stageHistory: {
            select: { previousStage: true, newStage: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          },
        },
      });
      return {
        result: application ? { item: application } : { item: null, notFound: true },
      };
    }

    case "search_policy_documents": {
      const parsed = parseToolArguments(rawArguments, policySearchArgs);
      if (!parsed.success) return { result: parsed.result };
      if (!isPolicyRagEnabled()) {
        return {
          result: {
            available: false,
            message: "Policy-document search is disabled. Do not infer company policies; tell the user that policy documents are unavailable in this deployment.",
          },
        };
      }
      const knowledge = await searchKnowledge(parsed.data.question);
      return { result: knowledge, sources: knowledge.results };
    }

    case "propose_application_stage_change": {
      const parsed = parseToolArguments(rawArguments, applicationStageProposalArgs);
      if (!parsed.success) return { result: parsed.result };
      const proposal = await proposeApplicationStageChange(user, parsed.data);
      return {
        result: {
          proposalId: proposal.id,
          status: ActionProposalStatus.PENDING_APPROVAL,
        },
        proposal,
      };
    }

    case "propose_candidate_update": {
      const parsed = parseToolArguments(rawArguments, candidateUpdateProposalArgs);
      if (!parsed.success) return { result: parsed.result };
      const proposal = await proposeCandidateUpdate(user, parsed.data);
      return {
        result: {
          proposalId: proposal.id,
          status: ActionProposalStatus.PENDING_APPROVAL,
        },
        proposal,
      };
    }

    case "propose_job_update": {
      const parsed = parseToolArguments(rawArguments, jobUpdateProposalArgs);
      if (!parsed.success) return { result: parsed.result };
      const proposal = await proposeJobUpdate(user, parsed.data);
      return {
        result: {
          proposalId: proposal.id,
          status: ActionProposalStatus.PENDING_APPROVAL,
        },
        proposal,
      };
    }

    default:
      return { result: { error: { code: "UNKNOWN_TOOL" } } };
  }
}
