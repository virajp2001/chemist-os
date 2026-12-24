-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "sync";

-- CreateEnum
CREATE TYPE "sync"."op_outcome" AS ENUM ('APPLIED', 'REJECTED');

-- CreateTable
CREATE TABLE "sync"."device" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "last_membership_id" UUID NOT NULL,
    "app_version" VARCHAR(32),
    "first_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_push_at" TIMESTAMPTZ(3),
    "last_pull_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "device_pkey" PRIMARY KEY ("shop_id","id")
);

-- CreateTable
CREATE TABLE "sync"."op_log" (
    "shop_id" UUID NOT NULL,
    "op_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "payload_hash" BYTEA NOT NULL,
    "hlc" VARCHAR(64) NOT NULL,
    "outcome" "sync"."op_outcome" NOT NULL,
    "code" VARCHAR(64),
    "message" VARCHAR(300),
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "result" JSONB,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "op_log_pkey" PRIMARY KEY ("shop_id","op_id")
);

-- CreateTable
CREATE TABLE "sync"."change_log" (
    "shop_id" UUID NOT NULL,
    "id" BIGSERIAL NOT NULL,
    "txid" xid8 NOT NULL DEFAULT pg_current_xact_id(),
    "entity" VARCHAR(40) NOT NULL,
    "entity_id" UUID NOT NULL,
    "op" VARCHAR(6) NOT NULL,
    "data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_log_pkey" PRIMARY KEY ("shop_id","id")
);

-- CreateIndex
CREATE INDEX "op_log_shop_id_device_id_received_at_idx" ON "sync"."op_log"("shop_id", "device_id", "received_at");

-- CreateIndex
CREATE INDEX "change_log_shop_id_txid_id_idx" ON "sync"."change_log"("shop_id", "txid", "id");


-- ───────────── Part 2: hand-written (tenancy, grants, change capture) ─────────────

-- Append-only rules: an op's outcome and a feed row are never changed after they are written.
ALTER TABLE "sync"."op_log" ALTER COLUMN "flags" SET NOT NULL;

REVOKE ALL ON SCHEMA sync FROM PUBLIC;
GRANT USAGE ON SCHEMA sync TO chemist_app;
GRANT SELECT, INSERT ON sync.device TO chemist_app;
-- The app records activity only; revoking a device is an ops action and cannot be undone by the app.
GRANT UPDATE (last_membership_id, app_version, last_push_at, last_pull_at) ON sync.device TO chemist_app;
GRANT SELECT, INSERT ON sync.op_log TO chemist_app;
-- Feed position (id, txid) always comes from the defaults; the app cannot place a row behind a cursor.
GRANT SELECT ON sync.change_log TO chemist_app;
GRANT INSERT (shop_id, entity, entity_id, op, data) ON sync.change_log TO chemist_app;
GRANT USAGE ON SEQUENCE sync.change_log_id_seq TO chemist_app;

ALTER TABLE sync.device ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync.device FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sync.device
  USING (shop_id = platform.current_shop_id())
  WITH CHECK (shop_id = platform.current_shop_id());

ALTER TABLE sync.op_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync.op_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sync.op_log
  USING (shop_id = platform.current_shop_id())
  WITH CHECK (shop_id = platform.current_shop_id());

ALTER TABLE sync.change_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync.change_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sync.change_log
  USING (shop_id = platform.current_shop_id())
  WITH CHECK (shop_id = platform.current_shop_id());

-- Only the listed columns of a row ever reach devices (allow-list: a column added later stays private
-- until it is added here on purpose).
CREATE FUNCTION sync.pick(row_data jsonb, keep text[]) RETURNS jsonb
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  SET search_path = pg_catalog, pg_temp
AS $$ SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(row_data) WHERE key = ANY (keep) $$;
REVOKE ALL ON FUNCTION sync.pick(jsonb, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sync.pick(jsonb, text[]) TO chemist_app;

-- Change capture. Runs as the writing role inside its transaction, so a feed row commits or rolls back
-- with the change itself, and RLS makes sure it lands in the writing shop's feed only.
-- Arguments: shop id column, entity name, then the columns devices may see. An UPDATE that changes none
-- of those columns writes nothing.
CREATE FUNCTION sync.capture_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  shop_col text := TG_ARGV[0];
  entity_name text := TG_ARGV[1];
  keep text[] := TG_ARGV[2:TG_NARGS - 1];
  new_data jsonb;
  row_data jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    row_data := to_jsonb(OLD);
    INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
    VALUES ((row_data ->> shop_col)::uuid, entity_name, (row_data ->> 'id')::uuid, 'DELETE', NULL);
    RETURN OLD;
  END IF;

  row_data := to_jsonb(NEW);
  new_data := sync.pick(row_data, keep);
  IF TG_OP = 'UPDATE' AND new_data = sync.pick(to_jsonb(OLD), keep) THEN
    RETURN NEW;
  END IF;
  INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
  VALUES ((row_data ->> shop_col)::uuid, entity_name, (row_data ->> 'id')::uuid, 'UPSERT', new_data);
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION sync.capture_change() FROM PUBLIC;

CREATE TRIGGER sync_capture AFTER INSERT OR UPDATE OR DELETE ON shop.shop
  FOR EACH ROW EXECUTE FUNCTION sync.capture_change('id', 'shop',
    'id', 'name', 'status', 'tier', 'address_line', 'pincode', 'state_code', 'district_lgd_code',
    'location_accuracy_m', 'timezone', 'gst_status', 'gstin', 'verified_at', 'created_at');
CREATE TRIGGER sync_capture AFTER INSERT OR UPDATE OR DELETE ON identity.shop_membership
  FOR EACH ROW EXECUTE FUNCTION sync.capture_change('shop_id', 'membership',
    'shop_id', 'id', 'person_id', 'role', 'active', 'created_at');
CREATE TRIGGER sync_capture AFTER INSERT OR UPDATE OR DELETE ON shop.pharmacist
  FOR EACH ROW EXECUTE FUNCTION sync.capture_change('shop_id', 'pharmacist',
    'shop_id', 'id', 'full_name', 'council_state', 'registration_no', 'membership_id', 'active',
    'verification_status', 'verified_at', 'created_at');
CREATE TRIGGER sync_capture AFTER INSERT OR UPDATE OR DELETE ON shop.drug_licence
  FOR EACH ROW EXECUTE FUNCTION sync.capture_change('shop_id', 'drug_licence',
    'shop_id', 'id', 'form', 'licence_no', 'issuing_state', 'valid_from', 'valid_to', 'verification_status',
    'verified_at', 'verified_via', 'created_at');

-- Seed the feed with rows that existed before capture started, so a first sync gets them.
-- The source tables FORCE row-level security, which also filters their owner when it is not a superuser
-- (as in production), so FORCE is lifted for the copy and restored straight after. The whole migration is
-- one transaction, and the check at the end aborts it if FORCE is not back or a row was missed.
ALTER TABLE shop.shop NO FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.shop_membership NO FORCE ROW LEVEL SECURITY;
ALTER TABLE shop.pharmacist NO FORCE ROW LEVEL SECURITY;
ALTER TABLE shop.drug_licence NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sync.change_log NO FORCE ROW LEVEL SECURITY;

INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
SELECT s.id, 'shop', s.id, 'UPSERT', sync.pick(to_jsonb(s), ARRAY['id', 'name', 'status', 'tier', 'address_line',
  'pincode', 'state_code', 'district_lgd_code', 'location_accuracy_m', 'timezone', 'gst_status', 'gstin',
  'verified_at', 'created_at'])
FROM shop.shop s;
INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
SELECT m.shop_id, 'membership', m.id, 'UPSERT',
  sync.pick(to_jsonb(m), ARRAY['shop_id', 'id', 'person_id', 'role', 'active', 'created_at'])
FROM identity.shop_membership m;
INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
SELECT p.shop_id, 'pharmacist', p.id, 'UPSERT', sync.pick(to_jsonb(p), ARRAY['shop_id', 'id', 'full_name',
  'council_state', 'registration_no', 'membership_id', 'active', 'verification_status', 'verified_at', 'created_at'])
FROM shop.pharmacist p;
INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
SELECT l.shop_id, 'drug_licence', l.id, 'UPSERT', sync.pick(to_jsonb(l), ARRAY['shop_id', 'id', 'form',
  'licence_no', 'issuing_state', 'valid_from', 'valid_to', 'verification_status', 'verified_at', 'verified_via',
  'created_at'])
FROM shop.drug_licence l;

ALTER TABLE shop.shop FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.shop_membership FORCE ROW LEVEL SECURITY;
ALTER TABLE shop.pharmacist FORCE ROW LEVEL SECURITY;
ALTER TABLE shop.drug_licence FORCE ROW LEVEL SECURITY;
ALTER TABLE sync.change_log FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  unforced int;
  source_rows bigint;
  feed_rows bigint;
BEGIN
  SELECT count(*) INTO unforced FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE (n.nspname, c.relname) IN (('shop', 'shop'), ('identity', 'shop_membership'), ('shop', 'pharmacist'),
    ('shop', 'drug_licence'), ('sync', 'change_log'), ('sync', 'op_log'), ('sync', 'device'))
    AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
  IF unforced <> 0 THEN
    RAISE EXCEPTION 'row-level security is not enabled and forced on % table(s)', unforced;
  END IF;
  ALTER TABLE shop.shop NO FORCE ROW LEVEL SECURITY; -- counting as owner needs the same lift, inside this block
  ALTER TABLE identity.shop_membership NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE shop.pharmacist NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE shop.drug_licence NO FORCE ROW LEVEL SECURITY;
  ALTER TABLE sync.change_log NO FORCE ROW LEVEL SECURITY;
  SELECT (SELECT count(*) FROM shop.shop) + (SELECT count(*) FROM identity.shop_membership)
       + (SELECT count(*) FROM shop.pharmacist) + (SELECT count(*) FROM shop.drug_licence) INTO source_rows;
  SELECT count(*) INTO feed_rows FROM sync.change_log;
  ALTER TABLE shop.shop FORCE ROW LEVEL SECURITY;
  ALTER TABLE identity.shop_membership FORCE ROW LEVEL SECURITY;
  ALTER TABLE shop.pharmacist FORCE ROW LEVEL SECURITY;
  ALTER TABLE shop.drug_licence FORCE ROW LEVEL SECURITY;
  ALTER TABLE sync.change_log FORCE ROW LEVEL SECURITY;
  IF feed_rows <> source_rows THEN
    RAISE EXCEPTION 'feed seed copied % rows, expected %', feed_rows, source_rows;
  END IF;
END
$$;
