import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { ErrorCode, meResponseSchema, shopDetailSchema, type ShopDetail } from '@chemist/contracts';
import { withShop } from '../../src/db/tenancy.js';
import { verifyAuditChain } from '../../src/db/audit.js';
import { withOps } from '../../src/modules/ops/verification.service.js';
import { ownerClient } from './fixtures.js';
import { createHarness, type Harness, type User } from './harness.js';

let h: Harness;
let owner: pg.Client;
let licenceSeq = 0;

const futureDate = (years = 3) => `${new Date().getUTCFullYear() + years}-03-31`;
const newShopBody = (overrides: object = {}) => ({
  name: 'Gupta Medical Store',
  addressLine: 'Near bus stand, Rampur',
  pincode: '221001',
  stateCode: 'UP',
  districtLgdCode: 170,
  ...overrides
});

async function createShop(user: User, overrides: object = {}): Promise<ShopDetail> {
  const res = await h.post('/shops', user, newShopBody(overrides));
  expect(res.statusCode, res.body).toBe(201);
  return shopDetailSchema.parse(res.json());
}

/** A shop with everything verification needs; the owner is also the pharmacist. */
async function readyShop(user: User): Promise<ShopDetail> {
  const shop = await createShop(user);
  expect(
    (await h.put(`/shops/${shop.id}/location`, user, { lat: 25.3176, lng: 82.9739, accuracyM: 12 })).statusCode
  ).toBe(200);
  licenceSeq += 1;
  const lic = await h.post(`/shops/${shop.id}/licences`, user, {
    form: 'FORM_20',
    licenceNo: `UP-70/20/${process.pid}${licenceSeq}`,
    issuingState: 'UP',
    validTo: futureDate()
  });
  expect(lic.statusCode, lic.body).toBe(201);
  const me = meResponseSchema.parse((await h.get('/me', user)).json());
  const membershipId = me.memberships.find((m) => m.shopId === shop.id)!.membershipId;
  const ph = await h.post(`/shops/${shop.id}/pharmacists`, user, {
    fullName: 'Ravi Gupta',
    councilState: 'UP',
    registrationNo: `UPPC-${process.pid}-${licenceSeq}`,
    membershipId
  });
  expect(ph.statusCode, ph.body).toBe(201);
  return shopDetailSchema.parse(ph.json());
}

const grant = (personId: string, role: 'LICENCE_REVIEWER' | 'LICENCE_APPROVER') =>
  owner.query(`INSERT INTO identity.ops_role_grant (person_id, role, granted_by) VALUES ($1, $2, 'test')`, [
    personId,
    role
  ]);

const detail = async (shopId: string, user: User) =>
  shopDetailSchema.parse((await h.get(`/shops/${shopId}`, user)).json());

beforeAll(async () => {
  h = await createHarness();
  owner = await ownerClient();
});

afterAll(async () => {
  await h?.close();
  await owner?.end();
});

describe('reference data', () => {
  it('lists the 36 states and union territories with ISO codes, and districts per state', async () => {
    const states = await h.get('/ref/states');
    expect(states.statusCode).toBe(200);
    expect(states.headers['cache-control']).toContain('max-age=3600');
    const list = states.json() as { code: string; name: string }[];
    expect(list).toHaveLength(36);
    expect(list).toContainEqual({ code: 'UP', name: 'Uttar Pradesh', kind: 'STATE' });
    expect(list.map((s) => s.code)).toEqual(expect.arrayContaining(['CG', 'OD', 'TS', 'UK', 'DH', 'LA']));

    const districts = (await h.get('/ref/states/UP/districts')).json() as { lgdCode: number }[];
    expect(districts.map((d) => d.lgdCode).sort()).toEqual([170, 171]);
  });
});

describe('creating a shop', () => {
  let user: User;
  beforeAll(async () => {
    user = await h.login();
  });

  it('creates a pending shop owned by the caller and lists what verification still needs', async () => {
    const shop = await createShop(user);
    expect(shop.status).toBe('PENDING_VERIFICATION');
    expect(shop.districtName).toBe('Test District A');
    expect(shop.onboarding).toEqual({
      missing: ['LOCATION', 'RETAIL_LICENCE', 'PHARMACIST'],
      canSubmit: false,
      openRequest: null
    });

    const me = meResponseSchema.parse((await h.get('/me', user)).json());
    expect(me.memberships.find((m) => m.shopId === shop.id)?.role).toBe('OWNER');

    const events = await owner.query(`SELECT topic FROM platform.outbox WHERE shop_id = $1`, [shop.id]);
    expect(events.rows.map((r) => r.topic)).toEqual(['shop.created']);
  });

  it.each([
    [{ pincode: '021001' }, /pincode/],
    [{ stateCode: 'XX' }, /unknown state/],
    [{ stateCode: 'BR' }, /not a district of the selected state/],
    [{ gstStatus: 'REGISTERED', gstin: '27AAPFU0939F1ZX' }, /not a valid GSTIN/],
    [{ gstStatus: 'UNREGISTERED', gstin: '27AAPFU0939F1ZV' }, /leave empty/]
  ])('rejects %o', async (overrides, message) => {
    const res = await h.post('/shops', user, newShopBody(overrides));
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(message);
  });

  it('accepts and normalises a valid GSTIN; requires one before verification when registered', async () => {
    const shop = await createShop(user, { gstStatus: 'REGISTERED', gstin: ' 27aapfu0939f1zv ' });
    expect(shop.gstin).toBe('27AAPFU0939F1ZV');
    const noGstin = await createShop(await h.login(), { gstStatus: 'COMPOSITION' });
    expect(noGstin.onboarding.missing).toContain('GSTIN');
  });

  it('limits how many shops one person can have waiting for verification', async () => {
    const spammer = await h.login();
    for (let i = 0; i < 3; i++) await createShop(spammer);
    const fourth = await h.post('/shops', spammer, newShopBody());
    expect(fourth.statusCode).toBe(409);
  });
});

describe('completing the shop', () => {
  let user: User;
  let shop: ShopDetail;
  beforeAll(async () => {
    user = await h.login();
    shop = await createShop(user);
  });

  it('needs an accurate GPS pin inside India', async () => {
    const url = `/shops/${shop.id}/location`;
    expect((await h.put(url, user, { lat: 82.97, lng: 25.31, accuracyM: 10 })).json().error).toMatch(/outside India/);
    const rough = shopDetailSchema.parse(
      (await h.put(url, user, { lat: 25.3176, lng: 82.9739, accuracyM: 120 })).json()
    );
    expect(rough.onboarding.missing).toContain('ACCURATE_LOCATION');
    const good = shopDetailSchema.parse(
      (await h.put(url, user, { lat: 25.3176, lng: 82.9739, accuracyM: 8.4 })).json()
    );
    expect(good.location).toEqual({ lat: 25.3176, lng: 82.9739, accuracyM: 9 });
    expect(good.onboarding.missing).not.toContain('LOCATION');
    const { rows } = await owner.query('SELECT h3_r8::text AS h3 FROM shop.shop WHERE id = $1', [shop.id]);
    expect(rows[0].h3).toBe(BigInt('0x883c16456dfffff').toString());
  });

  it('refuses an expired licence and stores licence numbers in one canonical form', async () => {
    const url = `/shops/${shop.id}/licences`;
    const expired = await h.post(url, user, {
      form: 'FORM_20',
      licenceNo: 'X-1',
      issuingState: 'UP',
      validTo: '2020-01-01'
    });
    expect(expired.json().error).toMatch(/expired/);
    const ok = shopDetailSchema.parse(
      (
        await h.post(url, user, {
          form: 'FORM_21',
          licenceNo: ' up-70 / 21 / 9001 ',
          issuingState: 'UP',
          validTo: futureDate()
        })
      ).json()
    );
    expect(ok.licences[0]!.licenceNo).toBe('UP-70/21/9001');
    expect(ok.onboarding.missing).not.toContain('RETAIL_LICENCE');
  });

  it('refuses the same licence on a second shop, without saying whose it is', async () => {
    const other = await h.login();
    const otherShop = await createShop(other, { name: 'Copycat Store' });
    const res = await h.post(`/shops/${otherShop.id}/licences`, other, {
      form: 'FORM_21',
      licenceNo: 'UP-70/21/9001',
      issuingState: 'UP',
      validTo: futureDate()
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe(ErrorCode.LICENCE_ALREADY_REGISTERED);
    expect(res.body).not.toContain('Gupta');
  });

  it('adds a pharmacist by phone as a new PHARMACIST member', async () => {
    const pharmacistPhone = h.newPhone();
    const res = await h.post(`/shops/${shop.id}/pharmacists`, user, {
      fullName: 'Sunita Verma',
      councilState: 'UP',
      registrationNo: 'uppc-77001',
      phone: pharmacistPhone
    });
    expect(res.statusCode).toBe(201);
    const d = shopDetailSchema.parse(res.json());
    expect(d.pharmacists[0]).toMatchObject({
      registrationNo: 'UPPC-77001',
      active: true,
      verificationStatus: 'PENDING'
    });
    expect(d.onboarding).toMatchObject({ missing: [], canSubmit: true });

    const pharmacist = await h.login(pharmacistPhone);
    const me = meResponseSchema.parse((await h.get('/me', pharmacist)).json());
    const m = me.memberships.find((x) => x.shopId === shop.id)!;
    expect(m.role).toBe('PHARMACIST');
    expect(m.permissions).not.toContain('rx.signoff'); // not until ops verify the registration
    expect(m.permissions).not.toContain('shop.manage');
  });

  it('lets only the owner change shop details', async () => {
    const staffPhone = h.newPhone();
    await h.post(`/shops/${shop.id}/staff`, user, { phone: staffPhone, role: 'STAFF' });
    const staff = await h.login(staffPhone);
    expect((await h.patch(`/shops/${shop.id}`, staff, { name: 'Hijacked' })).statusCode).toBe(403);
    expect((await h.get(`/shops/${shop.id}`, staff)).statusCode).toBe(200);
  });
});

describe('verification (maker-checker)', () => {
  let ownerUser: User;
  let shop: ShopDetail;
  let reviewer: User;
  let approver: User;
  let requestId: string;

  beforeAll(async () => {
    ownerUser = await h.login();
    reviewer = await h.login();
    approver = await h.login();
    await grant(reviewer.personId, 'LICENCE_REVIEWER');
    await grant(approver.personId, 'LICENCE_APPROVER');
  });

  it('refuses to submit an incomplete shop and says what is missing', async () => {
    const incomplete = await createShop(ownerUser, { name: 'Half Done Store' });
    const res = await h.post(`/shops/${incomplete.id}/verification`, ownerUser);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({
      code: ErrorCode.ONBOARDING_INCOMPLETE,
      details: { missing: ['LOCATION', 'RETAIL_LICENCE', 'PHARMACIST'] }
    });
  });

  it('opens one request and locks the shop details while it is reviewed', async () => {
    shop = await readyShop(ownerUser);
    const owners = meResponseSchema.parse((await h.get('/me', ownerUser)).json());
    expect(owners.memberships.find((m) => m.shopId === shop.id)!.permissions).not.toContain('rx.signoff');

    const submitted = shopDetailSchema.parse((await h.post(`/shops/${shop.id}/verification`, ownerUser)).json());
    expect(submitted.onboarding.openRequest?.state).toBe('SUBMITTED');
    expect(submitted.onboarding.canSubmit).toBe(false);
    requestId = submitted.onboarding.openRequest!.id;

    expect((await h.post(`/shops/${shop.id}/verification`, ownerUser)).statusCode).toBe(409);
    const lockedEdit = await h.put(`/shops/${shop.id}/location`, ownerUser, { lat: 25.3, lng: 82.9, accuracyM: 5 });
    expect(lockedEdit.json().code).toBe(ErrorCode.SHOP_LOCKED);
  });

  it('keeps the queue for ops staff only', async () => {
    expect((await h.get('/ops/verifications', ownerUser)).statusCode).toBe(403);
    const queue = (await h.get('/ops/verifications', reviewer)).json() as { id: string; shopName: string }[];
    expect(queue.find((q) => q.id === requestId)?.shopName).toBe('Gupta Medical Store');
    const d = await h.get(`/ops/verifications/${requestId}`, reviewer);
    expect(d.json().shop.licences).toHaveLength(1);
  });

  it('enforces the database check too: setting the ops context without a real grant shows nothing', async () => {
    const rows = await withOps(h.db, ownerUser.personId, (tx) => tx.verificationRequest.findMany());
    expect(rows).toEqual([]);
  });

  it('needs the reviewer role to review, and the approver role to approve', async () => {
    expect(
      (
        await h.post(`/ops/verifications/${requestId}/review`, approver, {
          decision: 'RECOMMEND_APPROVAL',
          verifiedVia: 'ONDLS'
        })
      ).statusCode
    ).toBe(403);
    expect((await h.post(`/ops/verifications/${requestId}/approve`, reviewer)).statusCode).toBe(403);
  });

  it('never lets an ops person review their own shop', async () => {
    const conflicted = await h.login();
    await grant(conflicted.personId, 'LICENCE_REVIEWER');
    const ownShop = await readyShop(conflicted);
    const sub = shopDetailSchema.parse((await h.post(`/shops/${ownShop.id}/verification`, conflicted)).json());
    const res = await h.post(`/ops/verifications/${sub.onboarding.openRequest!.id}/review`, conflicted, {
      decision: 'RECOMMEND_APPROVAL',
      verifiedVia: 'MANUAL'
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(ErrorCode.FOUR_EYES_REQUIRED);
  });

  it('requires a second person to approve a recommendation', async () => {
    const rec = await h.post(`/ops/verifications/${requestId}/review`, reviewer, {
      decision: 'RECOMMEND_APPROVAL',
      verifiedVia: 'ONDLS',
      note: 'Matched on ONDLS'
    });
    expect(rec.statusCode).toBe(204);
    await grant(reviewer.personId, 'LICENCE_APPROVER'); // even holding both roles…
    const self = await h.post(`/ops/verifications/${requestId}/approve`, reviewer);
    expect(self.json().code).toBe(ErrorCode.FOUR_EYES_REQUIRED); // …the reviewer cannot approve their own recommendation
  });

  it('approves exactly once, even when two approvers click together', async () => {
    const second = await h.login();
    await grant(second.personId, 'LICENCE_APPROVER');
    const [a, b] = await Promise.all([
      h.post(`/ops/verifications/${requestId}/approve`, approver),
      h.post(`/ops/verifications/${requestId}/approve`, second)
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([204, 409]);
  });

  it('activates the shop, verifies its licence and pharmacist, and grants Rx sign-off at once', async () => {
    const d = await detail(shop.id, ownerUser);
    expect(d.status).toBe('ACTIVE');
    expect(d.licences[0]!.verificationStatus).toBe('VERIFIED');
    expect(d.pharmacists[0]!.verificationStatus).toBe('VERIFIED');
    expect(d.onboarding.openRequest?.state).toBe('APPROVED');

    const lic = await owner.query('SELECT verified_via, verified_by FROM shop.drug_licence WHERE shop_id = $1', [
      shop.id
    ]);
    expect(lic.rows[0].verified_via).toBe('ONDLS');

    // Owner who is the verified pharmacist now holds the statutory duty (membership cache was cleared).
    const me = meResponseSchema.parse((await h.get('/me', ownerUser)).json());
    expect(me.memberships.find((m) => m.shopId === shop.id)!.permissions).toContain('rx.signoff');

    const actions = (
      await owner.query('SELECT action FROM platform.audit_log WHERE shop_id = $1 ORDER BY seq', [shop.id])
    ).rows.map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'shop.created',
        'verification.submitted',
        'verification.recommended',
        'verification.approved'
      ])
    );
    expect(await withShop(h.db, shop.id, (tx) => verifyAuditChain(tx, shop.id))).toMatchObject({ valid: true });

    const topics = (
      await owner.query('SELECT topic FROM platform.outbox WHERE shop_id = $1 ORDER BY id', [shop.id])
    ).rows.map((r) => r.topic);
    expect(topics).toEqual(['shop.created', 'shop.verification_submitted', 'shop.verified']);
  });

  it('locks premises details of a verified shop but allows other edits', async () => {
    expect(
      (await h.put(`/shops/${shop.id}/location`, ownerUser, { lat: 25.32, lng: 82.98, accuracyM: 5 })).json().code
    ).toBe(ErrorCode.SHOP_LOCKED);
    expect((await h.patch(`/shops/${shop.id}`, ownerUser, { districtLgdCode: 171 })).json().code).toBe(
      ErrorCode.SHOP_LOCKED
    );
    const d = await detail(shop.id, ownerUser);
    expect((await h.del(`/shops/${shop.id}/licences/${d.licences[0]!.id}`, ownerUser)).json().code).toBe(
      ErrorCode.SHOP_LOCKED
    );
    expect((await h.patch(`/shops/${shop.id}`, ownerUser, { name: 'Gupta Medicals' })).statusCode).toBe(200);
  });

  it('sends a rejected shop back to the owner with the reason, ready to fix and resubmit', async () => {
    const s = await readyShop(ownerUser);
    const sub = shopDetailSchema.parse((await h.post(`/shops/${s.id}/verification`, ownerUser)).json());
    const id = sub.onboarding.openRequest!.id;
    expect(
      (
        await h.post(`/ops/verifications/${id}/review`, reviewer, {
          decision: 'REJECT',
          reason: 'Licence photo unreadable'
        })
      ).statusCode
    ).toBe(204);

    const d = await detail(s.id, ownerUser);
    expect(d.status).toBe('PENDING_VERIFICATION');
    expect(d.onboarding.openRequest).toMatchObject({ state: 'REJECTED', rejectionReason: 'Licence photo unreadable' });
    expect(d.onboarding.canSubmit).toBe(true);
    expect(
      (await h.put(`/shops/${s.id}/location`, ownerUser, { lat: 25.31, lng: 82.97, accuracyM: 6 })).statusCode
    ).toBe(200);
    expect((await h.post(`/shops/${s.id}/verification`, ownerUser)).statusCode).toBe(200);
  });

  it('lets the owner withdraw an open request to make changes', async () => {
    const s = await readyShop(ownerUser);
    await h.post(`/shops/${s.id}/verification`, ownerUser);
    const w = shopDetailSchema.parse((await h.post(`/shops/${s.id}/verification/withdraw`, ownerUser)).json());
    expect(w.onboarding.openRequest?.state).toBe('WITHDRAWN');
    expect((await h.patch(`/shops/${s.id}`, ownerUser, { addressLine: 'Main market' })).statusCode).toBe(200);
  });
});
