import { describe, expect, it } from 'vitest';
import { isValidEmail, normalizeEmail } from './email';

describe('email', () => {
  it('normalizes case and spaces', () => {
    expect(normalizeEmail('  K.Novak@Gmail.COM ')).toBe('k.novak@gmail.com');
  });

  it.each([
    ['k.krastenicsova@gmail.com', true],
    ['a+b@sub.example.sk', true],
    ['bez-zavinaca.sk', false],
    ['a@b', false],
    ['a b@c.sk', false],
    ['a@b.sk, c@d.sk', false],
    ['', false],
  ])('%s → %s', (email, ok) => {
    expect(isValidEmail(email)).toBe(ok);
  });
});
