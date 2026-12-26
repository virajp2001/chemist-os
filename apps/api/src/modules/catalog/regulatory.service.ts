import { CHANNELS } from '@chemist/catalog-core';
import { type z } from 'zod';
import {
  type Channel,
  type decisionBodySchema,
  type engageKillSwitchBodySchema,
  ErrorCode,
  type proposeAssignmentBodySchema,
  type proposePolicyBodySchema
} from '@chemist/contracts';
import { businessDate, isUuid, newId } from '@chemist/domain';
import { type Db, type Tx } from '../../db/client.js';
import { enqueueEvent } from '../../db/outbox.js';
import { hasSqlState } from '../../shared/db-errors.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../shared/errors.js';
import { type OpsRole, withOps } from '../ops/verification.service.js';
import { type CatalogService } from './catalog.service.js';

type ProposeAssignment = z.infer<typeof proposeAssignmentBodySchema>;
type ProposePolicy = z.infer<typeof proposePolicyBodySchema>;
type Decision = z.infer<typeof decisionBodySchema>;
type EngageKillSwitch = z.infer<typeof engageKillSwitchBodySchema>;

export interface RegulatoryServiceDeps {
  db: Db;
  catalog: CatalogService;
  rolesOf: (personId: string) => Promise<OpsRole[]>;
  now?: () => Date;
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

const fourEyes = (message: string) => new AppError(403, ErrorCode.FOUR_EYES_REQUIRED, message);
const overlap = () =>
  new AppError(409, ErrorCode.RULE_OVERLAP, 'An approved rule already covers part of this period; supersede it');
const alreadyDecided = () => conflict('This proposal has already been decided; reload the queue');
const EDITOR: OpsRole[] = ['REGULATORY_EDITOR'];
const APPROVER: OpsRole[] = ['REGULATORY_APPROVER'];
const ANY_REGULATORY: OpsRole[] = ['REGULATORY_EDITOR', 'REGULATORY_APPROVER'];

/** Map database rejections of a legal change onto stable API errors. */
function translate(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (hasSqlState(err, '23P01')) throw overlap();
  if (hasSqlState(err, '23505')) throw conflict('This kill switch is already engaged');
  // A transition guard or CHECK refused the change: something moved underneath (a race); the caller reloads.
  if (hasSqlState(err, '42501') || hasSqlState(err, '23514')) {
    throw conflict('This change is no longer allowed in the current state; reload and try again');
  }
  throw err;
}

/**
 * Maker-checker for legal data: schedule classifications, channel rules and kill switches.
 * The API checks roles and four-eyes first for clear errors; RLS policies, CHECK constraints and
 * transition triggers enforce the same rules again in the database.
 */
export function createRegulatoryService(deps: RegulatoryServiceDeps) {
  const { db, catalog, rolesOf } = deps;
  const now = deps.now ?? (() => new Date());

  /** Legal history is never rewritten: a change takes effect today or later (corrections need an erratum flow). */
  function assertNotBackdated(effectiveFrom: string) {
    if (effectiveFrom < businessDate(now())) {
      throw badRequest('effectiveFrom cannot be in the past; a change takes effect today or later');
    }
  }

  async function requireRole(personId: string, needed: OpsRole[]) {
    const roles = await rolesOf(personId);
    if (!needed.some((r) => roles.includes(r))) throw forbidden('This needs a regulatory ops role you do not have');
  }

  async function assertState(tx: Tx, stateCode: string | null) {
    if (stateCode && !(await tx.state.findUnique({ where: { code: stateCode } }))) {
      throw badRequest('Unknown state code');
    }
  }

  async function assertTarget(tx: Tx, type: ProposeAssignment['targetType'], id: string) {
    const found =
      type === 'SUBSTANCE'
        ? await tx.substance.findUnique({ where: { id }, select: { id: true } })
        : type === 'GENERIC'
          ? await tx.genericProduct.findUnique({ where: { id }, select: { id: true } })
          : await tx.brandProduct.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw notFound('Catalog item not found');
  }

  /** A successor must replace an approved rule with the same key, starting strictly inside it. */
  function assertSupersedes(
    old: { state: string; effectiveFrom: Date; effectiveTo: Date | null } | null,
    sameKey: boolean,
    effectiveFrom: string
  ) {
    if (!old || old.state !== 'APPROVED') throw notFound('Superseded rule not found or not approved');
    if (!sameKey) throw badRequest('A successor must cover the same item, channel and state as the rule it replaces');
    const from = day(effectiveFrom);
    if (from <= old.effectiveFrom || (old.effectiveTo && from >= old.effectiveTo)) {
      throw badRequest('A successor must start after the rule it replaces starts, and before it ends');
    }
  }

  async function changed(tx: Tx, kind: string, id: string) {
    await enqueueEvent(tx, { topic: 'regulatory.changed', payload: { kind, id } });
  }

  return {
    // ── Schedule assignments ──
    async proposeAssignment(opsPersonId: string, body: ProposeAssignment) {
      await requireRole(opsPersonId, EDITOR);
      assertNotBackdated(body.effectiveFrom);
      const id = newId();
      await withOps(db, opsPersonId, async (tx) => {
        await assertTarget(tx, body.targetType, body.targetId);
        if (body.supersedesId) {
          const old = await tx.scheduleAssignment.findUnique({ where: { id: body.supersedesId } });
          assertSupersedes(
            old,
            !!old && old.targetType === body.targetType && old.targetId === body.targetId,
            body.effectiveFrom
          );
        }
        await tx.scheduleAssignment.create({
          data: {
            id,
            targetType: body.targetType,
            targetId: body.targetId,
            class: body.class,
            effectiveFrom: day(body.effectiveFrom),
            effectiveTo: body.effectiveTo ? day(body.effectiveTo) : null,
            notificationRef: body.notificationRef,
            supersedesId: body.supersedesId,
            proposedBy: opsPersonId
          }
        });
      }).catch(translate);
      return { id };
    },

    async decideAssignment(opsPersonId: string, id: string, decision: Decision) {
      await requireRole(opsPersonId, APPROVER);
      if (!isUuid(id)) throw notFound('Proposal not found');
      await withOps(db, opsPersonId, async (tx) => {
        const row = await tx.scheduleAssignment.findUnique({ where: { id } });
        if (!row) throw notFound('Proposal not found');
        if (row.state !== 'PROPOSED') throw alreadyDecided();
        if (row.proposedBy === opsPersonId) throw fourEyes('You cannot decide a change you proposed');
        if (decision.decision === 'APPROVE' && row.supersedesId && isoDay(row.effectiveFrom)! < businessDate(now())) {
          throw conflict('This successor would end the old rule in the past; propose it again with a new start date');
        }
        const done = await tx.scheduleAssignment.updateMany({
          where: { id, state: 'PROPOSED' },
          data:
            decision.decision === 'APPROVE'
              ? { state: 'APPROVED', decidedBy: opsPersonId, decidedAt: new Date() }
              : { state: 'REJECTED', decidedBy: opsPersonId, decidedAt: new Date(), rejectReason: decision.reason }
        });
        if (done.count !== 1) throw alreadyDecided();
        // Approve the successor first, then end the rule it replaces (the database checks overlap at commit).
        if (decision.decision === 'APPROVE' && row.supersedesId) {
          await tx.$queryRaw`SELECT id FROM catalog.schedule_assignment WHERE id = ${row.supersedesId}::uuid FOR UPDATE`;
          const ended = await tx.scheduleAssignment.updateMany({
            where: {
              id: row.supersedesId,
              state: 'APPROVED',
              effectiveFrom: { lt: row.effectiveFrom },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: row.effectiveFrom } }]
            },
            data: { effectiveTo: row.effectiveFrom }
          });
          if (ended.count !== 1) throw conflict('The rule this replaces has changed; reload and propose again');
        }
        if (decision.decision === 'APPROVE') await changed(tx, 'assignment', id);
      }).catch(translate);
      // Classes changed (or will on a date): devices must see a new offline catalogue version at once.
      if (decision.decision === 'APPROVE') await catalog.invalidateOfflineVersion();
    },

    async listAssignments(opsPersonId: string, state: 'PROPOSED' | 'APPROVED' | 'REJECTED') {
      await requireRole(opsPersonId, ANY_REGULATORY);
      const rows = await withOps(db, opsPersonId, (tx) =>
        tx.scheduleAssignment.findMany({ where: { state }, orderBy: { proposedAt: 'desc' }, take: 200 })
      );
      return rows.map((r) => ({
        id: r.id,
        targetType: r.targetType,
        targetId: r.targetId,
        class: r.class,
        effectiveFrom: isoDay(r.effectiveFrom),
        effectiveTo: isoDay(r.effectiveTo),
        notificationRef: r.notificationRef,
        supersedesId: r.supersedesId,
        state: r.state,
        proposedBy: r.proposedBy,
        proposedAt: r.proposedAt.toISOString(),
        decidedBy: r.decidedBy,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        rejectReason: r.rejectReason
      }));
    },

    // ── Channel policies ──
    async proposePolicy(opsPersonId: string, body: ProposePolicy) {
      await requireRole(opsPersonId, EDITOR);
      assertNotBackdated(body.effectiveFrom);
      const id = newId();
      await withOps(db, opsPersonId, async (tx) => {
        await assertState(tx, body.stateCode);
        if (body.supersedesId) {
          const old = await tx.channelPolicy.findUnique({ where: { id: body.supersedesId } });
          assertSupersedes(
            old,
            !!old && old.ruleKey === body.ruleKey && old.channel === body.channel && old.stateCode === body.stateCode,
            body.effectiveFrom
          );
        }
        await tx.channelPolicy.create({
          data: {
            id,
            ruleKey: body.ruleKey,
            channel: body.channel,
            action: body.action,
            stateCode: body.stateCode,
            flagKey: body.flagKey,
            effectiveFrom: day(body.effectiveFrom),
            effectiveTo: body.effectiveTo ? day(body.effectiveTo) : null,
            notificationRef: body.notificationRef,
            supersedesId: body.supersedesId,
            proposedBy: opsPersonId
          }
        });
      }).catch(translate);
      return { id };
    },

    async decidePolicy(opsPersonId: string, id: string, decision: Decision) {
      await requireRole(opsPersonId, APPROVER);
      if (!isUuid(id)) throw notFound('Proposal not found');
      await withOps(db, opsPersonId, async (tx) => {
        const row = await tx.channelPolicy.findUnique({ where: { id } });
        if (!row) throw notFound('Proposal not found');
        if (row.state !== 'PROPOSED') throw alreadyDecided();
        if (row.proposedBy === opsPersonId) throw fourEyes('You cannot decide a change you proposed');
        if (decision.decision === 'APPROVE' && row.supersedesId && isoDay(row.effectiveFrom)! < businessDate(now())) {
          throw conflict('This successor would end the old rule in the past; propose it again with a new start date');
        }
        const done = await tx.channelPolicy.updateMany({
          where: { id, state: 'PROPOSED' },
          data:
            decision.decision === 'APPROVE'
              ? { state: 'APPROVED', decidedBy: opsPersonId, decidedAt: new Date() }
              : { state: 'REJECTED', decidedBy: opsPersonId, decidedAt: new Date(), rejectReason: decision.reason }
        });
        if (done.count !== 1) throw alreadyDecided();
        // Approve the successor first, then end the rule it replaces (the database checks overlap at commit).
        if (decision.decision === 'APPROVE' && row.supersedesId) {
          await tx.$queryRaw`SELECT id FROM regulatory.channel_policy WHERE id = ${row.supersedesId}::uuid FOR UPDATE`;
          const ended = await tx.channelPolicy.updateMany({
            where: {
              id: row.supersedesId,
              state: 'APPROVED',
              effectiveFrom: { lt: row.effectiveFrom },
              OR: [{ effectiveTo: null }, { effectiveTo: { gt: row.effectiveFrom } }]
            },
            data: { effectiveTo: row.effectiveFrom }
          });
          if (ended.count !== 1) throw conflict('The rule this replaces has changed; reload and propose again');
        }
        if (decision.decision === 'APPROVE') await changed(tx, 'policy', id);
      }).catch(translate);
      if (decision.decision === 'APPROVE') await catalog.invalidateSnapshot();
    },

    async listPolicies(opsPersonId: string, state: 'PROPOSED' | 'APPROVED' | 'REJECTED') {
      await requireRole(opsPersonId, ANY_REGULATORY);
      const rows = await withOps(db, opsPersonId, (tx) =>
        tx.channelPolicy.findMany({ where: { state }, orderBy: { proposedAt: 'desc' }, take: 500 })
      );
      return rows.map((r) => ({
        id: r.id,
        ruleKey: r.ruleKey,
        channel: r.channel,
        action: r.action,
        stateCode: r.stateCode,
        flagKey: r.flagKey,
        effectiveFrom: isoDay(r.effectiveFrom),
        effectiveTo: isoDay(r.effectiveTo),
        notificationRef: r.notificationRef,
        supersedesId: r.supersedesId,
        state: r.state,
        proposedBy: r.proposedBy,
        proposedAt: r.proposedAt.toISOString(),
        decidedBy: r.decidedBy,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        rejectReason: r.rejectReason
      }));
    },

    // ── Kill switches ──
    /** Takes effect at once (one person is enough to stop; two are needed to restart). */
    async engageKillSwitch(opsPersonId: string, body: EngageKillSwitch) {
      await requireRole(opsPersonId, ANY_REGULATORY);
      if (body.flagKey.startsWith('channel:') && !CHANNELS.includes(body.flagKey.slice(8) as Channel)) {
        throw badRequest('Unknown channel');
      }
      const id = newId();
      await withOps(db, opsPersonId, async (tx) => {
        await assertState(tx, body.stateCode);
        await tx.killSwitch.create({
          data: { id, flagKey: body.flagKey, stateCode: body.stateCode, reason: body.reason, engagedBy: opsPersonId }
        });
        await changed(tx, 'kill_switch', id);
      }).catch(translate);
      await catalog.invalidateSnapshot();
      return { id };
    },

    async requestRelease(opsPersonId: string, id: string) {
      await requireRole(opsPersonId, ANY_REGULATORY);
      if (!isUuid(id)) throw notFound('Kill switch not found');
      await withOps(db, opsPersonId, async (tx) => {
        const row = await tx.killSwitch.findUnique({ where: { id } });
        if (!row || row.releasedAt) throw notFound('Kill switch not found or already released');
        if (row.releaseRequestedBy) throw conflict('Release has already been requested');
        const done = await tx.killSwitch.updateMany({
          where: { id, releasedAt: null, releaseRequestedBy: null },
          data: { releaseRequestedBy: opsPersonId, releaseRequestedAt: new Date() }
        });
        if (done.count !== 1) throw conflict('Release has already been requested');
      }).catch(translate);
    },

    /** Restarting a stopped channel needs an approver, never two editors. */
    async approveRelease(opsPersonId: string, id: string) {
      await requireRole(opsPersonId, APPROVER);
      if (!isUuid(id)) throw notFound('Kill switch not found');
      await withOps(db, opsPersonId, async (tx) => {
        const row = await tx.killSwitch.findUnique({ where: { id } });
        if (!row || row.releasedAt) throw notFound('Kill switch not found or already released');
        if (!row.releaseRequestedBy) throw conflict('Release must be requested first');
        if (row.releaseRequestedBy === opsPersonId) throw fourEyes('You cannot approve a release you requested');
        const done = await tx.killSwitch.updateMany({
          where: { id, releasedAt: null, releaseRequestedBy: row.releaseRequestedBy },
          data: { releasedBy: opsPersonId, releasedAt: new Date() }
        });
        if (done.count !== 1) throw conflict('This kill switch has changed; reload');
        await changed(tx, 'kill_switch', id);
      }).catch(translate);
      await catalog.invalidateSnapshot();
    },

    async listKillSwitches(opsPersonId: string) {
      await requireRole(opsPersonId, ANY_REGULATORY);
      const rows = await withOps(db, opsPersonId, (tx) =>
        tx.killSwitch.findMany({ orderBy: { engagedAt: 'desc' }, take: 200 })
      );
      return rows.map((k) => ({
        id: k.id,
        flagKey: k.flagKey,
        stateCode: k.stateCode,
        reason: k.reason,
        engagedBy: k.engagedBy,
        engagedAt: k.engagedAt.toISOString(),
        releaseRequestedBy: k.releaseRequestedBy,
        releaseRequestedAt: k.releaseRequestedAt?.toISOString() ?? null,
        releasedBy: k.releasedBy,
        releasedAt: k.releasedAt?.toISOString() ?? null
      }));
    }
  };
}

export type RegulatoryService = ReturnType<typeof createRegulatoryService>;
