import { BadRequestException } from '@nestjs/common';
import { isEmail } from 'class-validator';
import { requireText } from './requireText';

/**
 * Checks that a request names one email address. A mail transport also reads
 * `a@example.com, b@example.com` and `Someone <a@example.com>`, which would get
 * around the limit on how many emails an address can be sent.
 */
export function requireEmailAddress(value: unknown): asserts value is string {
  requireText(value, 'email');
  if (!isEmail(value.trim(), { require_tld: false })) {
    throw new BadRequestException('email must be an email address');
  }
}
