import { type EntityManager, QueryFailedError } from 'typeorm';
import {
  insertWithUsername,
  usernameBase,
  usernameCandidates,
} from './username.js';

describe('usernames (USR-001)', () => {
  it('joins first and last name in lower case', () => {
    expect(usernameBase('John', 'Smith')).toBe('johnsmith');
  });

  it('drops accents, spaces, apostrophes and hyphens', () => {
    expect(usernameBase('José', "O'Connor-Smith")).toBe('joseoconnorsmith');
    expect(usernameBase('Zoë', 'van der Berg')).toBe('zoevanderberg');
  });

  it('caps the name part at twenty letters', () => {
    expect(
      usernameBase('Maximilianus', 'Wolfeschlegelsteinhausen'),
    ).toHaveLength(20);
  });

  it('falls back to "user" when a name has no Latin letters', () => {
    expect(usernameBase('محمد', 'علی')).toBe('user');
  });

  it('tries two-digit suffixes before three-digit ones', () => {
    const candidates = [...usernameCandidates('ann')];
    expect(candidates.slice(0, 20).every((c) => /^ann\d{2}$/.test(c))).toBe(
      true,
    );
    expect(candidates.slice(20).every((c) => /^ann\d{3}$/.test(c))).toBe(true);
    expect(candidates.every((c) => !c.startsWith('ann0'))).toBe(true);
  });

  it('tries another name when someone else takes it first', async () => {
    const taken = new QueryFailedError(
      'insert',
      [],
      Object.assign(new Error(), {
        code: '23505',
        constraint: 'users_username_key',
      }),
    );
    const manager = {
      query: (sql: string) =>
        Promise.resolve(sql.startsWith('select') ? [{ taken: false }] : []),
    } as unknown as EntityManager;
    const insert = vi
      .fn()
      .mockRejectedValueOnce(taken)
      .mockResolvedValue({ identifiers: [{ id: 'u1' }] });
    const user = await insertWithUsername(manager, 'Ann', 'Lee', insert);
    expect(insert).toHaveBeenCalledTimes(2);
    expect(user).toEqual({ id: 'u1', username: insert.mock.lastCall![0] });
  });
});
