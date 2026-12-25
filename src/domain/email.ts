// E-mail helpers for household invitations (pure, no Firebase).

/** Lowercased and trimmed; the rules compare against the lowercased token email. */
export function normalizeEmail(s: string): string {
  return s.trim().toLowerCase();
}

/** Plain address check, enough to catch typos; Google decides the rest at sign-in. */
export function isValidEmail(s: string): boolean {
  return s.length <= 254 && /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i.test(s);
}

/** Household members; the rules allow at most this many. */
export const MAX_MEMBERS = 20;
