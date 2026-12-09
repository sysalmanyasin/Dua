import { describe, expect, it } from 'vitest';
import { parseRecoveryHash } from '../../js/core/recoveryLink.js';

describe('parseRecoveryHash', () => {
  it('reads a recovery link', () => {
    expect(parseRecoveryHash('#access_token=a&refresh_token=r&type=recovery')).toEqual({
      kind: 'recovery',
      accessToken: 'a',
      refreshToken: 'r',
    });
  });
  it('reads an expired link', () => {
    expect(parseRecoveryHash('#error=access_denied&error_code=otp_expired')).toEqual({ kind: 'error', code: 'otp_expired' });
  });
  it('ignores a link of another type or missing tokens', () => {
    expect(parseRecoveryHash('#access_token=a&refresh_token=r&type=signup').kind).toBe('none');
    expect(parseRecoveryHash('#type=recovery').kind).toBe('none');
  });
  it('ignores normal routes and empty input', () => {
    expect(parseRecoveryHash('#/sales').kind).toBe('none');
    expect(parseRecoveryHash('').kind).toBe('none');
    expect(parseRecoveryHash(undefined).kind).toBe('none');
  });
});
