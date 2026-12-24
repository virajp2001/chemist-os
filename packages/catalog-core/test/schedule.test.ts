import type { RegulatoryStatus, ScheduleClass } from '@chemist/contracts';
import { scheduleClassSchema } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import {
  SCHEDULE_SEVERITY,
  compareSeverity,
  projectRegulatory,
  resolveClasses,
  sortClasses,
  type Assignment
} from '../src/index.js';

const ON = '2026-06-01';

function a(
  targetType: Assignment['targetType'],
  cls: ScheduleClass,
  effectiveFrom = '2026-01-01',
  effectiveTo: string | null = null
): Assignment {
  return { targetType, class: cls, effectiveFrom, effectiveTo };
}

describe('severity', () => {
  it('ranks every contract class exactly once', () => {
    expect([...SCHEDULE_SEVERITY].sort()).toEqual([...scheduleClassSchema.options].sort());
  });

  it('documented order', () => {
    expect(SCHEDULE_SEVERITY).toEqual([
      'BANNED',
      'NDPS',
      'X',
      'H1',
      'RESTRICTED_FDC',
      'H',
      'C1',
      'C',
      'LICENSED_SELLER_ONLY',
      'G',
      'OTC'
    ]);
  });

  it('compareSeverity and sortClasses put the most restrictive first and de-duplicate', () => {
    expect(compareSeverity('X', 'H')).toBeLessThan(0);
    expect(compareSeverity('OTC', 'G')).toBeGreaterThan(0);
    expect(sortClasses(['OTC', 'H', 'NDPS', 'H', 'G'])).toEqual(['NDPS', 'H', 'G', 'OTC']);
  });

  it('rejects an unknown class', () => {
    expect(() => sortClasses(['H', 'Z' as ScheduleClass])).toThrow(TypeError);
  });
});

describe('resolveClasses', () => {
  it('no assignments → unclassified', () => {
    expect(resolveClasses([], ON)).toEqual({ classes: [], level: null, partial: false });
  });

  it('substance level applies when nothing more specific exists', () => {
    expect(resolveClasses([a('SUBSTANCE', 'H')], ON)).toEqual({ classes: ['H'], level: 'SUBSTANCE', partial: false });
  });

  it('brand-level exemption overrides a scheduled substance', () => {
    const assignments = [a('SUBSTANCE', 'H'), a('BRAND', 'OTC')];
    expect(resolveClasses(assignments, ON)).toEqual({ classes: ['OTC'], level: 'BRAND', partial: false });
  });

  it('generic overrides substance; brand overrides generic', () => {
    expect(resolveClasses([a('SUBSTANCE', 'H'), a('GENERIC', 'H1')], ON)).toEqual({
      classes: ['H1'],
      level: 'GENERIC',
      partial: false
    });
    expect(resolveClasses([a('GENERIC', 'H1'), a('SUBSTANCE', 'H'), a('BRAND', 'G')], ON)).toEqual({
      classes: ['G'],
      level: 'BRAND',
      partial: false
    });
  });

  it('unites classes within the winning level, most restrictive first', () => {
    const assignments = [a('SUBSTANCE', 'H'), a('SUBSTANCE', 'NDPS'), a('SUBSTANCE', 'H'), a('SUBSTANCE', 'X')];
    expect(resolveClasses(assignments, ON)).toEqual({
      classes: ['NDPS', 'X', 'H'],
      level: 'SUBSTANCE',
      partial: false
    });
  });

  it('ingredients of a combination unite at substance level', () => {
    // e.g. paracetamol (OTC) + codeine (NDPS): the combination carries both.
    expect(resolveClasses([a('SUBSTANCE', 'OTC'), a('SUBSTANCE', 'NDPS')], ON)).toEqual({
      classes: ['NDPS', 'OTC'],
      level: 'SUBSTANCE',
      partial: false
    });
  });

  it('ignores expired and future assignments', () => {
    const assignments = [
      a('SUBSTANCE', 'H'),
      a('BRAND', 'OTC', '2025-01-01', '2026-06-01'),
      a('GENERIC', 'X', '2026-06-02')
    ];
    expect(resolveClasses(assignments, ON)).toEqual({ classes: ['H'], level: 'SUBSTANCE', partial: false });
  });

  it.each([
    ['2026-05-31', { classes: ['H'], level: 'SUBSTANCE', partial: false }],
    ['2026-06-01', { classes: ['OTC'], level: 'BRAND', partial: false }],
    ['2026-12-31', { classes: ['OTC'], level: 'BRAND', partial: false }],
    ['2027-01-01', { classes: ['H'], level: 'SUBSTANCE', partial: false }]
  ])('date boundaries for a time-boxed brand exemption: %s', (on, expected) => {
    const assignments = [a('SUBSTANCE', 'H'), a('BRAND', 'OTC', '2026-06-01', '2027-01-01')];
    expect(resolveClasses(assignments, on)).toEqual(expected);
  });

  it('everything expired → unclassified', () => {
    expect(resolveClasses([a('SUBSTANCE', 'H', '2020-01-01', '2021-01-01')], ON)).toEqual({
      classes: [],
      level: null,
      partial: false
    });
  });

  it('validates input', () => {
    expect(() => resolveClasses([], '2026-13-01')).toThrow(TypeError);
    expect(() => resolveClasses([a('SUBSTANCE', 'H', 'bad')], ON)).toThrow(TypeError);
    expect(() => resolveClasses([a('PACK' as Assignment['targetType'], 'H')], ON)).toThrow(TypeError);
    expect(() => resolveClasses([a('BRAND', 'Q' as ScheduleClass)], ON)).toThrow(TypeError);
  });
});

describe('projectRegulatory', () => {
  const status = (classes: ScheduleClass[], over: Partial<RegulatoryStatus>): RegulatoryStatus => ({
    classes,
    unclassified: false,
    rxRequired: false,
    register: 'NONE',
    banned: false,
    ...over
  });

  it('unclassified fails closed', () => {
    expect(projectRegulatory([])).toEqual({
      classes: [],
      unclassified: true,
      rxRequired: true,
      register: 'NONE',
      banned: false
    });
  });

  it.each<[ScheduleClass, Partial<RegulatoryStatus>]>([
    ['OTC', {}],
    ['G', {}],
    ['C', {}],
    ['C1', {}],
    ['LICENSED_SELLER_ONLY', {}],
    ['H', { rxRequired: true }],
    ['RESTRICTED_FDC', { rxRequired: true }],
    ['H1', { rxRequired: true, register: 'H1' }],
    ['X', { rxRequired: true, register: 'X' }],
    ['NDPS', { rxRequired: true, register: 'NDPS' }],
    ['BANNED', { rxRequired: true, banned: true }]
  ])('%s alone', (cls, over) => {
    expect(projectRegulatory([cls])).toEqual(status([cls], over));
  });

  it.each<[ScheduleClass[], Partial<RegulatoryStatus>, ScheduleClass[]]>([
    [['H1', 'X'], { rxRequired: true, register: 'X' }, ['X', 'H1']],
    [['H1', 'NDPS', 'X'], { rxRequired: true, register: 'NDPS' }, ['NDPS', 'X', 'H1']],
    [['OTC', 'H'], { rxRequired: true }, ['H', 'OTC']],
    [['OTC', 'G', 'C'], {}, ['C', 'G', 'OTC']],
    [['H1', 'BANNED'], { rxRequired: true, register: 'H1', banned: true }, ['BANNED', 'H1']],
    [['OTC', 'OTC'], {}, ['OTC']]
  ])('combination %j', (classes, over, sorted) => {
    expect(projectRegulatory(classes)).toEqual(status(sorted, over));
  });

  it('every class combination keeps the invariants', () => {
    const all = SCHEDULE_SEVERITY;
    for (let mask = 1; mask < 1 << all.length; mask++) {
      const classes = all.filter((_, i) => (mask & (1 << i)) !== 0);
      const s = projectRegulatory(classes);
      expect(s.unclassified).toBe(false);
      expect(s.banned).toBe(classes.includes('BANNED'));
      if (s.register !== 'NONE') expect(s.rxRequired).toBe(true);
      if (s.banned) expect(s.rxRequired).toBe(true);
    }
  });
});

describe('fail-closed exceptions', () => {
  const sub = (id: string, klass: ScheduleClass) => ({ ...a('SUBSTANCE', klass), targetId: id });

  it('a brand or generic assignment never removes BANNED, NDPS or X from a lower level', () => {
    for (const klass of ['BANNED', 'NDPS', 'X'] as const) {
      const r = resolveClasses([a('SUBSTANCE', klass), a('BRAND', 'OTC')], ON);
      expect(r.classes).toEqual([klass, 'OTC']);
      expect(r.level).toBe('BRAND');
    }
    expect(resolveClasses([a('GENERIC', 'NDPS'), a('BRAND', 'G')], ON).classes).toEqual(['NDPS', 'G']);
    // a non-controlled class is still overridden
    expect(resolveClasses([a('SUBSTANCE', 'H'), a('BRAND', 'OTC')], ON).classes).toEqual(['OTC']);
  });

  it('a combination with an unclassified ingredient is partly classified', () => {
    const r = resolveClasses([sub('s1', 'OTC')], ON, { substanceIds: ['s1', 's2'] });
    expect(r).toEqual({ classes: ['OTC'], level: 'SUBSTANCE', partial: true });
    expect(projectRegulatory(r.classes, { partial: r.partial })).toEqual({
      classes: ['OTC'],
      unclassified: true,
      rxRequired: true,
      register: 'NONE',
      banned: false
    });
    expect(resolveClasses([sub('s1', 'OTC'), sub('s2', 'G')], ON, { substanceIds: ['s1', 's2'] }).partial).toBe(false);
  });

  it('an ingredient whose only assignment is not in force counts as unclassified', () => {
    const future = { ...a('SUBSTANCE', 'G', '2030-01-01'), targetId: 's2' };
    expect(resolveClasses([sub('s1', 'OTC'), future], ON, { substanceIds: ['s1', 's2'] }).partial).toBe(true);
  });

  it('a generic or brand assignment covers the whole product', () => {
    expect(resolveClasses([sub('s1', 'H'), a('GENERIC', 'H')], ON, { substanceIds: ['s1', 's2'] }).partial).toBe(false);
  });

  it('needs targetId on substance rows when substanceIds are given', () => {
    expect(() => resolveClasses([a('SUBSTANCE', 'H')], ON, { substanceIds: ['s1'] })).toThrow(TypeError);
  });
});
