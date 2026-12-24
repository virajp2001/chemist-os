import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { brandDetailSchema, brandSummarySchema, regulatorySnapshotSchema } from '@chemist/contracts';
import { businessDate, newId } from '@chemist/domain';
import { withOps } from '../../src/modules/ops/verification.service.js';
import { CATALOG_RULES } from '../../src/modules/catalog/catalog.service.js';
import { ownerClient } from './fixtures.js';
import { createHarness, type Harness, json, type User } from './harness.js';

let h: Harness;
let owner: pg.Client;
const tag = newId().slice(-6).toUpperCase();
const code = (name: string) => `T${tag}-${name}`;

const today = businessDate(new Date());
const shift = (days: number) => {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

type Role = 'REGULATORY_EDITOR' | 'REGULATORY_APPROVER';
const grant = (personId: string, role: Role) =>
  owner.query(`INSERT INTO identity.ops_role_grant (person_id, role, granted_by) VALUES ($1, $2, 'test')`, [
    personId,
    role
  ]);

interface Item {
  substanceId: string;
  genericId: string;
  brandId: string;
}

/** One substance → generic → brand chain written as the schema owner (the API cannot write the catalog). */
async function seedItem(name: string, opts: { hsn?: string | null; inn?: string } = {}): Promise<Item> {
  const substanceId = newId();
  const genericId = newId();
  const brandId = newId();
  await owner.query(
    `INSERT INTO catalog.substance (id, code, inn_name, source, updated_at) VALUES ($1, $2, $3, 'TEST', now())`,
    [substanceId, code(`S-${name}`), opts.inn ?? `${name}zolam ${tag}`]
  );
  await owner.query(
    `INSERT INTO catalog.generic_product (id, code, dose_form, release_type, route, composition_key, source, updated_at)
     VALUES ($1, $2, 'tablet', 'IR', 'oral', $3, 'TEST', now())`,
    [genericId, code(`G-${name}`), `v1:${code(`S-${name}`)}:500mg|tablet|IR`]
  );
  await owner.query(
    `INSERT INTO catalog.generic_ingredient (generic_product_id, substance_id, strength_value, strength_unit)
     VALUES ($1, $2, '500', 'mg')`,
    [genericId, substanceId]
  );
  await owner.query(
    `INSERT INTO catalog.brand_product (id, code, generic_product_id, brand_name, manufacturer, pack_type,
       units_per_pack, base_unit, hsn, source, updated_at)
     VALUES ($1, $2, $3, $4, 'Testwell Labs', 'STRIP', 10, 'TAB', $5, 'TEST', now())`,
    [brandId, code(`B-${name}`), genericId, `${name} ${tag} 500`, opts.hsn === undefined ? '30049099' : opts.hsn]
  );
  return { substanceId, genericId, brandId };
}

/** An approved assignment written directly (system row), for tests that are not about maker-checker. */
async function approveDirect(targetType: string, targetId: string, klass: string, from = shift(-30)): Promise<string> {
  const id = newId();
  await owner.query(
    `INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from, notification_ref,
       state, decided_at) VALUES ($1, $2::catalog.assignment_target, $3, $4::catalog.schedule_class, $5::date, 'test', 'APPROVED', now())`,
    [id, targetType, targetId, klass, from]
  );
  return id;
}

let editor: User;
let approver: User;
let both: User;
let nobody: User;
let editor2: User;

beforeAll(async () => {
  h = await createHarness();
  owner = await ownerClient();
  [editor, approver, both, nobody, editor2] = await Promise.all([
    h.login(),
    h.login(),
    h.login(),
    h.login(),
    h.login()
  ]);
  await grant(editor.personId, 'REGULATORY_EDITOR');
  await grant(editor2.personId, 'REGULATORY_EDITOR');
  await grant(approver.personId, 'REGULATORY_APPROVER');
  await grant(both.personId, 'REGULATORY_EDITOR');
  await grant(both.personId, 'REGULATORY_APPROVER');
});

afterAll(async () => {
  await owner?.end();
  await h?.close();
});

const detail = async (brandId: string, user: User, state?: string) => {
  const res = await h.get(`/catalog/brands/${brandId}${state ? `?state=${state}` : ''}`, user);
  expect(res.statusCode, res.body).toBe(200);
  return brandDetailSchema.parse(res.json());
};

describe('catalog read API', () => {
  it('needs a signed-in user', async () => {
    expect((await h.get('/catalog/search?q=para')).statusCode).toBe(401);
    expect((await h.get('/regulatory/snapshot')).statusCode).toBe(401);
  });

  it('finds medicines by brand name and by salt, and treats % and _ literally', async () => {
    const item = await seedItem('Searchol', { inn: `qwertamol${tag.toLowerCase()}` });
    const byBrand = json<{ items: unknown[] }>(await h.get(`/catalog/search?q=Searchol ${tag}`, nobody));
    expect(byBrand.items.map((i) => brandSummarySchema.parse(i).id)).toContain(item.brandId);

    const bySalt = json<{ items: { id: string }[] }>(
      await h.get(`/catalog/search?q=qwertamol${tag.toLowerCase()}`, nobody)
    );
    expect(bySalt.items.map((i) => i.id)).toContain(item.brandId);

    for (const wildcard of ['%%%', '___', '%_%']) {
      const res = json<{ items: unknown[] }>(await h.get(`/catalog/search?q=${encodeURIComponent(wildcard)}`, nobody));
      expect(res.items, wildcard).toHaveLength(0);
    }
  });

  it('rejects bad search input', async () => {
    expect((await h.get('/catalog/search?q=a', nobody)).statusCode).toBe(400);
    expect((await h.get('/catalog/search?q=ab', nobody)).statusCode).toBe(400);
    expect((await h.get(`/catalog/search?q=${'x'.repeat(61)}`, nobody)).statusCode).toBe(400);
    expect((await h.get('/catalog/search?q=para&limit=51', nobody)).statusCode).toBe(400);
  });

  it('limits searches per person', async () => {
    const heavy = await h.login();
    for (let i = 0; i < CATALOG_RULES.searchPerMinute; i++) {
      expect((await h.get('/catalog/search?q=zzzq', heavy)).statusCode).toBe(200);
    }
    const res = await h.get('/catalog/search?q=zzzq', heavy);
    expect(res.statusCode).toBe(429);
    expect(json(res).code).toBe('RATE_LIMITED');
    expect((await h.get('/catalog/search?q=zzzq', nobody)).statusCode).toBe(200); // others unaffected
  });

  it('returns 404 for unknown medicines and 400 for unknown states', async () => {
    expect((await h.get(`/catalog/brands/${newId()}`, nobody)).statusCode).toBe(404);
    expect((await h.get('/catalog/brands/not-a-uuid', nobody)).statusCode).toBe(404);
    const item = await seedItem('Stateless');
    expect((await h.get(`/catalog/brands/${item.brandId}?state=ZZ`, nobody)).statusCode).toBe(400);
  });
});

describe('fail closed and classification', () => {
  it('blocks an unclassified medicine on every channel', async () => {
    const item = await seedItem('Unclassol');
    const d = await detail(item.brandId, nobody);
    expect(d.regulatory.unclassified).toBe(true);
    expect(d.regulatory.classes).toEqual([]);
    expect(d.channels.COUNTER).toBe('BLOCK');
    expect(d.channels.RESERVE).toBe('BLOCK');
    expect(['HIDE', 'BLOCK']).toContain(d.channels.PUBLIC_SEARCH);
    expect(d.channels.DELIVERY).toBe('BLOCK');
  });

  it('a Schedule H salt needs a prescription at the counter; a brand-level OTC exemption wins', async () => {
    const item = await seedItem('Hcillin');
    await approveDirect('SUBSTANCE', item.substanceId, 'H');
    let d = await detail(item.brandId, nobody);
    expect(d.regulatory).toMatchObject({ classes: ['H'], unclassified: false, rxRequired: true });
    expect(d.channels.COUNTER).toBe('ALLOW_RX_CHECK');

    await approveDirect('BRAND', item.brandId, 'OTC');
    d = await detail(item.brandId, nobody);
    expect(d.regulatory).toMatchObject({ classes: ['OTC'], rxRequired: false });
    expect(d.channels.COUNTER).toBe('ALLOW');
  });

  it('ignores assignments that are not yet in force or are only proposed', async () => {
    const item = await seedItem('Futurol');
    await approveDirect('SUBSTANCE', item.substanceId, 'OTC', shift(10));
    await owner.query(
      `INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from, notification_ref,
         state, proposed_by) VALUES ($1, 'SUBSTANCE', $2, 'OTC', $3::date, 'test', 'PROPOSED', $4)`,
      [newId(), item.substanceId, shift(-10), editor.personId]
    );
    expect((await detail(item.brandId, nobody)).regulatory.unclassified).toBe(true);
  });

  it('works out GST: brand-specific rate beats the HSN rate; no HSN means no rate (cannot bill)', async () => {
    const withHsn = await seedItem('Taxol', { hsn: '30049099' });
    const noHsn = await seedItem('Notaxol', { hsn: null });
    const brandSpecific = await seedItem('Specifol', { hsn: '30049099' });
    // brand-agnostic rate on a long HSN unique to this run is not possible (8 digits max), so use brand rows
    await owner.query(
      `INSERT INTO catalog.tax_rate (id, brand_product_id, hsn, gst_rate_bp, effective_from, notification_ref)
       VALUES ($1, $2, '30049099', 1200, $3::date, 'test'), ($4, $5, '30049099', 500, $3::date, 'test')`,
      [newId(), withHsn.brandId, shift(-100), newId(), brandSpecific.brandId]
    );
    expect((await detail(withHsn.brandId, nobody)).gstRateBp).toBe(1200);
    expect((await detail(brandSpecific.brandId, nobody)).gstRateBp).toBe(500);
    expect((await detail(noHsn.brandId, nobody)).gstRateBp).toBeNull();
  });
});

describe('maker-checker for schedule assignments', () => {
  const propose = (user: User, body: object) => h.post('/ops/regulatory/assignments', user, body);
  const decide = (user: User, id: string, body: object) =>
    h.post(`/ops/regulatory/assignments/${id}/decision`, user, body);

  it('only editors propose, only a different approver decides', async () => {
    const item = await seedItem('Makerol');
    const body = {
      targetType: 'SUBSTANCE',
      targetId: item.substanceId,
      class: 'H1',
      effectiveFrom: today,
      notificationRef: 'GSR test 1'
    };
    expect((await propose(nobody, body)).statusCode).toBe(403);
    expect((await propose(approver, body)).statusCode).toBe(403);

    const created = await propose(editor, body);
    expect(created.statusCode, created.body).toBe(201);
    const { id } = json<{ id: string }>(created);

    expect((await decide(editor, id, { decision: 'APPROVE' })).statusCode).toBe(403);
    expect((await detail(item.brandId, nobody)).regulatory.unclassified).toBe(true); // proposed is not in force

    const queue = json<{ items: { id: string }[] }>(await h.get('/ops/regulatory/assignments', approver));
    expect(queue.items.map((i) => i.id)).toContain(id);
    expect((await h.get('/ops/regulatory/assignments', nobody)).statusCode).toBe(403);

    expect((await decide(approver, id, { decision: 'APPROVE' })).statusCode).toBe(204);
    expect((await decide(approver, id, { decision: 'APPROVE' })).statusCode).toBe(409);
    expect((await detail(item.brandId, nobody)).regulatory.classes).toEqual(['H1']);
  });

  it('a person holding both roles still cannot approve their own proposal', async () => {
    const item = await seedItem('Selfol');
    const { id } = json<{ id: string }>(
      await propose(both, {
        targetType: 'BRAND',
        targetId: item.brandId,
        class: 'OTC',
        effectiveFrom: today,
        notificationRef: 'test'
      })
    );
    const res = await decide(both, id, { decision: 'APPROVE' });
    expect(res.statusCode).toBe(403);
    expect(json(res).code).toBe('FOUR_EYES_REQUIRED');
  });

  it('rejection needs a reason and is final', async () => {
    const item = await seedItem('Rejectol');
    const { id } = json<{ id: string }>(
      await propose(editor, {
        targetType: 'GENERIC',
        targetId: item.genericId,
        class: 'G',
        effectiveFrom: today,
        notificationRef: 'test'
      })
    );
    expect((await decide(approver, id, { decision: 'REJECT' })).statusCode).toBe(400);
    expect((await decide(approver, id, { decision: 'REJECT', reason: 'Wrong gazette' })).statusCode).toBe(204);
    expect((await decide(both, id, { decision: 'APPROVE' })).statusCode).toBe(409);
  });

  it('refuses unknown targets and overlapping approvals', async () => {
    const res = await propose(editor, {
      targetType: 'SUBSTANCE',
      targetId: newId(),
      class: 'H',
      effectiveFrom: today,
      notificationRef: 'test'
    });
    expect(res.statusCode).toBe(404);

    const item = await seedItem('Overlapol');
    const body = {
      targetType: 'SUBSTANCE',
      targetId: item.substanceId,
      class: 'H',
      effectiveFrom: today,
      notificationRef: 'test'
    };
    const a = json<{ id: string }>(await propose(editor, body)).id;
    const b = json<{ id: string }>(await propose(editor, { ...body, effectiveFrom: shift(3) })).id;
    expect((await decide(approver, a, { decision: 'APPROVE' })).statusCode).toBe(204);
    const clash = await decide(approver, b, { decision: 'APPROVE' });
    expect(clash.statusCode).toBe(409);
    expect(json(clash).code).toBe('RULE_OVERLAP');
  });

  it('reclassifies by superseding: approving ends the old rule the day the new one starts', async () => {
    const item = await seedItem('Reclassol');
    const base = { targetType: 'SUBSTANCE', targetId: item.substanceId, notificationRef: 'test' };
    const oldId = await approveDirect('SUBSTANCE', item.substanceId, 'H', shift(-60));
    expect((await detail(item.brandId, nobody)).regulatory.classes).toEqual(['H']);

    // a successor must keep the key and start inside the old rule
    const other = await seedItem('Otherol');
    expect(
      (
        await propose(editor, {
          ...base,
          targetId: other.substanceId,
          class: 'H1',
          effectiveFrom: today,
          supersedesId: oldId
        })
      ).statusCode
    ).toBe(400);
    expect(
      (await propose(editor, { ...base, class: 'H1', effectiveFrom: shift(-1), supersedesId: oldId })).statusCode
    ).toBe(400); // no back-dating: history is never rewritten

    const newId_ = json<{ id: string }>(
      await propose(editor, { ...base, class: 'H1', effectiveFrom: today, supersedesId: oldId })
    ).id;
    expect((await decide(approver, newId_, { decision: 'APPROVE' })).statusCode).toBe(204);

    const old = await owner.query(`SELECT effective_to::text FROM catalog.schedule_assignment WHERE id = $1`, [oldId]);
    expect(old.rows[0].effective_to).toBe(today);
    expect((await detail(item.brandId, nobody)).regulatory.classes).toEqual(['H1']);
  });
});

describe('channel policies and kill switches', () => {
  it('a state rule tightens the national rule, through maker-checker, and supersede works', async () => {
    const item = await seedItem('Statol');
    await approveDirect('SUBSTANCE', item.substanceId, 'OTC');
    expect((await detail(item.brandId, nobody, 'KL')).channels.COUNTER).toBe('ALLOW');

    const created = await h.post('/ops/regulatory/policies', editor, {
      ruleKey: 'OTC',
      channel: 'COUNTER',
      action: 'ALLOW_RX_CHECK',
      stateCode: 'KL',
      effectiveFrom: today,
      notificationRef: 'KL order test'
    });
    expect(created.statusCode, created.body).toBe(201);
    const { id } = json<{ id: string }>(created);
    expect((await detail(item.brandId, nobody, 'KL')).channels.COUNTER).toBe('ALLOW'); // not approved yet
    expect(
      (await h.post(`/ops/regulatory/policies/${id}/decision`, approver, { decision: 'APPROVE' })).statusCode
    ).toBe(204);
    expect((await detail(item.brandId, nobody, 'KL')).channels.COUNTER).toBe('ALLOW_RX_CHECK');
    expect((await detail(item.brandId, nobody, 'UP')).channels.COUNTER).toBe('ALLOW');

    const next = json<{ id: string }>(
      await h.post('/ops/regulatory/policies', editor, {
        ruleKey: 'OTC',
        channel: 'COUNTER',
        action: 'BLOCK',
        stateCode: 'KL',
        effectiveFrom: shift(1),
        notificationRef: 'KL order test 2',
        supersedesId: id
      })
    ).id;
    expect(
      (await h.post(`/ops/regulatory/policies/${next}/decision`, approver, { decision: 'APPROVE' })).statusCode
    ).toBe(204);
    // the successor starts tomorrow: today the first KL rule still applies, and it now ends tomorrow
    expect((await detail(item.brandId, nobody, 'KL')).channels.COUNTER).toBe('ALLOW_RX_CHECK');
    const ended = await owner.query(`SELECT effective_to::text FROM regulatory.channel_policy WHERE id = $1`, [id]);
    expect(ended.rows[0].effective_to).toBe(shift(1));
  });

  it('a state rule can never relax national law', async () => {
    const item = await seedItem('Relaxol');
    await approveDirect('SUBSTANCE', item.substanceId, 'X');
    const { id } = json<{ id: string }>(
      await h.post('/ops/regulatory/policies', editor, {
        ruleKey: 'X',
        channel: 'COUNTER',
        action: 'ALLOW',
        stateCode: 'TN',
        effectiveFrom: today,
        notificationRef: 'TN test'
      })
    );
    expect(
      (await h.post(`/ops/regulatory/policies/${id}/decision`, approver, { decision: 'APPROVE' })).statusCode
    ).toBe(204);
    expect((await detail(item.brandId, nobody, 'TN')).channels.COUNTER).toBe('BLOCK');
  });

  it('rejects unknown states and bad rule keys', async () => {
    const base = { channel: 'COUNTER', action: 'BLOCK', effectiveFrom: shift(1), notificationRef: 'x' };
    expect(
      (await h.post('/ops/regulatory/policies', editor, { ...base, ruleKey: 'OTC', stateCode: 'ZZ' })).statusCode
    ).toBe(400);
    expect((await h.post('/ops/regulatory/policies', editor, { ...base, ruleKey: 'NOPE' })).statusCode).toBe(400);
  });

  it('a kill switch bites at once (cache dropped) and needs two people to release', async () => {
    const item = await seedItem('Killol');
    await approveDirect('SUBSTANCE', item.substanceId, 'OTC');
    expect((await detail(item.brandId, nobody, 'GA')).channels.COUNTER).toBe('ALLOW'); // primes the cache
    const genBefore = Number((await h.redis.get(CATALOG_RULES.snapshotGenerationKey)) ?? '0');
    expect(await h.redis.get(`${CATALOG_RULES.snapshotCachePrefix}${genBefore}`)).not.toBeNull();

    expect(
      (
        await h.post('/ops/regulatory/kill-switches', nobody, {
          flagKey: 'channel:COUNTER',
          stateCode: 'GA',
          reason: 'x'
        })
      ).statusCode
    ).toBe(403);
    expect(
      (await h.post('/ops/regulatory/kill-switches', editor, { flagKey: 'channel:NOPE', stateCode: 'GA', reason: 'x' }))
        .statusCode
    ).toBe(400);

    const engaged = await h.post('/ops/regulatory/kill-switches', editor, {
      flagKey: 'channel:COUNTER',
      stateCode: 'GA',
      reason: 'Test stop'
    });
    expect(engaged.statusCode, engaged.body).toBe(201);
    const { id } = json<{ id: string }>(engaged);
    expect((await detail(item.brandId, nobody, 'GA')).channels.COUNTER).toBe('BLOCK');
    expect((await detail(item.brandId, nobody, 'UP')).channels.COUNTER).toBe('ALLOW');

    const again = await h.post('/ops/regulatory/kill-switches', approver, {
      flagKey: 'channel:COUNTER',
      stateCode: 'GA',
      reason: 'again'
    });
    expect(again.statusCode).toBe(409);

    const approve = (u: User) => h.post(`/ops/regulatory/kill-switches/${id}/release-approve`, u);
    expect((await approve(approver)).statusCode).toBe(409); // not requested yet
    expect((await h.post(`/ops/regulatory/kill-switches/${id}/release-request`, both)).statusCode).toBe(204);
    expect((await h.post(`/ops/regulatory/kill-switches/${id}/release-request`, approver)).statusCode).toBe(409);
    const self = await approve(both);
    expect(self.statusCode).toBe(403);
    expect(json(self).code).toBe('FOUR_EYES_REQUIRED');
    expect((await detail(item.brandId, nobody, 'GA')).channels.COUNTER).toBe('BLOCK');

    expect((await approve(approver)).statusCode).toBe(204);
    expect((await detail(item.brandId, nobody, 'GA')).channels.COUNTER).toBe('ALLOW');
    expect((await approve(both)).statusCode).toBe(404);
  });

  it('serves the snapshot with an ETag and answers 304 when unchanged', async () => {
    const first = await h.get('/regulatory/snapshot', nobody);
    expect(first.statusCode).toBe(200);
    const snap = regulatorySnapshotSchema.parse(first.json());
    expect(snap.killSwitches.map((k) => k.flagKey)).toContain('channel:DELIVERY');
    expect(snap.policies.some((p) => p.ruleKey === 'UNCLASSIFIED' && p.channel === 'COUNTER')).toBe(true);
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^".+"$/);
    const second = await h.app.inject({
      method: 'GET',
      url: '/regulatory/snapshot',
      headers: { authorization: `Bearer ${nobody.accessToken}`, 'if-none-match': etag }
    });
    expect(second.statusCode).toBe(304);
  });
});

describe('database enforcement (a buggy API still cannot break the rules)', () => {
  it('the app role cannot write the catalog', async () => {
    await expect(
      h.db.$executeRaw`INSERT INTO catalog.substance (id, code, inn_name, source, updated_at)
        VALUES (${newId()}::uuid, ${code('S-HACK')}, 'hack', 'TEST', now())`
    ).rejects.toThrow(/permission denied/);
  });

  it('non-ops and editors cannot decide; nobody can rewrite an approved rule', async () => {
    const item = await seedItem('Dbol');
    const id = newId();
    // a signed-in person without an ops role cannot propose at all (RLS)
    await expect(
      withOps(
        h.db,
        nobody.personId,
        (tx) =>
          tx.$executeRaw`INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from,
          notification_ref, proposed_by) VALUES (${id}::uuid, 'SUBSTANCE', ${item.substanceId}::uuid, 'OTC',
          ${shift(-1)}::date, 'x', ${nobody.personId}::uuid)`
      )
    ).rejects.toThrow(/row-level security/);

    await withOps(
      h.db,
      editor.personId,
      (tx) =>
        tx.$executeRaw`INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from,
        notification_ref, proposed_by) VALUES (${id}::uuid, 'SUBSTANCE', ${item.substanceId}::uuid, 'OTC',
        ${shift(-1)}::date, 'x', ${editor.personId}::uuid)`
    );
    // editor cannot decide (RLS hides the row from UPDATE: zero rows)
    const n = await withOps(
      h.db,
      editor.personId,
      (tx) =>
        tx.$executeRaw`UPDATE catalog.schedule_assignment SET state = 'APPROVED', decided_by = ${approver.personId}::uuid,
        decided_at = now() WHERE id = ${id}::uuid`
    );
    expect(n).toBe(0);
    // approver cannot record someone else as the decider
    await expect(
      withOps(
        h.db,
        approver.personId,
        (tx) =>
          tx.$executeRaw`UPDATE catalog.schedule_assignment SET state = 'APPROVED', decided_by = ${both.personId}::uuid,
          decided_at = now() WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/decided, by the current ops person/);
    // approver cannot change the content (no column grant)
    await expect(
      withOps(
        h.db,
        approver.personId,
        (tx) => tx.$executeRaw`UPDATE catalog.schedule_assignment SET class = 'X' WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/permission denied/);
    await withOps(
      h.db,
      approver.personId,
      (tx) =>
        tx.$executeRaw`UPDATE catalog.schedule_assignment SET state = 'APPROVED', decided_by = ${approver.personId}::uuid,
        decided_at = now() WHERE id = ${id}::uuid`
    );
    // an approved rule cannot be ended without a successor, nor re-decided, nor deleted
    await expect(
      withOps(
        h.db,
        approver.personId,
        (tx) =>
          tx.$executeRaw`UPDATE catalog.schedule_assignment SET effective_to = ${shift(5)}::date WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/successor/);
    await expect(
      withOps(
        h.db,
        approver.personId,
        (tx) =>
          tx.$executeRaw`UPDATE catalog.schedule_assignment SET state = 'REJECTED', reject_reason = 'x'
          WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/re-decided/);
    await expect(
      withOps(
        h.db,
        approver.personId,
        (tx) => tx.$executeRaw`DELETE FROM catalog.schedule_assignment WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/permission denied/);
  });

  it('a kill switch cannot be released by one person forging the requester', async () => {
    const id = newId();
    await withOps(
      h.db,
      editor.personId,
      (tx) =>
        tx.$executeRaw`INSERT INTO regulatory.kill_switch (id, flag_key, reason, engaged_by)
        VALUES (${id}::uuid, ${`test.flag.${tag.toLowerCase()}`}, 'x', ${editor.personId}::uuid)`
    );
    await expect(
      withOps(
        h.db,
        editor.personId,
        (tx) =>
          tx.$executeRaw`UPDATE regulatory.kill_switch SET release_requested_by = ${approver.personId}::uuid,
          release_requested_at = now(), released_by = ${editor.personId}::uuid, released_at = now()
          WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/requested by the current ops person/);
    await expect(
      withOps(
        h.db,
        nobody.personId,
        (tx) =>
          tx.$executeRaw`UPDATE regulatory.kill_switch SET release_requested_by = ${nobody.personId}::uuid,
          release_requested_at = now() WHERE id = ${id}::uuid`
      )
    ).resolves.toBe(0); // RLS: not an ops person, row not visible for update
  });
});

describe('security review fixes', () => {
  it('a combination with one unclassified ingredient fails closed', async () => {
    const item = await seedItem('Comboparol');
    const second = newId();
    await owner.query(
      `INSERT INTO catalog.substance (id, code, inn_name, source, updated_at) VALUES ($1, $2, $3, 'TEST', now())`,
      [second, code('S-Combotram'), `combotramadol ${tag}`]
    );
    await owner.query(
      `INSERT INTO catalog.generic_ingredient (generic_product_id, substance_id, strength_value, strength_unit)
       VALUES ($1, $2, '37.5', 'mg')`,
      [item.genericId, second]
    );
    await approveDirect('SUBSTANCE', item.substanceId, 'OTC');
    const d = await detail(item.brandId, nobody);
    expect(d.regulatory).toMatchObject({ classes: ['OTC'], unclassified: true, rxRequired: true });
    expect(d.channels.COUNTER).toBe('BLOCK'); // the UNCLASSIFIED rule applies as well

    await approveDirect('SUBSTANCE', second, 'H');
    const after = await detail(item.brandId, nobody);
    expect(after.regulatory).toMatchObject({ classes: ['H', 'OTC'], unclassified: false, rxRequired: true });
    expect(after.channels.COUNTER).toBe('ALLOW_RX_CHECK');
  });

  it('a brand-level OTC never erases NDPS, X or BANNED from the salt', async () => {
    const item = await seedItem('Stickol');
    await approveDirect('SUBSTANCE', item.substanceId, 'NDPS');
    await approveDirect('BRAND', item.brandId, 'OTC');
    const d = await detail(item.brandId, nobody);
    expect(d.regulatory.classes).toEqual(['NDPS', 'OTC']);
    expect(d.regulatory.register).toBe('NDPS');
    expect(d.channels.COUNTER).toBe('BLOCK');
  });

  it('a substance the catalog marks as narcotic is treated as NDPS even without assignments', async () => {
    const item = await seedItem('Narcol');
    await owner.query(`UPDATE catalog.substance SET ndps_class = 'NARCOTIC' WHERE id = $1`, [item.substanceId]);
    const d = await detail(item.brandId, nobody);
    expect(d.regulatory).toMatchObject({ classes: ['NDPS'], register: 'NDPS', unclassified: false });
    expect(d.channels.COUNTER).toBe('BLOCK');
  });

  it('refuses back-dated and out-of-range dates', async () => {
    const item = await seedItem('Datol');
    const body = { targetType: 'SUBSTANCE', targetId: item.substanceId, class: 'H', notificationRef: 'x' };
    expect(
      (await h.post('/ops/regulatory/assignments', editor, { ...body, effectiveFrom: shift(-1) })).statusCode
    ).toBe(400);
    expect(
      (await h.post('/ops/regulatory/assignments', editor, { ...body, effectiveFrom: '0226-01-01' })).statusCode
    ).toBe(400);
    expect(
      (
        await h.post('/ops/regulatory/assignments', editor, {
          ...body,
          effectiveFrom: today,
          effectiveTo: '2200-01-01'
        })
      ).statusCode
    ).toBe(400);
    await expect(approveDirect('SUBSTANCE', item.substanceId, 'H', '1800-01-01')).rejects.toThrow(/dates_sane/);
  });

  it('two editors cannot restart a stopped channel; it needs an approver, and the cache generation moves', async () => {
    const gen = async () => Number((await h.redis.get(CATALOG_RULES.snapshotGenerationKey)) ?? '0');
    const before = await gen();
    const { id } = json<{ id: string }>(
      await h.post('/ops/regulatory/kill-switches', editor, {
        flagKey: 'channel:REMINDER',
        stateCode: 'MP',
        reason: 'Test stop'
      })
    );
    expect(await gen()).toBeGreaterThan(before);
    expect((await h.post(`/ops/regulatory/kill-switches/${id}/release-request`, editor)).statusCode).toBe(204);
    expect((await h.post(`/ops/regulatory/kill-switches/${id}/release-approve`, editor2)).statusCode).toBe(403);
    // and the database refuses it too
    await expect(
      withOps(
        h.db,
        editor2.personId,
        (tx) =>
          tx.$executeRaw`UPDATE regulatory.kill_switch SET released_by = ${editor2.personId}::uuid, released_at = now()
          WHERE id = ${id}::uuid`
      )
    ).rejects.toThrow(/only a regulatory approver/);
    expect((await h.post(`/ops/regulatory/kill-switches/${id}/release-approve`, approver)).statusCode).toBe(204);
  });

  it('an approver alone cannot end an approved rule by pointing at a pending successor', async () => {
    const item = await seedItem('Endol');
    const oldId = await approveDirect('SUBSTANCE', item.substanceId, 'NDPS', shift(-30));
    const { id: succ } = json<{ id: string }>(
      await h.post('/ops/regulatory/assignments', editor, {
        targetType: 'SUBSTANCE',
        targetId: item.substanceId,
        class: 'X',
        effectiveFrom: shift(2),
        notificationRef: 'x',
        supersedesId: oldId
      })
    );
    expect(succ).toBeTruthy();
    await expect(
      withOps(
        h.db,
        approver.personId,
        (tx) =>
          tx.$executeRaw`UPDATE catalog.schedule_assignment SET effective_to = ${shift(2)}::date WHERE id = ${oldId}::uuid`
      )
    ).rejects.toThrow(/approved its successor/);
  });

  it('timestamps come from the database clock, not the caller', async () => {
    const item = await seedItem('Clockol');
    const id = newId();
    await withOps(
      h.db,
      editor.personId,
      (tx) =>
        tx.$executeRaw`INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from,
        notification_ref, proposed_by, proposed_at) VALUES (${id}::uuid, 'SUBSTANCE', ${item.substanceId}::uuid, 'OTC',
        ${today}::date, 'x', ${editor.personId}::uuid, '2001-01-01')`
    );
    await withOps(
      h.db,
      approver.personId,
      (tx) =>
        tx.$executeRaw`UPDATE catalog.schedule_assignment SET state = 'REJECTED', decided_by = ${approver.personId}::uuid,
        decided_at = '1999-01-01', reject_reason = 'x' WHERE id = ${id}::uuid`
    );
    const row = await owner.query(
      `SELECT extract(year FROM proposed_at)::int AS p, extract(year FROM decided_at)::int AS d
       FROM catalog.schedule_assignment WHERE id = $1`,
      [id]
    );
    expect(row.rows[0].p).toBeGreaterThan(2020);
    expect(row.rows[0].d).toBeGreaterThan(2020);
  });

  it('one GST rate at a time per brand, whatever HSN the rows carry', async () => {
    const item = await seedItem('Gstol');
    await owner.query(
      `INSERT INTO catalog.tax_rate (id, brand_product_id, hsn, gst_rate_bp, effective_from, notification_ref)
       VALUES ($1, $2, '3004', 500, $3::date, 'x')`,
      [newId(), item.brandId, shift(-10)]
    );
    await expect(
      owner.query(
        `INSERT INTO catalog.tax_rate (id, brand_product_id, hsn, gst_rate_bp, effective_from, notification_ref)
         VALUES ($1, $2, '30049099', 1200, $3::date, 'x')`,
        [newId(), item.brandId, shift(-5)]
      )
    ).rejects.toThrow(/tax_no_overlap/);
  });
});
