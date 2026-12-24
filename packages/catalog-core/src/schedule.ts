import type { AssignmentTarget, RegisterKind, RegulatoryStatus, ScheduleClass } from '@chemist/contracts';
import { assertIsoDate, isEffective } from './dates.js';

/**
 * Schedule classes from most to least restrictive. Used to sort classes for display and to pick the register.
 * BANNED > NDPS > X > H1 > RESTRICTED_FDC > H > C1 > C > LICENSED_SELLER_ONLY > G > OTC.
 */
export const SCHEDULE_SEVERITY = [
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
] as const satisfies readonly ScheduleClass[];

// Compile-time check: every contract class has a severity.
type AssertNever<T extends never> = T;
type _AllClassesRanked = AssertNever<Exclude<ScheduleClass, (typeof SCHEDULE_SEVERITY)[number]>>;

const SEVERITY_RANK: ReadonlyMap<ScheduleClass, number> = new Map(SCHEDULE_SEVERITY.map((c, i) => [c, i]));

/** Classes that need a prescription. OTC, G, C, C1 and LICENSED_SELLER_ONLY alone do not. */
const RX_CLASSES: ReadonlySet<ScheduleClass> = new Set<ScheduleClass>([
  'H',
  'H1',
  'X',
  'NDPS',
  'RESTRICTED_FDC',
  'BANNED'
]);

function rankOf(c: ScheduleClass): number {
  const rank = SEVERITY_RANK.get(c);
  if (rank === undefined) throw new TypeError(`unknown schedule class: ${String(c)}`);
  return rank;
}

/** Negative when `a` is more restrictive than `b`. */
export function compareSeverity(a: ScheduleClass, b: ScheduleClass): number {
  return rankOf(a) - rankOf(b);
}

/** De-duplicates and sorts classes, most restrictive first. */
export function sortClasses(classes: readonly ScheduleClass[]): ScheduleClass[] {
  return [...new Set(classes)].sort(compareSeverity);
}

/** An APPROVED schedule assignment that touches one brand (its own, its generic's, or an ingredient substance's). */
export interface Assignment {
  targetType: AssignmentTarget;
  /** The substance, generic or brand id. Required on SUBSTANCE rows when the caller passes substanceIds. */
  targetId?: string;
  class: ScheduleClass;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface ResolvedClasses {
  /** Classes in force, most restrictive first; empty means unclassified. */
  classes: ScheduleClass[];
  /** The level the classes came from, or null when unclassified. */
  level: AssignmentTarget | null;
  /**
   * True when the classes come from the substance level but at least one ingredient has no substance assignment
   * in force: the product is only partly classified and must be treated as unclassified as well (fail closed).
   */
  partial: boolean;
}

/** Controlled classes that no more specific assignment can remove (a brand-level OTC never erases NDPS). */
export const STICKY_CLASSES: ReadonlySet<ScheduleClass> = new Set<ScheduleClass>(['BANNED', 'NDPS', 'X']);

export interface ResolveOptions {
  /** Every ingredient substance id of the product. Enables the partly-classified check. */
  substanceIds?: readonly string[];
}

const SPECIFICITY: Record<AssignmentTarget, number> = { SUBSTANCE: 1, GENERIC: 2, BRAND: 3 };

/**
 * Resolves the classes of one brand on a date. The most specific level with any assignment in force wins
 * (BRAND over GENERIC over SUBSTANCE), so a brand-level OTC assignment exempts a low-strength brand of an H salt.
 * Within the winning level the classes are united. Nothing in force anywhere → unclassified.
 * Exceptions, both fail closed: BANNED, NDPS and X in force at any level are always kept ({@link STICKY_CLASSES});
 * and when the substance level wins but an ingredient has no substance assignment, the result is {@link
 * ResolvedClasses.partial}.
 */
export function resolveClasses(
  assignments: readonly Assignment[],
  on: string,
  options: ResolveOptions = {}
): ResolvedClasses {
  assertIsoDate(on, 'on');
  let level: AssignmentTarget | null = null;
  let classes: ScheduleClass[] = [];
  const sticky: ScheduleClass[] = [];
  const classifiedSubstances = new Set<string>();
  const checkPartial = (options.substanceIds?.length ?? 0) > 0;
  for (const a of assignments) {
    const specificity = SPECIFICITY[a.targetType];
    if (specificity === undefined) throw new TypeError(`unknown assignment target: ${String(a.targetType)}`);
    rankOf(a.class);
    if (checkPartial && a.targetType === 'SUBSTANCE' && a.targetId === undefined) {
      throw new TypeError('substance assignments need targetId when substanceIds are given');
    }
    if (!isEffective(a, on)) continue;
    if (STICKY_CLASSES.has(a.class)) sticky.push(a.class);
    if (a.targetType === 'SUBSTANCE' && a.targetId !== undefined) classifiedSubstances.add(a.targetId);
    if (level === null || specificity > SPECIFICITY[level]) {
      level = a.targetType;
      classes = [a.class];
    } else if (specificity === SPECIFICITY[level]) {
      classes.push(a.class);
    }
  }
  const partial =
    level === 'SUBSTANCE' && checkPartial && options.substanceIds!.some((id) => !classifiedSubstances.has(id));
  return { classes: sortClasses([...classes, ...sticky]), level, partial };
}

function registerFor(classes: readonly ScheduleClass[]): RegisterKind {
  if (classes.includes('NDPS')) return 'NDPS';
  if (classes.includes('X')) return 'X';
  if (classes.includes('H1')) return 'H1';
  return 'NONE';
}

/**
 * Projects classes onto the regulatory status every app shows and enforces.
 * No classes, or a partly classified product → unclassified, which fails closed: prescription required (and the
 * UNCLASSIFIED channel rules apply).
 */
export function projectRegulatory(
  classes: readonly ScheduleClass[],
  options: { partial?: boolean } = {}
): RegulatoryStatus {
  const sorted = sortClasses(classes);
  if (sorted.length === 0) {
    return { classes: [], unclassified: true, rxRequired: true, register: 'NONE', banned: false };
  }
  const partial = options.partial === true;
  return {
    classes: sorted,
    unclassified: partial,
    rxRequired: partial || sorted.some((c) => RX_CLASSES.has(c)),
    register: registerFor(sorted),
    banned: sorted.includes('BANNED')
  };
}
