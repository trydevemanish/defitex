import {
  ActionProposalStatus,
  ActionProposalType,
  HiringStage,
  Prisma,
  UserRole,
} from "@prisma/client";
import { z } from "zod";
import { HttpError } from "../../common/http-error.js";
import { prisma } from "../../db/prisma.js";
import { canTransitionApplicationStage, updateApplicationStageInTransaction } from "../applications/application.service.js";
import { updateCandidateInTransaction } from "../candidates/candidate.service.js";
import { updateJobInTransaction } from "../jobs/job.service.js";
import {
  proposeApplicationStageSchema,
  proposeCandidateUpdateSchema,
  proposeJobUpdateSchema,
  type ProposeCandidateUpdateInput,
  type ProposeJobUpdateInput,
} from "./action.validation.js";

type ActionActor = { id: string; role: UserRole };
type ActionRecord = Record<string, unknown>;

const candidateActionSelect = {
  name: true,
  email: true,
  phone: true,
  skills: true,
  experience: true,
  currentCompany: true,
  noticePeriodDays: true,
  availabilityDate: true,
} satisfies Prisma.CandidateSelect;

const jobActionSelect = {
  title: true,
  department: true,
  location: true,
  description: true,
  status: true,
} satisfies Prisma.JobSelect;

function assertActionPermission(role: UserRole): void {
  if (role !== UserRole.ADMIN && role !== UserRole.RECRUITER) {
    throw new HttpError(403, "FORBIDDEN", "You do not have permission to manage assistant actions");
  }
}

async function getAuthorizedActor(actorId: string, transaction?: Prisma.TransactionClient) {
  const client = transaction ?? prisma;
  const actor = await client.user.findUnique({
    where: { id: actorId },
    select: { id: true, role: true },
  });
  if (!actor) throw new HttpError(401, "UNAUTHENTICATED", "The acting user no longer exists");
  assertActionPermission(actor.role);
  return actor;
}

function asJsonObject(value: ActionRecord): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;
}

function canonicalCandidateChanges(changes: ProposeCandidateUpdateInput["changes"]): ActionRecord {
  return {
    ...changes,
    ...(changes.availabilityDate === undefined
      ? {}
      : {
          availabilityDate:
            changes.availabilityDate === null
              ? null
              : new Date(changes.availabilityDate).toISOString(),
        }),
  };
}

function candidateRecord(
  candidate: {
    name: string;
    email: string;
    phone: string | null;
    skills: Prisma.JsonValue | null;
    experience: number | null;
    currentCompany: string | null;
    noticePeriodDays: number | null;
    availabilityDate: Date | null;
  },
): ActionRecord {
  return {
    ...candidate,
    availabilityDate: candidate.availabilityDate?.toISOString() ?? null,
  };
}

function pickValues(record: ActionRecord, keys: string[]): ActionRecord {
  return Object.fromEntries(keys.map((key) => [key, record[key]]));
}

function sameValues(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isUnchanged(current: ActionRecord, proposed: ActionRecord): boolean {
  return Object.keys(proposed).every((key) => sameValues(current[key], proposed[key]));
}

function matchesSnapshot(current: ActionRecord | null, snapshot: ActionRecord): boolean {
  return current !== null && Object.entries(snapshot).every(
    ([key, value]) => sameValues(current[key], value),
  );
}

function readJsonObject(value: Prisma.JsonValue): ActionRecord | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value));
}

async function createProposal(
  actor: ActionActor,
  action: ActionProposalType,
  targetId: string,
  currentValues: ActionRecord,
  proposedValues: ActionRecord,
) {
  await getAuthorizedActor(actor.id);
  if (isUnchanged(currentValues, proposedValues)) {
    throw new HttpError(400, "NO_ACTION_REQUIRED", "The proposed values do not change the current record");
  }

  return prisma.actionProposal.create({
    data: {
      action,
      targetId,
      currentValues: asJsonObject(currentValues),
      proposedValues: asJsonObject(proposedValues),
      proposedById: actor.id,
    },
    include: { proposedBy: { select: { id: true, name: true } } },
  });
}

export async function proposeApplicationStageChange(
  actor: ActionActor,
  rawInput: unknown,
) {
  const input = proposeApplicationStageSchema.parse(rawInput);
  const application = await prisma.application.findUnique({
    where: { id: input.applicationId },
    select: { currentStage: true },
  });
  if (!application) throw new HttpError(404, "NOT_FOUND", "Application not found");
  if (!canTransitionApplicationStage(application.currentStage, input.proposedStage)) {
    throw new HttpError(
      400,
      "INVALID_STAGE_TRANSITION",
      `Cannot move an application from ${application.currentStage} to ${input.proposedStage}`,
    );
  }

  return createProposal(
    actor,
    ActionProposalType.UPDATE_APPLICATION_STAGE,
    input.applicationId,
    { currentStage: application.currentStage },
    {
      proposedStage: input.proposedStage,
      ...(input.note === undefined ? {} : { note: input.note }),
    },
  );
}

export async function proposeCandidateUpdate(
  actor: ActionActor,
  rawInput: unknown,
) {
  const input = proposeCandidateUpdateSchema.parse(rawInput);
  const candidate = await prisma.candidate.findUnique({
    where: { id: input.candidateId },
    select: candidateActionSelect,
  });
  if (!candidate) throw new HttpError(404, "NOT_FOUND", "Candidate not found");

  const proposedValues = canonicalCandidateChanges(input.changes);
  const keys = Object.keys(proposedValues);
  const currentValues = pickValues(candidateRecord(candidate), keys);
  return createProposal(
    actor,
    ActionProposalType.UPDATE_CANDIDATE,
    input.candidateId,
    currentValues,
    proposedValues,
  );
}

export async function proposeJobUpdate(actor: ActionActor, rawInput: unknown) {
  const input = proposeJobUpdateSchema.parse(rawInput);
  const job = await prisma.job.findUnique({
    where: { id: input.jobId },
    select: jobActionSelect,
  });
  if (!job) throw new HttpError(404, "NOT_FOUND", "Job not found");

  const proposedValues: ActionRecord = input.changes;
  const currentValues = pickValues(job, Object.keys(proposedValues));
  return createProposal(
    actor,
    ActionProposalType.UPDATE_JOB,
    input.jobId,
    currentValues,
    proposedValues,
  );
}

export async function listPendingActionProposals(actor: ActionActor) {
  await getAuthorizedActor(actor.id);
  return prisma.actionProposal.findMany({
    where: { status: ActionProposalStatus.PENDING_APPROVAL },
    include: { proposedBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
}

async function readTargetValues(
  transaction: Prisma.TransactionClient,
  action: ActionProposalType,
  targetId: string,
): Promise<ActionRecord | null> {
  if (action === ActionProposalType.UPDATE_APPLICATION_STAGE) {
    const application = await transaction.application.findUnique({
      where: { id: targetId },
      select: { currentStage: true },
    });
    return application ? { currentStage: application.currentStage } : null;
  }
  if (action === ActionProposalType.UPDATE_CANDIDATE) {
    const candidate = await transaction.candidate.findUnique({
      where: { id: targetId },
      select: candidateActionSelect,
    });
    return candidate ? candidateRecord(candidate) : null;
  }
  const job = await transaction.job.findUnique({
    where: { id: targetId },
    select: jobActionSelect,
  });
  return job ? { ...job } : null;
}

const stageSnapshotSchema = z.object({
  currentStage: z.nativeEnum(HiringStage),
}).strict();
const stageProposalSchema = z.object({
  proposedStage: z.nativeEnum(HiringStage),
  note: z.string().trim().max(1000).optional(),
}).strict();

type ValidatedProposal =
  | {
      action: typeof ActionProposalType.UPDATE_APPLICATION_STAGE;
      currentStage: HiringStage;
      proposedStage: HiringStage;
      note?: string;
    }
  | {
      action: typeof ActionProposalType.UPDATE_CANDIDATE;
      changes: ProposeCandidateUpdateInput["changes"];
    }
  | {
      action: typeof ActionProposalType.UPDATE_JOB;
      changes: ProposeJobUpdateInput["changes"];
    };

function markProposalStale(
  transaction: Prisma.TransactionClient,
  id: string,
  reviewerId: string,
) {
  return transaction.actionProposal.updateMany({
    where: { id, status: ActionProposalStatus.PENDING_APPROVAL },
    data: {
      status: ActionProposalStatus.STALE,
      reviewedById: reviewerId,
      reviewedAt: new Date(),
    },
  });
}

function parseProposalPayload(
  action: ActionProposalType,
  currentValues: ActionRecord | null,
  proposedValues: ActionRecord | null,
): ValidatedProposal | null {
  if (!currentValues || !proposedValues) return null;
  if (action === ActionProposalType.UPDATE_APPLICATION_STAGE) {
    const current = stageSnapshotSchema.safeParse(currentValues);
    const proposed = stageProposalSchema.safeParse(proposedValues);
    if (!current.success || !proposed.success) return null;
    return {
      action,
      currentStage: current.data.currentStage,
      proposedStage: proposed.data.proposedStage,
      ...(proposed.data.note === undefined ? {} : { note: proposed.data.note }),
    };
  }
  if (action === ActionProposalType.UPDATE_CANDIDATE) {
    const parsed = proposeCandidateUpdateSchema.shape.changes.safeParse(proposedValues);
    if (!parsed.success || Object.keys(parsed.data).sort().join() !== Object.keys(currentValues).sort().join()) {
      return null;
    }
    return { action, changes: parsed.data };
  }
  const parsed = proposeJobUpdateSchema.shape.changes.safeParse(proposedValues);
  if (!parsed.success || Object.keys(parsed.data).sort().join() !== Object.keys(currentValues).sort().join()) {
    return null;
  }
  return { action, changes: parsed.data };
}

export async function approveActionProposal(id: string, actor: ActionActor) {
  const outcome = await prisma.$transaction(async (transaction) => {
    await getAuthorizedActor(actor.id, transaction);
    const proposal = await transaction.actionProposal.findUnique({ where: { id } });
    if (!proposal) throw new HttpError(404, "NOT_FOUND", "Action proposal not found");
    if (proposal.status !== ActionProposalStatus.PENDING_APPROVAL) {
      throw new HttpError(409, "PROPOSAL_ALREADY_REVIEWED", "This proposal is no longer pending approval");
    }
    if (proposal.proposedById === actor.id) {
      throw new HttpError(403, "SELF_APPROVAL_FORBIDDEN", "A different authorized user must approve this proposal");
    }

    const currentSnapshot = readJsonObject(proposal.currentValues);
    const proposedValues = readJsonObject(proposal.proposedValues);
    const currentRecord = await readTargetValues(transaction, proposal.action, proposal.targetId);
    const validatedProposal = parseProposalPayload(
      proposal.action,
      currentSnapshot,
      proposedValues,
    );
    if (
      !validatedProposal ||
      !currentSnapshot ||
      !proposedValues ||
      !matchesSnapshot(currentRecord, currentSnapshot)
    ) {
      const staleUpdate = await markProposalStale(transaction, id, actor.id);
      if (staleUpdate.count !== 1) {
        throw new HttpError(409, "PROPOSAL_ALREADY_REVIEWED", "This proposal is no longer pending approval");
      }
      return { stale: true as const };
    }

    if (
      validatedProposal.action === ActionProposalType.UPDATE_APPLICATION_STAGE &&
      !canTransitionApplicationStage(validatedProposal.currentStage, validatedProposal.proposedStage)
    ) {
      const staleUpdate = await markProposalStale(transaction, id, actor.id);
      if (staleUpdate.count !== 1) {
        throw new HttpError(409, "PROPOSAL_ALREADY_REVIEWED", "This proposal is no longer pending approval");
      }
      return { stale: true as const };
    }

    if (validatedProposal.action === ActionProposalType.UPDATE_APPLICATION_STAGE) {
      await updateApplicationStageInTransaction(
        transaction,
        proposal.targetId,
        {
          newStage: validatedProposal.proposedStage,
          ...(validatedProposal.note === undefined ? {} : { note: validatedProposal.note }),
        },
        actor.id,
      );
    } else if (validatedProposal.action === ActionProposalType.UPDATE_CANDIDATE) {
      await updateCandidateInTransaction(
        transaction,
        proposal.targetId,
        validatedProposal.changes,
      );
    } else {
      await updateJobInTransaction(transaction, proposal.targetId, validatedProposal.changes);
    }

    await transaction.auditLog.create({
      data: {
        userId: actor.id,
        action: "APPROVED_ASSISTANT_ACTION",
        entityType: proposal.action,
        entityId: proposal.targetId,
        details: asJsonObject({
          proposalId: proposal.id,
          before: currentSnapshot,
          after: proposedValues,
        }),
      },
    });

    const updated = await transaction.actionProposal.updateMany({
      where: { id, status: ActionProposalStatus.PENDING_APPROVAL },
      data: {
        status: ActionProposalStatus.EXECUTED,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      },
    });
    if (updated.count !== 1) {
      throw new HttpError(409, "PROPOSAL_ALREADY_REVIEWED", "This proposal is no longer pending approval");
    }
    return {
      stale: false as const,
      proposal: await transaction.actionProposal.findUniqueOrThrow({
        where: { id },
        include: { proposedBy: { select: { id: true, name: true } } },
      }),
    };
  });

  if (outcome.stale) {
    throw new HttpError(409, "STALE_PROPOSAL", "The target record changed or is no longer available; this proposal was marked stale", {
      status: ActionProposalStatus.STALE,
    });
  }
  return outcome.proposal;
}

export async function rejectActionProposal(id: string, actor: ActionActor) {
  return prisma.$transaction(async (transaction) => {
    await getAuthorizedActor(actor.id, transaction);
    const updated = await transaction.actionProposal.updateMany({
      where: { id, status: ActionProposalStatus.PENDING_APPROVAL },
      data: {
        status: ActionProposalStatus.REJECTED,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      },
    });
    if (updated.count !== 1) {
      const proposal = await transaction.actionProposal.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!proposal) throw new HttpError(404, "NOT_FOUND", "Action proposal not found");
      throw new HttpError(409, "PROPOSAL_ALREADY_REVIEWED", "This proposal is no longer pending approval");
    }
    return transaction.actionProposal.findUniqueOrThrow({
      where: { id },
      include: { proposedBy: { select: { id: true, name: true } } },
    });
  });
}
