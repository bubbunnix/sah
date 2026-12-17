/**
 * Security Rules Adversarial Verification Suite ("Dirty Dozen")
 * Run against Firebase Emulator Suite when testing locally with @firebase/rules-unit-testing.
 */

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated read on /characters/char_1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unauthorized verified user list on /characters', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Email spoofing (email_verified: false) read on /lore/lore_1', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Identity spoofing on create (/characters with mismatched ownerId)', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow ghost field on create (/lore with isAdmin: true)', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow ghost field on update (/characters adding extra key)', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Immutable ownerId mutation on update (/storylines)', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Spoofed client timestamp on create instead of serverTimestamp', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Oversized path ID poisoning (> 128 chars)', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Unbounded tags list (> 25 items)', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Orphaned message creation on nonexistent conversation', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Value type poisoning on userSettings.creativity', expected: 'PERMISSION_DENIED' },
] as const;
