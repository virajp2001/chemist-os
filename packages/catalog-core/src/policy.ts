import {
  channelSchema,
  type Channel,
  type ChannelPolicyRow,
  type KillSwitchRow,
  type PolicyAction,
  type PolicyRuleKey,
  type ScheduleClass
} from '@chemist/contracts';
import { assertIsoDate, isEffective } from './dates.js';

/** Actions from most permissive to most restrictive (same order as the contract enum). */
export const POLICY_ACTION_ORDER = [
  'ALLOW',
  'ALLOW_RX_CHECK',
  'HIDE',
  'BLOCK'
] as const satisfies readonly PolicyAction[];

const ACTION_RANK: ReadonlyMap<PolicyAction, number> = new Map(POLICY_ACTION_ORDER.map((a, i) => [a, i]));

function actionRank(action: PolicyAction): number {
  const rank = ACTION_RANK.get(action);
  if (rank === undefined) throw new TypeError(`unknown policy action: ${String(action)}`);
  return rank;
}

/** The more restrictive of two actions (ALLOW < ALLOW_RX_CHECK < HIDE < BLOCK). */
export function mostRestrictive(a: PolicyAction, b: PolicyAction): PolicyAction {
  return actionRank(b) > actionRank(a) ? b : a;
}

/** Kill switch key that blocks a whole channel. */
export function channelKillSwitchKey(channel: Channel): string {
  return `channel:${channel}`;
}

const STATE_CODE = /^[A-Z]{2,3}$/;

export interface ChannelEvaluationInput {
  /** The product's classes in force; empty means unclassified (the UNCLASSIFIED rule applies). */
  classes: readonly ScheduleClass[];
  /** Partly classified (see resolveClasses): the UNCLASSIFIED rule applies as well as the classes' rules. */
  unclassified?: boolean;
  channel: Channel;
  /** Upper-case state code (e.g. UP), or null to evaluate national rules only. */
  stateCode: string | null;
  /** Business date, ISO YYYY-MM-DD. */
  on: string;
  policies: readonly ChannelPolicyRow[];
  /** ACTIVE kill switches only (the caller drops released ones). Switches for other states are ignored. */
  killSwitches: readonly KillSwitchRow[];
}

export interface ChannelDecision {
  action: PolicyAction;
  /** Human-readable reasons (rule keys, channels, states, switch keys only; never product or person data). */
  reasons: string[];
}

function scopeLabel(stateCode: string | null): string {
  return stateCode === null ? 'national' : `state ${stateCode}`;
}

/** The switch engaged for this flag that applies here (national first), or undefined. */
function engagedSwitch(
  killSwitches: readonly KillSwitchRow[],
  flagKey: string,
  stateCode: string | null
): KillSwitchRow | undefined {
  return (
    killSwitches.find((k) => k.flagKey === flagKey && k.stateCode === null) ??
    (stateCode === null ? undefined : killSwitches.find((k) => k.flagKey === flagKey && k.stateCode === stateCode))
  );
}

function evaluateRuleKey(ruleKey: PolicyRuleKey, input: ChannelEvaluationInput, reasons: string[]): PolicyAction {
  const { channel, stateCode, on } = input;
  const tag = `${ruleKey}/${channel}`;
  const inForce = input.policies.filter((p) => p.ruleKey === ruleKey && p.channel === channel && isEffective(p, on));
  const national = inForce.filter((p) => p.stateCode === null);
  const state = stateCode === null ? [] : inForce.filter((p) => p.stateCode === stateCode);
  if (national.length === 0) {
    reasons.push(`no national rule for ${tag}`);
    return 'BLOCK';
  }
  // A state may tighten national law, never relax it: the most restrictive of every row in force here wins.
  const considered = [...national, ...state];
  let action: PolicyAction = 'ALLOW';
  for (const row of considered) action = mostRestrictive(action, row.action);
  if (national.length > 1 || state.length > 1) {
    reasons.push(`conflicting rules for ${tag}; most restrictive used`);
  }
  reasons.push(`${tag}: ${action} (national${state.length > 0 ? ` + state ${stateCode}` : ''} rules)`);
  // Every considered row's flag is checked, so neither a tie nor a state row can dodge a kill switch.
  for (const row of considered) {
    if (row.flagKey === null) continue;
    const engaged = engagedSwitch(input.killSwitches, row.flagKey, stateCode);
    if (engaged !== undefined) {
      reasons.push(`kill switch ${row.flagKey} engaged (${scopeLabel(engaged.stateCode)}) for ${tag}`);
      action = 'BLOCK';
    }
  }
  return action;
}

/**
 * Decides what a channel may do with a product.
 *
 * For each rule key (each class, plus UNCLASSIFIED when there are none or the product is partly classified) the
 * in-force rows for the channel are taken: no national row → BLOCK (fail closed); otherwise the most restrictive of
 * the national rows and this state's rows (a state can tighten, never relax). An engaged kill switch on any of those
 * rows' flags (national or this state) → BLOCK, and so does an engaged `channel:<CHANNEL>` switch. The result is the
 * most restrictive across rule keys.
 *
 * @throws TypeError for a bad date or state code.
 */
export function evaluateChannel(input: ChannelEvaluationInput): ChannelDecision {
  assertIsoDate(input.on, 'on');
  if (input.stateCode !== null && !STATE_CODE.test(input.stateCode)) {
    throw new TypeError('stateCode must be 2-3 upper-case letters or null');
  }
  const reasons: string[] = [];
  const ruleKeys: PolicyRuleKey[] = [...new Set(input.classes)];
  if (ruleKeys.length === 0 || input.unclassified === true) ruleKeys.push('UNCLASSIFIED');
  let action: PolicyAction = 'ALLOW';
  for (const ruleKey of ruleKeys) {
    action = mostRestrictive(action, evaluateRuleKey(ruleKey, input, reasons));
  }
  const channelKey = channelKillSwitchKey(input.channel);
  const channelSwitch = engagedSwitch(input.killSwitches, channelKey, input.stateCode);
  if (channelSwitch !== undefined) {
    reasons.push(`kill switch ${channelKey} engaged (${scopeLabel(channelSwitch.stateCode)})`);
    action = 'BLOCK';
  }
  return { action, reasons };
}

/** All channels, in contract order. */
export const CHANNELS: readonly Channel[] = channelSchema.options;

/** {@link evaluateChannel} for every channel at once (for brand detail screens and device caches). */
export function evaluateAllChannels(input: Omit<ChannelEvaluationInput, 'channel'>): Record<Channel, PolicyAction> {
  const result: Partial<Record<Channel, PolicyAction>> = {};
  for (const channel of CHANNELS) {
    result[channel] = evaluateChannel({ ...input, channel }).action;
  }
  return result as Record<Channel, PolicyAction>;
}
