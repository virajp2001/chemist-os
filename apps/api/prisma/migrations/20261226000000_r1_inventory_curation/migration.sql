-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "inventory";

-- CreateEnum
CREATE TYPE "catalog"."curation_state" AS ENUM ('PROPOSED', 'LINK_PROPOSED', 'LINKED', 'REJECTED');

-- CreateEnum
CREATE TYPE "catalog"."curation_reject_reason" AS ENUM ('NOT_A_MEDICINE', 'DUPLICATE', 'INSUFFICIENT_DETAIL', 'OTHER');

-- CreateTable
CREATE TABLE "inventory"."shop_sku" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "brand_product_id" UUID,
    "local_name" VARCHAR(200),
    "local_manufacturer" VARCHAR(200),
    "local_pack_label" VARCHAR(80),
    "units_per_pack" INTEGER NOT NULL,
    "base_unit" "catalog"."base_unit" NOT NULL,
    "rack" VARCHAR(40),
    "reorder_level_base" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_sku_pkey" PRIMARY KEY ("shop_id","id")
);

-- CreateTable
CREATE TABLE "catalog"."curation_item" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL,
    "shop_sku_id" UUID NOT NULL,
    "proposed_name" VARCHAR(200) NOT NULL,
    "proposed_manufacturer" VARCHAR(200),
    "proposed_pack_label" VARCHAR(80),
    "proposed_composition" VARCHAR(400),
    "gtin" VARCHAR(14),
    "units_per_pack" INTEGER NOT NULL,
    "base_unit" "catalog"."base_unit" NOT NULL,
    "state" "catalog"."curation_state" NOT NULL DEFAULT 'PROPOSED',
    "link_brand_product_id" UUID,
    "link_proposed_by" UUID,
    "link_proposed_at" TIMESTAMPTZ(3),
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "reject_reason" "catalog"."curation_reject_reason",
    "reject_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "curation_item_pkey" PRIMARY KEY ("shop_id","id")
);

-- CreateTable
CREATE TABLE "inventory"."sku_alias" (
    "shop_id" UUID NOT NULL,
    "alias_id" UUID NOT NULL,
    "sku_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sku_alias_pkey" PRIMARY KEY ("shop_id","alias_id")
);

-- CreateIndex
CREATE INDEX "shop_sku_brand_product_id_idx" ON "inventory"."shop_sku"("brand_product_id");

-- CreateIndex
CREATE INDEX "sku_alias_shop_id_sku_id_idx" ON "inventory"."sku_alias"("shop_id", "sku_id");

-- CreateIndex
CREATE INDEX "curation_item_id_idx" ON "catalog"."curation_item"("id");

-- CreateIndex
CREATE INDEX "curation_item_state_id_idx" ON "catalog"."curation_item"("state", "id");

-- CreateIndex
CREATE INDEX "curation_item_link_brand_product_id_idx" ON "catalog"."curation_item"("link_brand_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "curation_item_shop_id_shop_sku_id_key" ON "catalog"."curation_item"("shop_id", "shop_sku_id");

-- AddForeignKey
ALTER TABLE "inventory"."shop_sku" ADD CONSTRAINT "shop_sku_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shop"."shop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."shop_sku" ADD CONSTRAINT "shop_sku_brand_product_id_fkey" FOREIGN KEY ("brand_product_id") REFERENCES "catalog"."brand_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."shop_sku" ADD CONSTRAINT "shop_sku_shop_id_created_by_fkey" FOREIGN KEY ("shop_id", "created_by") REFERENCES "identity"."shop_membership"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."sku_alias" ADD CONSTRAINT "sku_alias_shop_id_sku_id_fkey" FOREIGN KEY ("shop_id", "sku_id") REFERENCES "inventory"."shop_sku"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."curation_item" ADD CONSTRAINT "curation_item_shop_id_shop_sku_id_fkey" FOREIGN KEY ("shop_id", "shop_sku_id") REFERENCES "inventory"."shop_sku"("shop_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog"."curation_item" ADD CONSTRAINT "curation_item_link_brand_product_id_fkey" FOREIGN KEY ("link_brand_product_id") REFERENCES "catalog"."brand_product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ───────────── Part 2: hand-written (integrity, guards, grants, RLS, change capture) ─────────────

-- ── Integrity ──
ALTER TABLE inventory.shop_sku
  -- Either a master brand pack or a shop-local name (a linked local item keeps its name for the record).
  ADD CONSTRAINT shop_sku_identity CHECK (brand_product_id IS NOT NULL OR local_name IS NOT NULL),
  ADD CONSTRAINT shop_sku_local_name_text CHECK (local_name IS NULL OR btrim(local_name) <> ''),
  ADD CONSTRAINT shop_sku_units_positive CHECK (units_per_pack > 0),
  ADD CONSTRAINT shop_sku_reorder_level CHECK (reorder_level_base >= 0);

-- Two devices adding the same item offline is normal: the commands merge onto the existing row, and these
-- indexes make sure a race between them still ends with one active row.
CREATE UNIQUE INDEX shop_sku_one_active_brand ON inventory.shop_sku (shop_id, brand_product_id)
  WHERE active AND brand_product_id IS NOT NULL;
-- Local items are the same item only with the same pack: "Benadryl" 100 ML and 50 ML are two items.
CREATE UNIQUE INDEX shop_sku_one_active_local_name
  ON inventory.shop_sku (shop_id, lower(local_name), units_per_pack, base_unit)
  WHERE active AND brand_product_id IS NULL;

-- A merge alias never points at itself (the device id was not taken), so resolution is one hop.
ALTER TABLE inventory.sku_alias
  ADD CONSTRAINT sku_alias_not_self CHECK (alias_id <> sku_id);

ALTER TABLE catalog.curation_item
  ADD CONSTRAINT curation_units_positive CHECK (units_per_pack > 0),
  ADD CONSTRAINT curation_gtin_format CHECK (gtin IS NULL OR gtin ~ '^\d{8,14}$'),
  ADD CONSTRAINT curation_flow CHECK (
    (state = 'PROPOSED' AND link_brand_product_id IS NULL AND link_proposed_by IS NULL AND link_proposed_at IS NULL
      AND decided_by IS NULL AND decided_at IS NULL AND reject_reason IS NULL AND reject_note IS NULL)
    OR (state = 'LINK_PROPOSED' AND link_brand_product_id IS NOT NULL AND link_proposed_by IS NOT NULL
      AND link_proposed_at IS NOT NULL AND decided_by IS NULL AND decided_at IS NULL AND reject_reason IS NULL
      AND reject_note IS NULL)
    OR (state = 'LINKED' AND link_brand_product_id IS NOT NULL AND link_proposed_by IS NOT NULL
      AND link_proposed_at IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL
      AND reject_reason IS NULL AND reject_note IS NULL)
    OR (state = 'REJECTED' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND reject_reason IS NOT NULL)),
  -- Four eyes: the person who approves a link is never the person who proposed it.
  ADD CONSTRAINT curation_four_eyes CHECK (state <> 'LINKED' OR decided_by <> link_proposed_by);

-- ── Transition guards (every role, including the owner) ──
-- Like the S6 rule guards, these protect against API bugs. They trust app.ops_person_id, which the API sets per
-- transaction only on /ops routes after checking the role; the role is re-checked here from the grants table.

-- Shop items: what an item is (brand or local details, pack size, creator) never changes. Rack, reorder level and
-- the active flag change through sync commands. The brand is set once, from NULL, and only in the transaction in
-- which the current ops person approved the curation link for exactly this item and brand.
-- A master pack's size always comes from the catalogue, never from the device. Timestamps come from the database.
CREATE FUNCTION inventory.guard_shop_sku() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $fn$
DECLARE
  brand record;
  fixed text[] := ARRAY['brand_product_id', 'rack', 'reorder_level_base', 'active', 'updated_at'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- An id that was merged onto another item keeps meaning that item (inventory.sku_alias); it is never reused.
    IF EXISTS (SELECT 1 FROM inventory.sku_alias a WHERE a.shop_id = NEW.shop_id AND a.alias_id = NEW.id) THEN
      RAISE EXCEPTION 'this item id was merged onto another item' USING ERRCODE = '23505';
    END IF;
    NEW.created_at := now();
    NEW.updated_at := NEW.created_at;
    IF NEW.brand_product_id IS NOT NULL THEN
      SELECT b.status, b.units_per_pack, b.base_unit INTO brand FROM catalog.brand_product b
      WHERE b.id = NEW.brand_product_id;
      IF NOT FOUND OR brand.status::text <> 'ACTIVE' THEN
        RAISE EXCEPTION 'brand pack must exist and be active' USING ERRCODE = '23514';
      END IF;
      NEW.units_per_pack := brand.units_per_pack;
      NEW.base_unit := brand.base_unit;
    END IF;
    RETURN NEW;
  END IF;

  IF to_jsonb(NEW) - fixed IS DISTINCT FROM to_jsonb(OLD) - fixed THEN
    RAISE EXCEPTION 'what a shop item is cannot change' USING ERRCODE = '42501';
  END IF;

  IF NEW.brand_product_id IS DISTINCT FROM OLD.brand_product_id THEN
    IF OLD.brand_product_id IS NOT NULL OR NEW.brand_product_id IS NULL
       OR platform.current_ops_person_id() IS NULL
       OR NOT EXISTS (
         SELECT 1 FROM catalog.curation_item c
         WHERE c.shop_id = NEW.shop_id AND c.shop_sku_id = NEW.id AND c.state = 'LINKED'
           AND c.link_brand_product_id = NEW.brand_product_id
           AND c.decided_by = platform.current_ops_person_id()) THEN
      RAISE EXCEPTION 'a shop item gets its brand only from an approved curation link' USING ERRCODE = '42501';
    END IF;
    SELECT b.status, b.units_per_pack, b.base_unit INTO brand FROM catalog.brand_product b
    WHERE b.id = NEW.brand_product_id;
    IF NOT FOUND OR brand.status::text <> 'ACTIVE' OR brand.units_per_pack <> NEW.units_per_pack
       OR brand.base_unit <> NEW.base_unit THEN
      RAISE EXCEPTION 'the linked brand pack must be active and the same pack size' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF to_jsonb(NEW) - 'updated_at' IS DISTINCT FROM to_jsonb(OLD) - 'updated_at' THEN
    NEW.updated_at := greatest(now(), OLD.updated_at + interval '1 millisecond');
  ELSE
    NEW.updated_at := OLD.updated_at;
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION inventory.guard_shop_sku() FROM PUBLIC;
CREATE TRIGGER guard_shop_sku BEFORE INSERT OR UPDATE ON inventory.shop_sku
  FOR EACH ROW EXECUTE FUNCTION inventory.guard_shop_sku();

-- Curation items: what the shop proposed never changes. The state only moves forward:
--   PROPOSED -> LINK_PROPOSED   by a regulatory editor, as themselves;
--   LINK_PROPOSED -> LINKED     by a regulatory approver, as themselves, who is not the link proposer;
--   PROPOSED | LINK_PROPOSED -> REJECTED   by either regulatory role, as themselves, with a reason.
CREATE FUNCTION catalog.guard_curation_item() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $fn$
DECLARE
  me uuid := platform.current_ops_person_id();
  decision text[] := ARRAY['state', 'link_brand_product_id', 'link_proposed_by', 'link_proposed_at', 'decided_by',
    'decided_at', 'reject_reason', 'reject_note'];
  link_same boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state::text <> 'PROPOSED' OR NEW.link_brand_product_id IS NOT NULL OR NEW.link_proposed_by IS NOT NULL
       OR NEW.decided_by IS NOT NULL OR NEW.reject_reason IS NOT NULL OR NEW.reject_note IS NOT NULL THEN
      RAISE EXCEPTION 'a curation item starts as a plain proposal' USING ERRCODE = '23514';
    END IF;
    NEW.created_at := now();
    NEW.link_proposed_at := NULL;
    NEW.decided_at := NULL;
    RETURN NEW;
  END IF;

  IF to_jsonb(NEW) - decision IS DISTINCT FROM to_jsonb(OLD) - decision THEN
    RAISE EXCEPTION 'what the shop proposed cannot change' USING ERRCODE = '42501';
  END IF;
  IF me IS NULL THEN
    RAISE EXCEPTION 'only an ops person decides curation items' USING ERRCODE = '42501';
  END IF;
  link_same := NEW.link_brand_product_id IS NOT DISTINCT FROM OLD.link_brand_product_id
    AND NEW.link_proposed_by IS NOT DISTINCT FROM OLD.link_proposed_by
    AND NEW.link_proposed_at IS NOT DISTINCT FROM OLD.link_proposed_at;

  IF OLD.state::text = 'PROPOSED' AND NEW.state::text = 'LINK_PROPOSED' THEN
    IF NOT platform.has_ops_role('REGULATORY_EDITOR') OR NEW.link_brand_product_id IS NULL
       OR NEW.link_proposed_by IS DISTINCT FROM me THEN
      RAISE EXCEPTION 'a link is proposed by a regulatory editor, as themselves' USING ERRCODE = '42501';
    END IF;
    NEW.link_proposed_at := now();
    RETURN NEW;
  END IF;

  IF OLD.state::text = 'LINK_PROPOSED' AND NEW.state::text = 'LINKED' THEN
    IF NOT platform.has_ops_role('REGULATORY_APPROVER') OR NEW.decided_by IS DISTINCT FROM me OR NOT link_same THEN
      RAISE EXCEPTION 'a link is approved by a regulatory approver, as themselves' USING ERRCODE = '42501';
    END IF;
    IF me = OLD.link_proposed_by THEN
      RAISE EXCEPTION 'four eyes: the approver must be a different person from the link proposer'
        USING ERRCODE = '42501';
    END IF;
    NEW.decided_at := now();
    RETURN NEW;
  END IF;

  IF OLD.state::text IN ('PROPOSED', 'LINK_PROPOSED') AND NEW.state::text = 'REJECTED' THEN
    IF NOT (platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'))
       OR NEW.decided_by IS DISTINCT FROM me OR NEW.reject_reason IS NULL OR NOT link_same THEN
      RAISE EXCEPTION 'a curation item is rejected by a regulatory ops person, as themselves, with a reason'
        USING ERRCODE = '42501';
    END IF;
    NEW.decided_at := now();
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'a curation item only moves forward' USING ERRCODE = '42501';
END
$fn$;
REVOKE ALL ON FUNCTION catalog.guard_curation_item() FROM PUBLIC;
CREATE TRIGGER guard_curation_item BEFORE INSERT OR UPDATE ON catalog.curation_item
  FOR EACH ROW EXECUTE FUNCTION catalog.guard_curation_item();

-- ── Grants ──
REVOKE ALL ON SCHEMA inventory FROM PUBLIC;
GRANT USAGE ON SCHEMA inventory TO chemist_app;
-- Items are never deleted (stock, bills and registers will point at them); deactivate instead.
GRANT SELECT, INSERT ON inventory.shop_sku TO chemist_app;
GRANT UPDATE (brand_product_id, rack, reorder_level_base, active) ON inventory.shop_sku TO chemist_app;
-- Merge aliases are append-only: once a device has been told an id was merged, it must keep resolving the same way.
GRANT SELECT, INSERT ON inventory.sku_alias TO chemist_app;
GRANT SELECT, INSERT ON catalog.curation_item TO chemist_app;
GRANT UPDATE (state, link_brand_product_id, link_proposed_by, link_proposed_at, decided_by, decided_at, reject_reason,
  reject_note) ON catalog.curation_item TO chemist_app;

-- ── Row-level security ──
ALTER TABLE inventory.shop_sku ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.shop_sku FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON inventory.shop_sku
  USING (shop_id = platform.current_shop_id())
  WITH CHECK (shop_id = platform.current_shop_id());

ALTER TABLE inventory.sku_alias ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory.sku_alias FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON inventory.sku_alias
  USING (shop_id = platform.current_shop_id())
  WITH CHECK (shop_id = platform.current_shop_id());

-- The catalogue team sees a shop's unlinked (local) items, read only, to know whether an open proposal still matters.
CREATE POLICY ops_curation_read ON inventory.shop_sku FOR SELECT
  USING (brand_product_id IS NULL
    AND (platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER')));

-- What the ops queue shows and may act on: items of verified (ACTIVE) shops only, so self-registered shops cannot
-- flood it, and open items only while their shop item is still active (a deactivated local item drops out of the
-- queue, and comes back if it is reactivated). Runs as the caller, so each table's own policies apply.
CREATE FUNCTION catalog.curation_in_queue(p_shop uuid, p_sku uuid, p_state catalog.curation_state) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog, pg_temp
  AS $fn$
    SELECT EXISTS (SELECT 1 FROM shop.shop s WHERE s.id = p_shop AND s.status::text = 'ACTIVE')
      AND (p_state::text NOT IN ('PROPOSED', 'LINK_PROPOSED')
        OR EXISTS (SELECT 1 FROM inventory.shop_sku k WHERE k.shop_id = p_shop AND k.id = p_sku AND k.active))
  $fn$;
REVOKE ALL ON FUNCTION catalog.curation_in_queue(uuid, uuid, catalog.curation_state) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION catalog.curation_in_queue(uuid, uuid, catalog.curation_state) TO chemist_app;

-- A shop proposes and reads its own items; it can never decide them. Ops roles read the queue and decide.
ALTER TABLE catalog.curation_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog.curation_item FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_read ON catalog.curation_item FOR SELECT
  USING (shop_id = platform.current_shop_id());
CREATE POLICY shop_propose ON catalog.curation_item FOR INSERT
  WITH CHECK (shop_id = platform.current_shop_id() AND state = 'PROPOSED');
CREATE POLICY ops_read ON catalog.curation_item FOR SELECT
  USING ((platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'))
    AND catalog.curation_in_queue(shop_id, shop_sku_id, state));
CREATE POLICY ops_decide ON catalog.curation_item FOR UPDATE
  USING ((platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'))
    AND state IN ('PROPOSED', 'LINK_PROPOSED')
    AND catalog.curation_in_queue(shop_id, shop_sku_id, state))
  WITH CHECK (platform.has_ops_role('REGULATORY_EDITOR') OR platform.has_ops_role('REGULATORY_APPROVER'));

-- ── Change capture: shop items reach the shop's devices (allow-list = contracts shopSkuFeedRowSchema) ──
-- The table is new, so there is nothing to seed into the feed. inventory.sku_alias is deliberately not captured: a
-- device learns about a merge from the push result of its own add, and other devices never saw the alias id.
CREATE TRIGGER sync_capture AFTER INSERT OR UPDATE OR DELETE ON inventory.shop_sku
  FOR EACH ROW EXECUTE FUNCTION sync.capture_change('shop_id', 'shop_sku',
    'shop_id', 'id', 'brand_product_id', 'local_name', 'local_manufacturer', 'local_pack_label', 'units_per_pack',
    'base_unit', 'rack', 'reorder_level_base', 'active', 'created_at', 'updated_at');

DO $$
DECLARE
  unforced int;
BEGIN
  SELECT count(*) INTO unforced FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE (n.nspname, c.relname) IN (('inventory', 'shop_sku'), ('inventory', 'sku_alias'), ('catalog', 'curation_item'))
    AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
  IF unforced <> 0 THEN
    RAISE EXCEPTION 'row-level security is not enabled and forced on % table(s)', unforced;
  END IF;
END
$$;
