-- A person may read the pharmacist records linked to their own active memberships, so /me can show
-- the statutory duties (Rx sign-off) they hold in each shop. Read-only; writes need the tenant context.
CREATE POLICY member_self_read ON shop.pharmacist
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM identity.shop_membership m
    WHERE m.shop_id = pharmacist.shop_id
      AND m.id = pharmacist.membership_id
      AND m.person_id = platform.current_person_id()
      AND m.active
  ));
