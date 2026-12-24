-- AlterEnum (the new values are only compared as text below, so using them in this transaction is safe)
ALTER TYPE "identity"."ops_role" ADD VALUE IF NOT EXISTS 'REGULATORY_EDITOR';
ALTER TYPE "identity"."ops_role" ADD VALUE IF NOT EXISTS 'REGULATORY_APPROVER';

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "catalog";

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "regulatory";

-- CreateEnum
CREATE TYPE "catalog"."schedule_class" AS ENUM ('OTC', 'G', 'H', 'H1', 'X', 'NDPS', 'C', 'C1', 'LICENSED_SELLER_ONLY', 'RESTRICTED_FDC', 'BANNED');

-- CreateEnum
CREATE TYPE "catalog"."assignment_target" AS ENUM ('SUBSTANCE', 'GENERIC', 'BRAND');

-- CreateEnum
CREATE TYPE "catalog"."release_type" AS ENUM ('IR', 'SR', 'ER', 'MR', 'DR');

-- CreateEnum
CREATE TYPE "catalog"."product_class" AS ENUM ('DRUG', 'DEVICE', 'COSMETIC', 'FOOD_NUTRA', 'AYUSH', 'FMCG');

-- CreateEnum
CREATE TYPE "catalog"."pack_type" AS ENUM ('STRIP', 'BOTTLE', 'TUBE', 'VIAL', 'BOX', 'UNIT');

-- CreateEnum
CREATE TYPE "catalog"."base_unit" AS ENUM ('TAB', 'CAP', 'ML', 'G', 'UNIT');

-- CreateEnum
CREATE TYPE "catalog"."storage_condition" AS ENUM ('ROOM', 'COOL', 'FRIDGE_2_8', 'FROZEN');

-- CreateEnum
CREATE TYPE "catalog"."ndps_class" AS ENUM ('NONE', 'NARCOTIC', 'PSYCHOTROPIC');

-- CreateEnum
CREATE TYPE "catalog"."catalog_source" AS ENUM ('CDCI', 'NDR', 'NPPA', 'JA', 'CURATOR', 'TEST');

-- CreateEnum
CREATE TYPE "catalog"."brand_status" AS ENUM ('ACTIVE', 'DISCONTINUED');

-- CreateEnum
CREATE TYPE "regulatory"."change_state" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "regulatory"."channel" AS ENUM ('COUNTER', 'RESERVE', 'DELIVERY', 'PUBLIC_SEARCH', 'REMINDER', 'ADS');

-- CreateEnum
CREATE TYPE "regulatory"."policy_action" AS ENUM ('ALLOW', 'ALLOW_RX_CHECK', 'HIDE', 'BLOCK');

-- CreateTable
CREATE TABLE "catalog"."substance" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "inn_name" VARCHAR(200) NOT NULL,
    "synonyms" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ndps_class" "catalog"."ndps_class" NOT NULL DEFAULT 'NONE',
    "source" "catalog"."catalog_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "substance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."generic_product" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "dose_form" VARCHAR(60) NOT NULL,
    "release_type" "catalog"."release_type" NOT NULL,
    "route" VARCHAR(40) NOT NULL,
    "nti" BOOLEAN NOT NULL DEFAULT false,
    "composition_key" VARCHAR(400) NOT NULL,
    "source" "catalog"."catalog_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "generic_product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."generic_ingredient" (
    "generic_product_id" UUID NOT NULL,
    "substance_id" UUID NOT NULL,
    "strength_value" VARCHAR(32) NOT NULL,
    "strength_unit" VARCHAR(16) NOT NULL,

    CONSTRAINT "generic_ingredient_pkey" PRIMARY KEY ("generic_product_id","substance_id")
);

-- CreateTable
CREATE TABLE "catalog"."brand_product" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "generic_product_id" UUID,
    "brand_name" VARCHAR(200) NOT NULL,
    "manufacturer" VARCHAR(200) NOT NULL,
    "product_class" "catalog"."product_class" NOT NULL DEFAULT 'DRUG',
    "pack_type" "catalog"."pack_type" NOT NULL,
    "units_per_pack" INTEGER NOT NULL,
    "base_unit" "catalog"."base_unit" NOT NULL,
    "divisible" BOOLEAN NOT NULL DEFAULT false,
    "hsn" VARCHAR(8),
    "gtins" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "storage" "catalog"."storage_condition" NOT NULL DEFAULT 'ROOM',
    "status" "catalog"."brand_status" NOT NULL DEFAULT 'ACTIVE',
    "source" "catalog"."catalog_source" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "brand_product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."schedule_assignment" (
    "id" UUID NOT NULL,
    "target_type" "catalog"."assignment_target" NOT NULL,
    "target_id" UUID NOT NULL,
    "class" "catalog"."schedule_class" NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "notification_ref" VARCHAR(200) NOT NULL,
    "state" "regulatory"."change_state" NOT NULL DEFAULT 'PROPOSED',
    "proposed_by" UUID,
    "proposed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "reject_reason" VARCHAR(500),
    "supersedes_id" UUID,

    CONSTRAINT "schedule_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog"."tax_rate" (
    "id" UUID NOT NULL,
    "brand_product_id" UUID,
    "hsn" VARCHAR(8) NOT NULL,
    "gst_rate_bp" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "notification_ref" VARCHAR(200) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regulatory"."channel_policy" (
    "id" UUID NOT NULL,
    "rule_key" VARCHAR(32) NOT NULL,
    "channel" "regulatory"."channel" NOT NULL,
    "action" "regulatory"."policy_action" NOT NULL,
    "state_code" VARCHAR(3),
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "flag_key" VARCHAR(60),
    "notification_ref" VARCHAR(200) NOT NULL,
    "state" "regulatory"."change_state" NOT NULL DEFAULT 'PROPOSED',
    "proposed_by" UUID,
    "proposed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "reject_reason" VARCHAR(500),
    "supersedes_id" UUID,

    CONSTRAINT "channel_policy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regulatory"."kill_switch" (
    "id" UUID NOT NULL,
    "flag_key" VARCHAR(60) NOT NULL,
    "state_code" VARCHAR(3),
    "reason" VARCHAR(500) NOT NULL,
    "engaged_by" UUID,
    "engaged_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "release_requested_by" UUID,
    "release_requested_at" TIMESTAMPTZ(3),
    "released_by" UUID,
    "released_at" TIMESTAMPTZ(3),

    CONSTRAINT "kill_switch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "substance_code_key" ON "catalog"."substance"("code");

-- CreateIndex
CREATE INDEX "substance_inn_name_trgm" ON "catalog"."substance" USING GIN ("inn_name" gin_trgm_ops);

-- CreateIndex
CREATE UNIQUE INDEX "generic_product_code_key" ON "catalog"."generic_product"("code");

-- CreateIndex
CREATE UNIQUE INDEX "generic_product_composition_key_key" ON "catalog"."generic_product"("composition_key");

-- CreateIndex
CREATE INDEX "generic_ingredient_substance_id_idx" ON "catalog"."generic_ingredient"("substance_id");

-- CreateIndex
CREATE UNIQUE INDEX "brand_product_code_key" ON "catalog"."brand_product"("code");

-- CreateIndex
CREATE INDEX "brand_product_generic_product_id_idx" ON "catalog"."brand_product"("generic_product_id");

-- CreateIndex
CREATE INDEX "brand_product_name_trgm" ON "catalog"."brand_product" USING GIN ("brand_name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "schedule_assignment_target_type_target_id_idx" ON "catalog"."schedule_assignment"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "schedule_assignment_state_proposed_at_idx" ON "catalog"."schedule_assignment"("state", "proposed_at");

-- CreateIndex
CREATE INDEX "tax_rate_hsn_idx" ON "catalog"."tax_rate"("hsn");

-- CreateIndex
CREATE INDEX "tax_rate_brand_product_id_idx" ON "catalog"."tax_rate"("brand_product_id");

-- CreateIndex
CREATE INDEX "channel_policy_state_proposed_at_idx" ON "regulatory"."channel_policy"("state", "proposed_at");

-- CreateIndex
CREATE INDEX "kill_switch_flag_key_idx" ON "regulatory"."kill_switch"("flag_key");

-- CreateIndex
CREATE INDEX "schedule_assignment_supersedes_id_idx" ON "catalog"."schedule_assignment"("supersedes_id");

-- CreateIndex
CREATE INDEX "channel_policy_supersedes_id_idx" ON "regulatory"."channel_policy"("supersedes_id");

-- AddForeignKey
ALTER TABLE "catalog"."schedule_assignment" ADD CONSTRAINT "schedule_assignment_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "catalog"."schedule_assignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regulatory"."channel_policy" ADD CONSTRAINT "channel_policy_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "regulatory"."channel_policy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."generic_ingredient" ADD CONSTRAINT "generic_ingredient_generic_product_id_fkey" FOREIGN KEY ("generic_product_id") REFERENCES "catalog"."generic_product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."generic_ingredient" ADD CONSTRAINT "generic_ingredient_substance_id_fkey" FOREIGN KEY ("substance_id") REFERENCES "catalog"."substance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."brand_product" ADD CONSTRAINT "brand_product_generic_product_id_fkey" FOREIGN KEY ("generic_product_id") REFERENCES "catalog"."generic_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."tax_rate" ADD CONSTRAINT "tax_rate_brand_product_id_fkey" FOREIGN KEY ("brand_product_id") REFERENCES "catalog"."brand_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regulatory"."channel_policy" ADD CONSTRAINT "channel_policy_state_code_fkey" FOREIGN KEY ("state_code") REFERENCES "ref"."state"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regulatory"."kill_switch" ADD CONSTRAINT "kill_switch_state_code_fkey" FOREIGN KEY ("state_code") REFERENCES "ref"."state"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Part 2: hand-written (integrity, maker-checker, grants, RLS, defaults) ─────────────

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ── Catalog integrity ──
ALTER TABLE catalog.brand_product
  ADD CONSTRAINT brand_units_positive CHECK (units_per_pack > 0),
  ADD CONSTRAINT brand_hsn_format CHECK (hsn IS NULL OR hsn ~ '^\d{4}(\d{2}){0,2}$');
ALTER TABLE catalog.generic_ingredient
  ADD CONSTRAINT ingredient_unit_canonical CHECK (strength_unit IN ('mg', 'ml', 'IU', 'percent', 'mg_per_ml')),
  ADD CONSTRAINT ingredient_value_decimal CHECK (strength_value ~ '^(0|[1-9]\d*)(\.\d*[1-9])?$' AND strength_value <> '0');
ALTER TABLE catalog.tax_rate
  ADD CONSTRAINT tax_rate_range CHECK (gst_rate_bp BETWEEN 0 AND 2800),
  ADD CONSTRAINT tax_hsn_format CHECK (hsn ~ '^\d{4}(\d{2}){0,2}$'),
  ADD CONSTRAINT tax_window CHECK (effective_to IS NULL OR effective_to > effective_from),
  ADD CONSTRAINT tax_dates_sane CHECK (effective_from >= DATE '2000-01-01' AND (effective_to IS NULL OR effective_to <= DATE '2100-01-01')),
  -- one rate at a time per brand (brand rows), or per HSN code (brand-agnostic rows)
  ADD CONSTRAINT tax_no_overlap EXCLUDE USING gist (
    (coalesce(brand_product_id::text, 'hsn:' || hsn)) WITH =,
    daterange(effective_from, effective_to, '[)') WITH &&);

-- ── Maker-checker rules, enforced by the database as well as the API ──
-- Rows set by a migration (system) have no proposer. A person's proposal needs a different person to decide it.
ALTER TABLE catalog.schedule_assignment
  ADD CONSTRAINT assignment_window CHECK (effective_to IS NULL OR effective_to > effective_from),
  ADD CONSTRAINT assignment_dates_sane CHECK (effective_from >= DATE '2000-01-01' AND (effective_to IS NULL OR effective_to <= DATE '2100-01-01')),
  ADD CONSTRAINT assignment_decision CHECK (
    (state = 'PROPOSED' AND decided_by IS NULL AND decided_at IS NULL AND reject_reason IS NULL)
    OR (state = 'APPROVED' AND decided_at IS NOT NULL AND reject_reason IS NULL
        AND (proposed_by IS NULL OR decided_by IS NOT NULL))
    OR (state = 'REJECTED' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reject_reason IS NOT NULL)),
  ADD CONSTRAINT assignment_four_eyes CHECK (decided_by IS NULL OR proposed_by IS NULL OR decided_by <> proposed_by),
  ADD CONSTRAINT assignment_no_overlap EXCLUDE USING gist (
    target_id WITH =, class WITH =, daterange(effective_from, effective_to, '[)') WITH &&)
    WHERE (state = 'APPROVED') DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE regulatory.channel_policy
  ADD CONSTRAINT policy_rule_key CHECK (rule_key IN ('OTC', 'G', 'H', 'H1', 'X', 'NDPS', 'C', 'C1',
    'LICENSED_SELLER_ONLY', 'RESTRICTED_FDC', 'BANNED', 'UNCLASSIFIED')),
  ADD CONSTRAINT policy_flag_key CHECK (flag_key IS NULL OR flag_key ~ '^[a-z][a-z0-9_.:-]{1,59}$'),
  ADD CONSTRAINT policy_window CHECK (effective_to IS NULL OR effective_to > effective_from),
  ADD CONSTRAINT policy_dates_sane CHECK (effective_from >= DATE '2000-01-01' AND (effective_to IS NULL OR effective_to <= DATE '2100-01-01')),
  ADD CONSTRAINT policy_decision CHECK (
    (state = 'PROPOSED' AND decided_by IS NULL AND decided_at IS NULL AND reject_reason IS NULL)
    OR (state = 'APPROVED' AND decided_at IS NOT NULL AND reject_reason IS NULL
        AND (proposed_by IS NULL OR decided_by IS NOT NULL))
    OR (state = 'REJECTED' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reject_reason IS NOT NULL)),
  ADD CONSTRAINT policy_four_eyes CHECK (decided_by IS NULL OR proposed_by IS NULL OR decided_by <> proposed_by),
  ADD CONSTRAINT policy_no_overlap EXCLUDE USING gist (
    rule_key WITH =, channel WITH =, (coalesce(state_code, '*')) WITH =,
    daterange(effective_from, effective_to, '[)') WITH &&)
    WHERE (state = 'APPROVED') DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE regulatory.kill_switch
  ADD CONSTRAINT kill_switch_key CHECK (flag_key ~ '^[a-z][a-z0-9_.:-]{1,59}$' OR flag_key ~ '^channel:[A-Z_]{3,20}$'),
  ADD CONSTRAINT kill_switch_release_flow CHECK (
    (released_at IS NULL OR (release_requested_at IS NOT NULL AND released_by IS NOT NULL))
    AND (release_requested_at IS NULL) = (release_requested_by IS NULL)),
  ADD CONSTRAINT kill_switch_four_eyes CHECK (released_by IS NULL OR released_by <> release_requested_by);
CREATE UNIQUE INDEX kill_switch_one_active ON regulatory.kill_switch (flag_key, (coalesce(state_code, '*')))
  WHERE released_at IS NULL;

-- ── Who may change what ──
CREATE FUNCTION platform.has_ops_role(wanted text) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog, pg_temp
  AS $$ SELECT EXISTS (
    SELECT 1 FROM identity.ops_role_grant g
    WHERE g.person_id = platform.current_ops_person_id() AND g.role::text = wanted AND g.revoked_at IS NULL
  ) $$;
GRANT EXECUTE ON FUNCTION platform.has_ops_role(text) TO chemist_app;

REVOKE ALL ON SCHEMA catalog, regulatory FROM PUBLIC;
GRANT USAGE ON SCHEMA catalog, regulatory TO chemist_app;
-- The catalog itself is loaded by the schema owner (import script); the API only reads it.
GRANT SELECT ON catalog.substance, catalog.generic_product, catalog.generic_ingredient, catalog.brand_product,
  catalog.tax_rate TO chemist_app;
-- Legal changes: proposed and decided through the ops API, never deleted (history is the audit trail).
GRANT SELECT, INSERT ON catalog.schedule_assignment, regulatory.channel_policy, regulatory.kill_switch TO chemist_app;
-- effective_to: only to end an approved rule when its approved successor takes over (guarded by trigger below).
GRANT UPDATE (state, decided_by, decided_at, reject_reason, effective_to)
  ON catalog.schedule_assignment, regulatory.channel_policy TO chemist_app;
GRANT UPDATE (release_requested_by, release_requested_at, released_by, released_at) ON regulatory.kill_switch
  TO chemist_app;

-- ── Default channel rules (R0 seed) ──
-- PROPOSED DEFAULTS pending sign-off by the regulatory pharmacist and the pharma lawyer (legal envelope,
-- architecture §A and §K). Conservative: anything not clearly allowed is blocked or hidden,
-- and unclassified items are blocked on every channel. Change them through the ops API (maker-checker).
INSERT INTO regulatory.channel_policy (id, rule_key, channel, action, effective_from, notification_ref, state, decided_at)
SELECT gen_random_uuid(), r.rule_key, r.channel::regulatory.channel, r.action::regulatory.policy_action,
  DATE '2026-01-01', 'R0 default (pending regulatory sign-off)', 'APPROVED', now()
FROM (VALUES
  ('OTC', 'COUNTER', 'ALLOW'), ('G', 'COUNTER', 'ALLOW'), ('H', 'COUNTER', 'ALLOW_RX_CHECK'),
  ('H1', 'COUNTER', 'ALLOW_RX_CHECK'), ('X', 'COUNTER', 'BLOCK'), ('NDPS', 'COUNTER', 'BLOCK'),
  ('C', 'COUNTER', 'ALLOW_RX_CHECK'), ('C1', 'COUNTER', 'ALLOW_RX_CHECK'),
  ('LICENSED_SELLER_ONLY', 'COUNTER', 'ALLOW'), ('RESTRICTED_FDC', 'COUNTER', 'ALLOW_RX_CHECK'),
  ('BANNED', 'COUNTER', 'BLOCK'), ('UNCLASSIFIED', 'COUNTER', 'BLOCK'),

  ('OTC', 'RESERVE', 'ALLOW'), ('G', 'RESERVE', 'ALLOW'), ('H', 'RESERVE', 'ALLOW_RX_CHECK'),
  ('H1', 'RESERVE', 'BLOCK'), ('X', 'RESERVE', 'BLOCK'), ('NDPS', 'RESERVE', 'BLOCK'),
  ('C', 'RESERVE', 'BLOCK'), ('C1', 'RESERVE', 'BLOCK'), ('LICENSED_SELLER_ONLY', 'RESERVE', 'ALLOW'),
  ('RESTRICTED_FDC', 'RESERVE', 'BLOCK'), ('BANNED', 'RESERVE', 'BLOCK'), ('UNCLASSIFIED', 'RESERVE', 'BLOCK'),

  ('OTC', 'PUBLIC_SEARCH', 'ALLOW'), ('G', 'PUBLIC_SEARCH', 'ALLOW'), ('H', 'PUBLIC_SEARCH', 'ALLOW_RX_CHECK'),
  ('H1', 'PUBLIC_SEARCH', 'HIDE'), ('X', 'PUBLIC_SEARCH', 'HIDE'), ('NDPS', 'PUBLIC_SEARCH', 'HIDE'),
  ('C', 'PUBLIC_SEARCH', 'HIDE'), ('C1', 'PUBLIC_SEARCH', 'HIDE'), ('LICENSED_SELLER_ONLY', 'PUBLIC_SEARCH', 'ALLOW'),
  ('RESTRICTED_FDC', 'PUBLIC_SEARCH', 'HIDE'), ('BANNED', 'PUBLIC_SEARCH', 'HIDE'),
  ('UNCLASSIFIED', 'PUBLIC_SEARCH', 'HIDE'),

  ('OTC', 'DELIVERY', 'BLOCK'), ('G', 'DELIVERY', 'BLOCK'), ('H', 'DELIVERY', 'BLOCK'), ('H1', 'DELIVERY', 'BLOCK'),
  ('X', 'DELIVERY', 'BLOCK'), ('NDPS', 'DELIVERY', 'BLOCK'), ('C', 'DELIVERY', 'BLOCK'), ('C1', 'DELIVERY', 'BLOCK'),
  ('LICENSED_SELLER_ONLY', 'DELIVERY', 'BLOCK'), ('RESTRICTED_FDC', 'DELIVERY', 'BLOCK'),
  ('BANNED', 'DELIVERY', 'BLOCK'), ('UNCLASSIFIED', 'DELIVERY', 'BLOCK'),

  ('OTC', 'REMINDER', 'ALLOW'), ('G', 'REMINDER', 'ALLOW'), ('H', 'REMINDER', 'ALLOW'), ('H1', 'REMINDER', 'ALLOW'),
  ('X', 'REMINDER', 'BLOCK'), ('NDPS', 'REMINDER', 'BLOCK'), ('C', 'REMINDER', 'ALLOW'), ('C1', 'REMINDER', 'ALLOW'),
  ('LICENSED_SELLER_ONLY', 'REMINDER', 'ALLOW'), ('RESTRICTED_FDC', 'REMINDER', 'ALLOW'),
  ('BANNED', 'REMINDER', 'BLOCK'), ('UNCLASSIFIED', 'REMINDER', 'BLOCK'),

  ('OTC', 'ADS', 'BLOCK'), ('G', 'ADS', 'BLOCK'), ('H', 'ADS', 'BLOCK'), ('H1', 'ADS', 'BLOCK'), ('X', 'ADS', 'BLOCK'),
  ('NDPS', 'ADS', 'BLOCK'), ('C', 'ADS', 'BLOCK'), ('C1', 'ADS', 'BLOCK'), ('LICENSED_SELLER_ONLY', 'ADS', 'BLOCK'),
  ('RESTRICTED_FDC', 'ADS', 'BLOCK'), ('BANNED', 'ADS', 'BLOCK'), ('UNCLASSIFIED', 'ADS', 'BLOCK')
) AS r (rule_key, channel, action);

-- Channels that are not launched stay switched off nationally until a two-person release.
INSERT INTO regulatory.kill_switch (id, flag_key, reason) VALUES
  (gen_random_uuid(), 'channel:RESERVE', 'Not launched: reserve-and-pickup needs lawyer sign-off (R3)'),
  (gen_random_uuid(), 'channel:PUBLIC_SEARCH', 'Not launched: availability search needs lawyer sign-off (R3)'),
  (gen_random_uuid(), 'channel:DELIVERY', 'Not launched: delivery is gated to R5 under GSR 220(E)'),
  (gen_random_uuid(), 'channel:ADS', 'Blocked: no medicine promotion on the platform');

-- ── Transition guards (every role, including the owner): the only legal row changes ──
-- These protect against API bugs. They trust app.ops_person_id, which the API role sets per transaction, so they
-- do not stop an attacker who can run arbitrary SQL as the API role (architecture §B, S6 notes).
-- Rule rows (schedule_assignment, channel_policy):
--   * a proposal names the approved rule it supersedes only if the key matches and it starts inside that rule;
--   * PROPOSED -> APPROVED/REJECTED, decided by the current ops person, nothing else changed;
--   * APPROVED: only effective_to may be brought forward, not into the past, and only to the start of a successor
--     that the current ops person has just approved (approve the successor first; overlap is checked at commit);
--   * REJECTED rows never change.
--   * Timestamps are set here from the database clock, never taken from the caller.
CREATE FUNCTION regulatory.guard_rule_row() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $fn$
DECLARE
  me uuid := platform.current_ops_person_id();
  same_key boolean;
  target record;
  successor boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.proposed_at := now();
    IF NEW.state <> 'PROPOSED' THEN
      NEW.decided_at := now();
    END IF;
    IF NEW.supersedes_id IS NOT NULL THEN
      EXECUTE format('SELECT * FROM %I.%I WHERE id = $1', TG_TABLE_SCHEMA, TG_TABLE_NAME) INTO target USING NEW.supersedes_id;
      IF target IS NULL OR target.state <> 'APPROVED' THEN
        RAISE EXCEPTION 'superseded rule must be approved' USING ERRCODE = '23514';
      END IF;
      IF TG_TABLE_NAME = 'channel_policy' THEN
        same_key := to_jsonb(target)->>'rule_key' = to_jsonb(NEW)->>'rule_key'
          AND to_jsonb(target)->>'channel' = to_jsonb(NEW)->>'channel'
          AND to_jsonb(target)->>'state_code' IS NOT DISTINCT FROM to_jsonb(NEW)->>'state_code';
      ELSE
        same_key := to_jsonb(target)->>'target_type' = to_jsonb(NEW)->>'target_type'
          AND to_jsonb(target)->>'target_id' = to_jsonb(NEW)->>'target_id';
      END IF;
      IF NOT same_key OR NEW.effective_from <= target.effective_from
         OR (target.effective_to IS NOT NULL AND NEW.effective_from >= target.effective_to) THEN
        RAISE EXCEPTION 'successor must have the same key and start inside the superseded rule' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.supersedes_id IS DISTINCT FROM OLD.supersedes_id
     OR NEW.proposed_by IS DISTINCT FROM OLD.proposed_by OR NEW.proposed_at IS DISTINCT FROM OLD.proposed_at
     OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
     OR NEW.notification_ref IS DISTINCT FROM OLD.notification_ref
     OR to_jsonb(NEW) - ARRAY['state', 'decided_by', 'decided_at', 'reject_reason', 'effective_to']
        IS DISTINCT FROM to_jsonb(OLD) - ARRAY['state', 'decided_by', 'decided_at', 'reject_reason', 'effective_to'] THEN
    RAISE EXCEPTION 'rule content cannot change' USING ERRCODE = '42501';
  END IF;

  IF OLD.state = 'PROPOSED' THEN
    IF NEW.state = 'PROPOSED' OR NEW.effective_to IS DISTINCT FROM OLD.effective_to
       OR me IS NULL OR NEW.decided_by IS DISTINCT FROM me THEN
      RAISE EXCEPTION 'a proposal can only be decided, by the current ops person' USING ERRCODE = '42501';
    END IF;
    NEW.decided_at := now();
    RETURN NEW;
  END IF;

  IF OLD.state = 'APPROVED' THEN
    IF NEW.state <> 'APPROVED' OR NEW.decided_by IS DISTINCT FROM OLD.decided_by
       OR NEW.decided_at IS DISTINCT FROM OLD.decided_at OR NEW.reject_reason IS DISTINCT FROM OLD.reject_reason THEN
      RAISE EXCEPTION 'an approved rule cannot be re-decided' USING ERRCODE = '42501';
    END IF;
    IF NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
      IF NEW.effective_to IS NULL OR (OLD.effective_to IS NOT NULL AND NEW.effective_to >= OLD.effective_to)
         OR NEW.effective_to < (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
        RAISE EXCEPTION 'an approved rule can only be ended earlier, and not in the past' USING ERRCODE = '42501';
      END IF;
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I WHERE supersedes_id = $1 AND state = %L
                        AND effective_from = $2 AND decided_by = $3)',
                     TG_TABLE_SCHEMA, TG_TABLE_NAME, 'APPROVED')
        INTO successor USING OLD.id, NEW.effective_to, me;
      IF me IS NULL OR NOT successor THEN
        RAISE EXCEPTION 'an approved rule ends only when the current ops person has approved its successor'
          USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'a rejected proposal cannot change' USING ERRCODE = '42501';
END
$fn$;
CREATE TRIGGER guard_rule_row BEFORE INSERT OR UPDATE ON catalog.schedule_assignment
  FOR EACH ROW EXECUTE FUNCTION regulatory.guard_rule_row();
CREATE TRIGGER guard_rule_row BEFORE INSERT OR UPDATE ON regulatory.channel_policy
  FOR EACH ROW EXECUTE FUNCTION regulatory.guard_rule_row();

-- Kill switch: engaged now; release requested once by the current ops person, then approved by a different person
-- who holds REGULATORY_APPROVER; nothing else changes. Timestamps come from the database clock.
CREATE FUNCTION regulatory.guard_kill_switch() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $fn$
DECLARE
  me uuid := platform.current_ops_person_id();
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.engaged_at := now();
    NEW.release_requested_by := NULL;
    NEW.release_requested_at := NULL;
    NEW.released_by := NULL;
    NEW.released_at := NULL;
    RETURN NEW;
  END IF;
  IF to_jsonb(NEW) - ARRAY['release_requested_by', 'release_requested_at', 'released_by', 'released_at']
     IS DISTINCT FROM to_jsonb(OLD) - ARRAY['release_requested_by', 'release_requested_at', 'released_by', 'released_at']
     OR OLD.released_at IS NOT NULL OR me IS NULL THEN
    RAISE EXCEPTION 'kill switch cannot change this way' USING ERRCODE = '42501';
  END IF;
  IF OLD.release_requested_by IS NULL THEN
    -- the request step
    IF NEW.release_requested_by IS DISTINCT FROM me OR NEW.released_by IS NOT NULL OR NEW.released_at IS NOT NULL THEN
      RAISE EXCEPTION 'release must first be requested by the current ops person' USING ERRCODE = '42501';
    END IF;
    NEW.release_requested_at := now();
  ELSE
    -- the approval step
    IF NEW.release_requested_by IS DISTINCT FROM OLD.release_requested_by
       OR NEW.release_requested_at IS DISTINCT FROM OLD.release_requested_at
       OR NEW.released_by IS DISTINCT FROM me OR NEW.released_at IS NULL THEN
      RAISE EXCEPTION 'release must be approved by the current ops person' USING ERRCODE = '42501';
    END IF;
    IF NOT platform.has_ops_role('REGULATORY_APPROVER') THEN
      RAISE EXCEPTION 'only a regulatory approver can release a kill switch' USING ERRCODE = '42501';
    END IF;
    NEW.released_at := now();
  END IF;
  RETURN NEW;
END
$fn$;
CREATE TRIGGER guard_kill_switch BEFORE INSERT OR UPDATE ON regulatory.kill_switch
  FOR EACH ROW EXECUTE FUNCTION regulatory.guard_kill_switch();

-- ── Row-level security on the rule tables (after the seed: the owner is filtered too once FORCE is on) ──
ALTER TABLE catalog.schedule_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog.schedule_assignment FORCE ROW LEVEL SECURITY;
CREATE POLICY read_all ON catalog.schedule_assignment FOR SELECT USING (true);
CREATE POLICY ops_propose ON catalog.schedule_assignment FOR INSERT
  WITH CHECK (platform.has_ops_role('REGULATORY_EDITOR') AND state = 'PROPOSED'
    AND proposed_by = platform.current_ops_person_id());
CREATE POLICY ops_decide ON catalog.schedule_assignment FOR UPDATE
  USING (platform.has_ops_role('REGULATORY_APPROVER') AND state IN ('PROPOSED', 'APPROVED'))
  WITH CHECK (platform.has_ops_role('REGULATORY_APPROVER'));

ALTER TABLE regulatory.channel_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulatory.channel_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY read_all ON regulatory.channel_policy FOR SELECT USING (true);
CREATE POLICY ops_propose ON regulatory.channel_policy FOR INSERT
  WITH CHECK (platform.has_ops_role('REGULATORY_EDITOR') AND state = 'PROPOSED'
    AND proposed_by = platform.current_ops_person_id());
CREATE POLICY ops_decide ON regulatory.channel_policy FOR UPDATE
  USING (platform.has_ops_role('REGULATORY_APPROVER') AND state IN ('PROPOSED', 'APPROVED'))
  WITH CHECK (platform.has_ops_role('REGULATORY_APPROVER'));

ALTER TABLE regulatory.kill_switch ENABLE ROW LEVEL SECURITY;
ALTER TABLE regulatory.kill_switch FORCE ROW LEVEL SECURITY;
CREATE POLICY read_all ON regulatory.kill_switch FOR SELECT USING (true);
CREATE POLICY ops_engage ON regulatory.kill_switch FOR INSERT
  WITH CHECK ((platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'))
    AND engaged_by = platform.current_ops_person_id() AND released_at IS NULL AND release_requested_at IS NULL);
CREATE POLICY ops_release ON regulatory.kill_switch FOR UPDATE
  USING ((platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'))
    AND released_at IS NULL)
  WITH CHECK (platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'));
