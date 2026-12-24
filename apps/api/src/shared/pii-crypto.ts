import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/** Envelope format version, so keys and algorithms can be rotated without guessing. */
const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface PiiCrypto {
  /** Deterministic keyed hash for lookups (blind index). Same input → same output; not reversible. */
  blindIndex(value: string): Uint8Array<ArrayBuffer>;
  /** AES-256-GCM. Output: version(1) ‖ iv(12) ‖ tag(16) ‖ ciphertext. */
  encrypt(plain: string): Uint8Array<ArrayBuffer>;
  /** Throws if the data was tampered with or encrypted under another key. */
  decrypt(envelope: Uint8Array): string;
}

export function createPiiCrypto(keys: { blindIndexKey: Buffer; encryptionKey: Buffer }): PiiCrypto {
  if (keys.blindIndexKey.length !== 32 || keys.encryptionKey.length !== 32) {
    throw new TypeError('createPiiCrypto: keys must be 32 bytes');
  }
  return {
    blindIndex(value) {
      return new Uint8Array(createHmac('sha256', keys.blindIndexKey).update(value, 'utf8').digest());
    },
    encrypt(plain) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv('aes-256-gcm', keys.encryptionKey, iv);
      const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return new Uint8Array(Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]));
    },
    decrypt(envelope) {
      const buf = Buffer.from(envelope);
      if (buf.length < 1 + IV_BYTES + TAG_BYTES || buf[0] !== VERSION) {
        throw new Error('decrypt: unsupported envelope');
      }
      const iv = buf.subarray(1, 1 + IV_BYTES);
      const tag = buf.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
      const decipher = createDecipheriv('aes-256-gcm', keys.encryptionKey, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(buf.subarray(1 + IV_BYTES + TAG_BYTES)), decipher.final()]).toString(
        'utf8'
      );
    }
  };
}
