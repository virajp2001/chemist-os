import { z } from 'zod';

export const shopTierSchema = z.enum(['VILLAGE', 'T3', 'T2', 'T1']);
export const gstStatusSchema = z.enum(['REGISTERED', 'COMPOSITION', 'UNREGISTERED']);
/** Retail licences (20/21), restricted (20A/21A), wholesale (20B/21B), others. List to be confirmed by counsel. */
export const licenceFormSchema = z.enum([
  'FORM_20',
  'FORM_21',
  'FORM_20A',
  'FORM_21A',
  'FORM_20B',
  'FORM_21B',
  'FORM_20F',
  'FORM_20G',
  'OTHER'
]);
export const verifiedViaSchema = z.enum(['ONDLS', 'STATE_PORTAL', 'MANUAL']);

const stateCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2,3}$/, 'state code like "UP"');
const isoDate = z.iso.date();
const text = (max: number) => z.string().trim().min(1).max(max);

// ── Reference data ─────────────────────────────────────────────────────────

export const stateSchema = z.object({ code: z.string(), name: z.string(), kind: z.enum(['STATE', 'UNION_TERRITORY']) });
export const districtSchema = z.object({ lgdCode: z.number().int(), name: z.string(), stateCode: z.string() });

// ── Shop ───────────────────────────────────────────────────────────────────

export const createShopBodySchema = z.object({
  name: text(120),
  addressLine: text(300),
  pincode: z.string().trim(),
  stateCode,
  districtLgdCode: z.number().int().positive(),
  tier: shopTierSchema.default('VILLAGE'),
  gstStatus: gstStatusSchema.default('UNREGISTERED'),
  gstin: z.string().trim().max(20).optional()
});

export const updateShopBodySchema = z
  .object({
    name: text(120).optional(),
    addressLine: text(300).optional(),
    pincode: z.string().trim().optional(),
    stateCode: stateCode.optional(),
    districtLgdCode: z.number().int().positive().optional(),
    tier: shopTierSchema.optional(),
    gstStatus: gstStatusSchema.optional(),
    gstin: z.string().trim().max(20).nullable().optional()
  })
  .refine((b) => Object.values(b).some((v) => v !== undefined), 'nothing to update');

export const setLocationBodySchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Reported GPS accuracy (radius) in metres. */
  accuracyM: z.number().positive().max(5_000)
});

export const addLicenceBodySchema = z
  .object({
    form: licenceFormSchema,
    licenceNo: text(60),
    issuingState: stateCode,
    validFrom: isoDate.optional(),
    validTo: isoDate
  })
  .refine((b) => !b.validFrom || b.validFrom < b.validTo, {
    message: 'validFrom must be before validTo',
    path: ['validFrom']
  });

export const addPharmacistBodySchema = z
  .object({
    fullName: text(120),
    /** State pharmacy council that issued the registration. */
    councilState: stateCode,
    registrationNo: text(40),
    /** Link to an existing member of this shop (for example the owner, if they are the pharmacist). */
    membershipId: z.uuid().optional(),
    /** Or add a new member with the PHARMACIST role by phone. */
    phone: z.string().trim().min(10).max(20).optional()
  })
  .refine((b) => !(b.membershipId && b.phone), 'give membershipId or phone, not both');

export const updatePharmacistBodySchema = z.object({ active: z.literal(false) });

export const onboardingRequirementSchema = z.enum([
  'LOCATION',
  'ACCURATE_LOCATION',
  'RETAIL_LICENCE',
  'PHARMACIST',
  'GSTIN'
]);
export type OnboardingRequirement = z.infer<typeof onboardingRequirementSchema>;

export const verificationRequestSchema = z.object({
  id: z.uuid(),
  state: z.enum(['SUBMITTED', 'RECOMMENDED', 'APPROVED', 'REJECTED', 'WITHDRAWN']),
  submittedAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  rejectionReason: z.string().nullable()
});

export const shopDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  status: z.enum(['PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'CLOSED']),
  tier: shopTierSchema,
  addressLine: z.string(),
  pincode: z.string(),
  stateCode: z.string(),
  districtLgdCode: z.number().int(),
  districtName: z.string(),
  location: z.object({ lat: z.number(), lng: z.number(), accuracyM: z.number().int() }).nullable(),
  gstStatus: gstStatusSchema,
  gstin: z.string().nullable(),
  verifiedAt: z.iso.datetime().nullable(),
  licences: z.array(
    z.object({
      id: z.uuid(),
      form: licenceFormSchema,
      licenceNo: z.string(),
      issuingState: z.string(),
      validFrom: isoDate.nullable(),
      validTo: isoDate,
      verificationStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'])
    })
  ),
  pharmacists: z.array(
    z.object({
      id: z.uuid(),
      fullName: z.string(),
      councilState: z.string(),
      registrationNo: z.string(),
      membershipId: z.uuid().nullable(),
      active: z.boolean(),
      verificationStatus: z.enum(['PENDING', 'VERIFIED', 'REJECTED', 'EXPIRED'])
    })
  ),
  onboarding: z.object({
    missing: z.array(onboardingRequirementSchema),
    canSubmit: z.boolean(),
    openRequest: verificationRequestSchema.nullable()
  })
});
export type ShopDetail = z.infer<typeof shopDetailSchema>;

// ── Ops verification ───────────────────────────────────────────────────────

export const reviewBodySchema = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('RECOMMEND_APPROVAL'), verifiedVia: verifiedViaSchema, note: text(500).optional() }),
  z.object({ decision: z.literal('REJECT'), reason: text(500) })
]);

export const rejectBodySchema = z.object({ reason: text(500) });

export const verificationQueueItemSchema = z.object({
  id: z.uuid(),
  shopId: z.uuid(),
  shopName: z.string(),
  stateCode: z.string(),
  districtLgdCode: z.number().int(),
  state: z.enum(['SUBMITTED', 'RECOMMENDED']),
  submittedAt: z.iso.datetime(),
  reviewedBy: z.uuid().nullable()
});
