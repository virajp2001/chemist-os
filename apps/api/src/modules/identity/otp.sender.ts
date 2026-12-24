import { type IndianMobile } from '@chemist/domain';

/**
 * Delivers a login code. Production implementations (WhatsApp utility template first, then a
 * DLT-registered SMS vendor as fallback) plug in here once the client's accounts exist.
 * Messages carry only the code and app name: never a medicine name or shop data.
 */
export interface OtpSender {
  readonly name: string;
  send(phone: IndianMobile, code: string, lang: string): Promise<void>;
}

/**
 * Development sender: delivers nothing and never logs the code. Codes are kept in memory so
 * tests can read them, and returned in the API response only when OTP_DEV_ECHO=true (refused in production).
 */
export class DevOtpSender implements OtpSender {
  readonly name = 'dev';
  private readonly codes = new Map<string, string>();

  async send(phone: IndianMobile, code: string): Promise<void> {
    if (this.codes.size >= 1_000) this.codes.delete(this.codes.keys().next().value!);
    this.codes.set(phone, code);
  }

  lastCodeFor(phone: string): string | undefined {
    return this.codes.get(phone);
  }
}
