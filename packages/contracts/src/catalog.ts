import { z } from 'zod';
import { plainText } from './text.js';

/**
 * Global medicine catalog and regulatory rules (ADR-015, ADR-016).
 *
 * Catalog: substance → generic product (composition key) → brand pack. Schedules and tax rates are
 * effective-dated data with maker-checker; nothing about a medicine's legal status is hard-coded.
 * An item with no approved classification is UNCLASSIFIED and fails closed on every channel.
 */

// ── Enums ──────────────────────────────────────────────────────────────────

/** Legal classes a product can carry (Drugs and Cosmetics Rules schedules, NDPS Act, bans). Several can apply at once. */
export const scheduleClassSchema = z.enum([
  'OTC',
  'G',
  'H',
  'H1',
  'X',
  'NDPS',
  'C',
  'C1',
  'LICENSED_SELLER_ONLY',
  'RESTRICTED_FDC',
  'BANNED'
]);
export type ScheduleClass = z.infer<typeof scheduleClassSchema>;

/** Rule keys a channel policy row can target: a schedule class, or the fail-closed bucket for unclassified items. */
export const policyRuleKeySchema = z.union([scheduleClassSchema, z.literal('UNCLASSIFIED')]);
export type PolicyRuleKey = z.infer<typeof policyRuleKeySchema>;

export const channelSchema = z.enum(['COUNTER', 'RESERVE', 'DELIVERY', 'PUBLIC_SEARCH', 'REMINDER', 'ADS']);
export type Channel = z.infer<typeof channelSchema>;

/** Ordered from most permissive to most restrictive; when rules disagree the most restrictive wins. */
export const policyActionSchema = z.enum(['ALLOW', 'ALLOW_RX_CHECK', 'HIDE', 'BLOCK']);
export type PolicyAction = z.infer<typeof policyActionSchema>;

export const registerKindSchema = z.enum(['NONE', 'H1', 'X', 'NDPS']);
export type RegisterKind = z.infer<typeof registerKindSchema>;

export const assignmentTargetSchema = z.enum(['SUBSTANCE', 'GENERIC', 'BRAND']);
export type AssignmentTarget = z.infer<typeof assignmentTargetSchema>;

export const releaseTypeSchema = z.enum(['IR', 'SR', 'ER', 'MR', 'DR']);
export type ReleaseType = z.infer<typeof releaseTypeSchema>;
export const productClassSchema = z.enum(['DRUG', 'DEVICE', 'COSMETIC', 'FOOD_NUTRA', 'AYUSH', 'FMCG']);
export const packTypeSchema = z.enum(['STRIP', 'BOTTLE', 'TUBE', 'VIAL', 'BOX', 'UNIT']);
export const baseUnitSchema = z.enum(['TAB', 'CAP', 'ML', 'G', 'UNIT']);
export const storageSchema = z.enum(['ROOM', 'COOL', 'FRIDGE_2_8', 'FROZEN']);
export const ndpsClassSchema = z.enum(['NONE', 'NARCOTIC', 'PSYCHOTROPIC']);
/** Units a strength may be written in; catalog-core normalises them (g → mg, mcg → mg, …). */
export const strengthUnitSchema = z.enum(['mg', 'g', 'mcg', 'ng', 'ml', 'IU', 'percent', 'mg_per_ml', 'mg_per_5ml']);
export type StrengthUnit = z.infer<typeof strengthUnitSchema>;
export const changeStateSchema = z.enum(['PROPOSED', 'APPROVED', 'REJECTED']);

/** ISO date between 2000-01-01 and 2100-01-01 (a typo like 0226 for 2026 is refused here and by the database). */
const isoDate = z.iso
  .date()
  .refine((d) => d >= '2000-01-01' && d <= '2100-01-01', 'date must be between 2000-01-01 and 2100-01-01');
const code = z
  .string()
  .trim()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/, 'code: upper-case letters, digits, . _ - (max 40)');

// ── Catalog import (owner script; canonical format, sources such as CDCI are converted to it) ──

export const catalogImportSchema = z
  .object({
    source: z.enum(['CDCI', 'NDR', 'NPPA', 'JA', 'CURATOR', 'TEST']),
    substances: z
      .array(
        z.object({
          code,
          innName: plainText(200),
          synonyms: z.array(plainText(200)).max(50).default([]),
          ndpsClass: ndpsClassSchema.default('NONE')
        })
      )
      .max(20_000),
    generics: z
      .array(
        z.object({
          code,
          doseForm: plainText(60),
          releaseType: releaseTypeSchema.default('IR'),
          route: plainText(40),
          nti: z.boolean().default(false),
          ingredients: z
            .array(
              z.object({
                substance: code,
                strength: z.number().positive().finite(),
                unit: strengthUnitSchema
              })
            )
            .min(1)
            .max(12)
        })
      )
      .max(50_000),
    brands: z
      .array(
        z.object({
          code,
          generic: code.nullable(),
          brandName: plainText(200),
          manufacturer: plainText(200),
          productClass: productClassSchema.default('DRUG'),
          packType: packTypeSchema,
          unitsPerPack: z.number().int().positive().max(100_000),
          baseUnit: baseUnitSchema,
          divisible: z.boolean().default(false),
          hsn: z
            .string()
            .regex(/^\d{4}(\d{2}){0,2}$/, 'hsn: 4, 6 or 8 digits')
            .nullable()
            .default(null),
          gtins: z
            .array(z.string().regex(/^\d{8,14}$/))
            .max(10)
            .default([]),
          storage: storageSchema.default('ROOM')
        })
      )
      .max(200_000)
  })
  .strict();
export type CatalogImport = z.infer<typeof catalogImportSchema>;

// ── Read API ───────────────────────────────────────────────────────────────

export const regulatoryStatusSchema = z.object({
  /** Approved classes in force today; empty means UNCLASSIFIED (fail closed). */
  classes: z.array(scheduleClassSchema),
  /** True when nothing is classified, or only some ingredients of a combination are (fail closed). */
  unclassified: z.boolean(),
  rxRequired: z.boolean(),
  register: registerKindSchema,
  banned: z.boolean()
});
export type RegulatoryStatus = z.infer<typeof regulatoryStatusSchema>;

export const catalogSearchQuerySchema = z.object({
  /** At least 3 characters: trigram indexes cannot serve shorter searches. */
  q: z.string().trim().min(3).max(60),
  limit: z.coerce.number().int().min(1).max(50).default(20)
});

export const brandSummarySchema = z.object({
  id: z.uuid(),
  brandName: z.string(),
  manufacturer: z.string(),
  packType: packTypeSchema,
  unitsPerPack: z.number().int(),
  baseUnit: baseUnitSchema,
  generic: z
    .object({ id: z.uuid(), compositionKey: z.string(), doseForm: z.string(), releaseType: releaseTypeSchema })
    .nullable(),
  regulatory: regulatoryStatusSchema
});
export type BrandSummary = z.infer<typeof brandSummarySchema>;

export const brandDetailQuerySchema = z.object({
  /** Evaluate channel rules for this state (ISO code, e.g. UP). Omit for national rules only. */
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,3}$/)
    .optional()
});

export const brandDetailSchema = brandSummarySchema.extend({
  hsn: z.string().nullable(),
  divisible: z.boolean(),
  storage: storageSchema,
  ingredients: z.array(z.object({ substanceCode: z.string(), innName: z.string(), strength: z.string() })),
  /** GST rate in basis points in force today (500 = 5%); null means no rate on record, so it cannot be billed. */
  gstRateBp: z.number().int().nullable(),
  channels: z.record(channelSchema, policyActionSchema)
});
export type BrandDetail = z.infer<typeof brandDetailSchema>;

// ── Regulatory snapshot (devices cache it; ETag) ──────────────────────────

export const channelPolicyRowSchema = z.object({
  id: z.uuid(),
  ruleKey: policyRuleKeySchema,
  channel: channelSchema,
  action: policyActionSchema,
  stateCode: z
    .string()
    .regex(/^[A-Z]{2,3}$/)
    .nullable(),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.nullable(),
  flagKey: z.string().nullable()
});
export type ChannelPolicyRow = z.infer<typeof channelPolicyRowSchema>;

export const killSwitchRowSchema = z.object({
  id: z.uuid(),
  flagKey: z.string(),
  stateCode: z
    .string()
    .regex(/^[A-Z]{2,3}$/)
    .nullable(),
  reason: z.string(),
  engagedAt: z.string()
});
export type KillSwitchRow = z.infer<typeof killSwitchRowSchema>;

export const regulatorySnapshotSchema = z.object({
  policies: z.array(channelPolicyRowSchema),
  killSwitches: z.array(killSwitchRowSchema),
  generatedAt: z.string()
});
export type RegulatorySnapshot = z.infer<typeof regulatorySnapshotSchema>;

// ── Ops (maker-checker) ────────────────────────────────────────────────────

const effectiveWindow = {
  effectiveFrom: isoDate,
  effectiveTo: isoDate.nullable().default(null),
  /** Gazette notification, circular or order the change rests on. Required: every legal change needs a source. */
  notificationRef: plainText(200),
  /** The approved rule this replaces. On approval the old rule ends the day this one starts. */
  supersedesId: z.uuid().nullable().default(null)
};

export const proposeAssignmentBodySchema = z
  .object({
    targetType: assignmentTargetSchema,
    targetId: z.uuid(),
    class: scheduleClassSchema,
    ...effectiveWindow
  })
  .refine((v) => v.effectiveTo === null || v.effectiveTo > v.effectiveFrom, 'effectiveTo must be after effectiveFrom');

export const proposePolicyBodySchema = z
  .object({
    ruleKey: policyRuleKeySchema,
    channel: channelSchema,
    action: policyActionSchema,
    stateCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2,3}$/)
      .nullable()
      .default(null),
    flagKey: z
      .string()
      .regex(/^[a-z][a-z0-9_.:-]{1,59}$/)
      .nullable()
      .default(null),
    ...effectiveWindow
  })
  .refine((v) => v.effectiveTo === null || v.effectiveTo > v.effectiveFrom, 'effectiveTo must be after effectiveFrom');

export const decisionBodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('APPROVE') }),
  z.object({ decision: z.literal('REJECT'), reason: plainText(500) })
]);

/** Kill switch keys: `channel:<CHANNEL>` blocks a whole channel; other keys are referenced by policy rows. */
export const killSwitchKeySchema = z.string().regex(/^[a-z][a-z0-9_.:-]{1,59}$|^channel:[A-Z_]{3,20}$/);

export const engageKillSwitchBodySchema = z.object({
  flagKey: killSwitchKeySchema,
  stateCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,3}$/)
    .nullable()
    .default(null),
  reason: plainText(500)
});
