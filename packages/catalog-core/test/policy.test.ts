import type { Channel, ChannelPolicyRow, KillSwitchRow, PolicyAction, PolicyRuleKey } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import {
  CHANNELS,
  POLICY_ACTION_ORDER,
  channelKillSwitchKey,
  evaluateAllChannels,
  evaluateChannel,
  mostRestrictive,
  type ChannelEvaluationInput
} from '../src/index.js';

const ON = '2026-06-01';
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

function rule(
  ruleKey: PolicyRuleKey,
  channel: Channel,
  action: PolicyAction,
  over: Partial<ChannelPolicyRow> = {}
): ChannelPolicyRow {
  return {
    id: uuid(),
    ruleKey,
    channel,
    action,
    stateCode: null,
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    flagKey: null,
    ...over
  };
}

function kill(flagKey: string, stateCode: string | null = null): KillSwitchRow {
  return { id: uuid(), flagKey, stateCode, reason: 'ops', engagedAt: '2026-05-01T00:00:00.000Z' };
}

function evaluate(over: Partial<ChannelEvaluationInput>) {
  return evaluateChannel({
    classes: [],
    channel: 'RESERVE',
    stateCode: null,
    on: ON,
    policies: [],
    killSwitches: [],
    ...over
  });
}

describe('mostRestrictive', () => {
  it('follows ALLOW < ALLOW_RX_CHECK < HIDE < BLOCK', () => {
    expect(POLICY_ACTION_ORDER).toEqual(['ALLOW', 'ALLOW_RX_CHECK', 'HIDE', 'BLOCK']);
    for (const [i, x] of POLICY_ACTION_ORDER.entries()) {
      for (const [j, y] of POLICY_ACTION_ORDER.entries()) {
        expect(mostRestrictive(x, y)).toBe(POLICY_ACTION_ORDER[Math.max(i, j)]);
      }
    }
  });

  it('rejects an unknown action', () => {
    expect(() => mostRestrictive('ALLOW', 'MAYBE' as PolicyAction)).toThrow(TypeError);
  });
});

describe('evaluateChannel', () => {
  const policies = [
    rule('OTC', 'RESERVE', 'ALLOW'),
    rule('H', 'RESERVE', 'ALLOW_RX_CHECK'),
    rule('H', 'RESERVE', 'BLOCK', { stateCode: 'KL' }),
    rule('H1', 'RESERVE', 'HIDE'),
    rule('X', 'RESERVE', 'BLOCK'),
    rule('UNCLASSIFIED', 'RESERVE', 'BLOCK'),
    rule('OTC', 'COUNTER', 'ALLOW'),
    rule('UNCLASSIFIED', 'COUNTER', 'ALLOW_RX_CHECK')
  ];

  it('national rule applies', () => {
    expect(evaluate({ classes: ['H'], policies })).toEqual({
      action: 'ALLOW_RX_CHECK',
      reasons: ['H/RESERVE: ALLOW_RX_CHECK (national rules)']
    });
  });

  it('a state rule can tighten national law but never relax it', () => {
    expect(evaluate({ classes: ['H'], stateCode: 'KL', policies }).action).toBe('BLOCK');
    const permissive = [rule('H', 'RESERVE', 'BLOCK'), rule('H', 'RESERVE', 'ALLOW_RX_CHECK', { stateCode: 'UP' })];
    expect(evaluate({ classes: ['H'], stateCode: 'UP', policies: permissive })).toEqual({
      action: 'BLOCK',
      reasons: ['H/RESERVE: BLOCK (national + state UP rules)']
    });
  });

  it('a national flag kill switch still bites when a state row exists', () => {
    const rows = [
      rule('X', 'COUNTER', 'ALLOW_RX_CHECK', { flagKey: 'x.counter' }),
      rule('X', 'COUNTER', 'ALLOW_RX_CHECK', { stateCode: 'UP' })
    ];
    const killSwitches = [kill('x.counter')];
    expect(evaluate({ classes: ['X'], channel: 'COUNTER', stateCode: 'UP', policies: rows, killSwitches }).action).toBe(
      'BLOCK'
    );
  });

  it('a partly classified product also gets the UNCLASSIFIED rule', () => {
    expect(evaluate({ classes: ['OTC'], channel: 'COUNTER', policies }).action).toBe('ALLOW');
    expect(evaluate({ classes: ['OTC'], channel: 'COUNTER', unclassified: true, policies }).action).toBe(
      'ALLOW_RX_CHECK'
    );
    expect(evaluate({ classes: ['OTC'], unclassified: true, policies }).action).toBe('BLOCK');
  });

  it('falls back to national when the state has no rule', () => {
    expect(evaluate({ classes: ['H'], stateCode: 'UP', policies }).action).toBe('ALLOW_RX_CHECK');
  });

  it('ignores another state when evaluating nationally', () => {
    expect(evaluate({ classes: ['H'], stateCode: null, policies }).action).toBe('ALLOW_RX_CHECK');
  });

  it('missing rule → BLOCK (fail closed)', () => {
    expect(evaluate({ classes: ['NDPS'], policies })).toEqual({
      action: 'BLOCK',
      reasons: ['no national rule for NDPS/RESERVE']
    });
    expect(evaluate({ classes: ['OTC'], channel: 'DELIVERY', policies }).action).toBe('BLOCK');
    expect(evaluate({ classes: ['OTC'], policies: [] }).action).toBe('BLOCK');
  });

  it('a state-only rule without a national rule never allows (fail closed)', () => {
    const only = [rule('G', 'RESERVE', 'ALLOW', { stateCode: 'UP' })];
    expect(evaluate({ classes: ['G'], stateCode: 'UP', policies: only }).action).toBe('BLOCK');
    expect(evaluate({ classes: ['G'], stateCode: 'MH', policies: only }).action).toBe('BLOCK');
    expect(evaluate({ classes: ['G'], stateCode: null, policies: only }).action).toBe('BLOCK');
  });

  it('unclassified uses the UNCLASSIFIED rule', () => {
    expect(evaluate({ classes: [], channel: 'COUNTER', policies })).toEqual({
      action: 'ALLOW_RX_CHECK',
      reasons: ['UNCLASSIFIED/COUNTER: ALLOW_RX_CHECK (national rules)']
    });
    expect(evaluate({ classes: [], policies }).action).toBe('BLOCK');
  });

  it('unclassified with no UNCLASSIFIED rule → BLOCK', () => {
    const allowAll = (['OTC', 'G', 'H'] as const).map((k) => rule(k, 'PUBLIC_SEARCH', 'ALLOW'));
    expect(evaluate({ classes: [], channel: 'PUBLIC_SEARCH', policies: allowAll })).toEqual({
      action: 'BLOCK',
      reasons: ['no national rule for UNCLASSIFIED/PUBLIC_SEARCH']
    });
  });

  it.each<[ChannelEvaluationInput['classes'], PolicyAction]>([
    [['OTC'], 'ALLOW'],
    [['OTC', 'H'], 'ALLOW_RX_CHECK'],
    [['H', 'H1'], 'HIDE'],
    [['H1', 'OTC', 'H'], 'HIDE'],
    [['H1', 'X'], 'BLOCK'],
    [['OTC', 'NDPS'], 'BLOCK'],
    [['H', 'H'], 'ALLOW_RX_CHECK']
  ])('multi-class %j → %s (most restrictive)', (classes, expected) => {
    expect(evaluate({ classes, policies }).action).toBe(expected);
  });

  it('ignores expired and future rules; respects boundaries', () => {
    const timed = [
      rule('G', 'RESERVE', 'ALLOW', { effectiveFrom: '2026-01-01', effectiveTo: '2026-06-01' }),
      rule('G', 'RESERVE', 'HIDE', { effectiveFrom: '2026-06-01', effectiveTo: '2026-07-01' }),
      rule('G', 'RESERVE', 'ALLOW_RX_CHECK', { effectiveFrom: '2026-08-01' })
    ];
    expect(evaluate({ classes: ['G'], on: '2026-05-31', policies: timed }).action).toBe('ALLOW');
    expect(evaluate({ classes: ['G'], on: '2026-06-01', policies: timed }).action).toBe('HIDE');
    expect(evaluate({ classes: ['G'], on: '2026-06-30', policies: timed }).action).toBe('HIDE');
    expect(evaluate({ classes: ['G'], on: '2026-07-01', policies: timed }).action).toBe('BLOCK');
    expect(evaluate({ classes: ['G'], on: '2026-08-01', policies: timed }).action).toBe('ALLOW_RX_CHECK');
  });

  it('an expired state rule falls back to national', () => {
    const rows = [
      rule('G', 'RESERVE', 'ALLOW'),
      rule('G', 'RESERVE', 'BLOCK', { stateCode: 'UP', effectiveTo: '2026-03-01' })
    ];
    expect(evaluate({ classes: ['G'], stateCode: 'UP', policies: rows }).action).toBe('ALLOW');
  });

  it('a tie at the same level takes the most restrictive and says so', () => {
    const tie = [rule('G', 'RESERVE', 'ALLOW'), rule('G', 'RESERVE', 'HIDE'), rule('G', 'RESERVE', 'ALLOW_RX_CHECK')];
    expect(evaluate({ classes: ['G'], policies: tie })).toEqual({
      action: 'HIDE',
      reasons: ['conflicting rules for G/RESERVE; most restrictive used', 'G/RESERVE: HIDE (national rules)']
    });
    const stateTie = [
      ...tie,
      rule('G', 'RESERVE', 'ALLOW', { stateCode: 'UP' }),
      rule('G', 'RESERVE', 'BLOCK', { stateCode: 'UP' })
    ];
    expect(evaluate({ classes: ['G'], stateCode: 'UP', policies: stateTie }).action).toBe('BLOCK');
  });

  describe('kill switches', () => {
    const flagged = [
      rule('H', 'RESERVE', 'ALLOW_RX_CHECK', { flagKey: 'reserve.schedule_h' }),
      rule('OTC', 'RESERVE', 'ALLOW')
    ];

    it.each<[string, KillSwitchRow[], string | null, PolicyAction]>([
      ['none engaged', [], 'UP', 'ALLOW_RX_CHECK'],
      ['national flag switch', [kill('reserve.schedule_h')], 'UP', 'BLOCK'],
      ['national flag switch, national evaluation', [kill('reserve.schedule_h')], null, 'BLOCK'],
      ['this state flag switch', [kill('reserve.schedule_h', 'UP')], 'UP', 'BLOCK'],
      ['other state flag switch', [kill('reserve.schedule_h', 'MH')], 'UP', 'ALLOW_RX_CHECK'],
      ['state flag switch, national evaluation', [kill('reserve.schedule_h', 'UP')], null, 'ALLOW_RX_CHECK'],
      ['unrelated flag', [kill('delivery.otc')], 'UP', 'ALLOW_RX_CHECK'],
      ['national channel switch', [kill('channel:RESERVE')], 'UP', 'BLOCK'],
      ['this state channel switch', [kill('channel:RESERVE', 'UP')], 'UP', 'BLOCK'],
      ['other state channel switch', [kill('channel:RESERVE', 'MH')], 'UP', 'ALLOW_RX_CHECK'],
      ['other channel switch', [kill('channel:DELIVERY')], 'UP', 'ALLOW_RX_CHECK']
    ])('%s', (_name, killSwitches, stateCode, expected) => {
      expect(evaluate({ classes: ['H'], stateCode, policies: flagged, killSwitches }).action).toBe(expected);
    });

    it('a flag switch only blocks rule keys whose row carries the flag', () => {
      const killSwitches = [kill('reserve.schedule_h')];
      expect(evaluate({ classes: ['OTC'], policies: flagged, killSwitches }).action).toBe('ALLOW');
      expect(evaluate({ classes: ['OTC', 'H'], policies: flagged, killSwitches }).action).toBe('BLOCK');
    });

    it('a channel switch blocks even an allowed product and gives reasons', () => {
      expect(
        evaluate({
          classes: ['OTC'],
          stateCode: 'UP',
          policies: flagged,
          killSwitches: [kill('channel:RESERVE', 'UP')]
        })
      ).toEqual({
        action: 'BLOCK',
        reasons: ['OTC/RESERVE: ALLOW (national rules)', 'kill switch channel:RESERVE engaged (state UP)']
      });
    });

    it('reports the flag switch scope and never the free-text switch reason', () => {
      const result = evaluate({ classes: ['H'], policies: flagged, killSwitches: [kill('reserve.schedule_h')] });
      expect(result.reasons).toEqual([
        'H/RESERVE: ALLOW_RX_CHECK (national rules)',
        'kill switch reserve.schedule_h engaged (national) for H/RESERVE'
      ]);
      expect(result.reasons.join(' ')).not.toContain('ops');
    });

    it('a state rule flag is also checked', () => {
      const rows = [rule('G', 'RESERVE', 'ALLOW'), rule('G', 'RESERVE', 'ALLOW', { stateCode: 'UP', flagKey: 'up.g' })];
      expect(
        evaluate({ classes: ['G'], stateCode: 'UP', policies: rows, killSwitches: [kill('up.g', 'UP')] }).action
      ).toBe('BLOCK');
    });

    it('a tie cannot dodge a kill switch on any tied row', () => {
      const rows = [rule('G', 'RESERVE', 'HIDE'), rule('G', 'RESERVE', 'ALLOW', { flagKey: 'g.flag' })];
      expect(evaluate({ classes: ['G'], policies: rows, killSwitches: [kill('g.flag')] }).action).toBe('BLOCK');
    });

    it('helper builds the channel key', () => {
      expect(channelKillSwitchKey('DELIVERY')).toBe('channel:DELIVERY');
    });
  });

  it('validates date and state code', () => {
    expect(() => evaluate({ on: '01-06-2026' })).toThrow(TypeError);
    expect(() => evaluate({ stateCode: 'up' })).toThrow(TypeError);
    expect(() => evaluate({ stateCode: 'UTTAR' })).toThrow(TypeError);
  });
});

describe('evaluateAllChannels', () => {
  it('evaluates every contract channel', () => {
    const policies = [
      rule('OTC', 'COUNTER', 'ALLOW'),
      rule('OTC', 'RESERVE', 'ALLOW'),
      rule('OTC', 'PUBLIC_SEARCH', 'ALLOW'),
      rule('OTC', 'REMINDER', 'ALLOW_RX_CHECK'),
      rule('OTC', 'ADS', 'HIDE')
    ];
    const result = evaluateAllChannels({
      classes: ['OTC'],
      stateCode: 'UP',
      on: ON,
      policies,
      killSwitches: [kill('channel:PUBLIC_SEARCH', 'UP')]
    });
    expect(Object.keys(result).sort()).toEqual([...CHANNELS].sort());
    expect(result).toEqual({
      COUNTER: 'ALLOW',
      RESERVE: 'ALLOW',
      DELIVERY: 'BLOCK',
      PUBLIC_SEARCH: 'BLOCK',
      REMINDER: 'ALLOW_RX_CHECK',
      ADS: 'HIDE'
    });
  });
});
