import { createHmac, hkdfSync, randomInt } from 'node:crypto';
import { ErrorCode } from '@chemist/contracts';
import { normalizeIndianMobile, type IndianMobile } from '@chemist/domain';
import { type Cache } from '../../infra/redis.js';
import { AppError } from '../../shared/errors.js';
import { type PiiCrypto } from '../../shared/pii-crypto.js';
import { type OtpSender } from './otp.sender.js';

export const OTP_RULES = {
  codeTtlSeconds: 5 * 60,
  resendCooldownSeconds: 30,
  maxPer15Minutes: 3,
  maxPerDay: 10,
  maxWrongAttempts: 5
} as const;

/**
 * Atomic send gate. KEYS: cooldown, 15-minute counter, daily counter.
 * Returns {0, 0} when allowed (and records the send), else {reason, secondsToWait}.
 */
const SEND_GATE_LUA = `
if redis.call('EXISTS', KEYS[1]) == 1 then return {1, redis.call('TTL', KEYS[1])} end
if tonumber(redis.call('GET', KEYS[2]) or '0') >= tonumber(ARGV[2]) then return {2, redis.call('TTL', KEYS[2])} end
if tonumber(redis.call('GET', KEYS[3]) or '0') >= tonumber(ARGV[3]) then return {3, redis.call('TTL', KEYS[3])} end
redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
if redis.call('INCR', KEYS[2]) == 1 then redis.call('EXPIRE', KEYS[2], 900) end
if redis.call('INCR', KEYS[3]) == 1 then redis.call('EXPIRE', KEYS[3], 86400) end
return {0, 0}`;

/**
 * Atomic check of a submitted code. KEYS: code hash. ARGV: candidate hash, max wrong attempts.
 * 1 = correct (code deleted: single use), 0 = wrong, -1 = no live code, -2 = wrong and now burned.
 */
const VERIFY_LUA = `
local h = redis.call('HGET', KEYS[1], 'h')
if not h then return {-1, 0} end
if h == ARGV[1] then redis.call('DEL', KEYS[1]) return {1, 0} end
local a = redis.call('HINCRBY', KEYS[1], 'a', 1)
if a >= tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]) return {-2, 0} end
return {0, tonumber(ARGV[2]) - a}`;

export interface OtpServiceDeps {
  redis: Cache;
  crypto: PiiCrypto;
  sender: OtpSender;
  /** Master key the OTP hashing key is derived from. */
  secret: Buffer;
  echoCodes: boolean;
}

export function parsePhone(input: string): IndianMobile {
  const phone = normalizeIndianMobile(input);
  if (!phone) throw new AppError(400, ErrorCode.INVALID_PHONE, 'Enter a valid 10-digit Indian mobile number');
  return phone;
}

const unavailable = () =>
  new AppError(503, ErrorCode.SERVICE_UNAVAILABLE, 'Login codes are temporarily unavailable, try again shortly');

export function createOtpService(deps: OtpServiceDeps) {
  const codeKey = Buffer.from(hkdfSync('sha256', deps.secret, Buffer.alloc(0), 'chemist-os/otp-code', 32));
  // Hash tag {…} keeps one phone's keys in the same slot if the store is ever clustered.
  const keys = (phone: IndianMobile) => {
    const id = Buffer.from(deps.crypto.blindIndex(phone)).toString('hex');
    return { code: `otp:{${id}}:code`, cooldown: `otp:{${id}}:cd`, n15: `otp:{${id}}:n15`, nDay: `otp:{${id}}:nd`, id };
  };
  const hashCode = (id: string, code: string) => createHmac('sha256', codeKey).update(`${id}:${code}`).digest('hex');

  return {
    async request(phoneInput: string, lang = 'hi') {
      const phone = parsePhone(phoneInput);
      const k = keys(phone);

      let gate: [number, number];
      try {
        gate = (await deps.redis.eval(
          SEND_GATE_LUA,
          3,
          k.cooldown,
          k.n15,
          k.nDay,
          OTP_RULES.resendCooldownSeconds,
          OTP_RULES.maxPer15Minutes,
          OTP_RULES.maxPerDay
        )) as [number, number];
      } catch {
        throw unavailable();
      }
      if (gate[0] !== 0) {
        throw new AppError(429, ErrorCode.RATE_LIMITED, 'Too many codes requested, wait and try again', {
          retryAfterSeconds: Math.max(gate[1], 1)
        });
      }

      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      try {
        await deps.redis
          .multi()
          .del(k.code)
          .hset(k.code, 'h', hashCode(k.id, code), 'a', '0')
          .expire(k.code, OTP_RULES.codeTtlSeconds)
          .exec();
      } catch {
        throw unavailable();
      }

      try {
        await deps.sender.send(phone, code, lang);
      } catch {
        await deps.redis.del(k.code).catch(() => undefined);
        throw unavailable();
      }

      return {
        expiresInSeconds: OTP_RULES.codeTtlSeconds,
        resendAfterSeconds: OTP_RULES.resendCooldownSeconds,
        ...(deps.echoCodes ? { devCode: code } : {})
      };
    },

    /** Returns the verified phone number, or throws OTP_INVALID / OTP_EXPIRED. */
    async verify(phoneInput: string, code: string): Promise<IndianMobile> {
      const phone = parsePhone(phoneInput);
      const k = keys(phone);
      let result: [number, number];
      try {
        result = (await deps.redis.eval(VERIFY_LUA, 1, k.code, hashCode(k.id, code), OTP_RULES.maxWrongAttempts)) as [
          number,
          number
        ];
      } catch {
        throw unavailable();
      }
      switch (result[0]) {
        case 1:
          return phone;
        case 0:
          throw new AppError(400, ErrorCode.OTP_INVALID, 'Wrong code', { attemptsLeft: result[1] });
        default:
          throw new AppError(400, ErrorCode.OTP_EXPIRED, 'This code has expired, request a new one');
      }
    }
  };
}

export type OtpService = ReturnType<typeof createOtpService>;
