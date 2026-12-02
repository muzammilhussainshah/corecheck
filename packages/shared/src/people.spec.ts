import { describe, expect, it } from 'vitest';
import { personLabel } from './people.js';

describe('personLabel', () => {
  it('tells people with the same name apart by role and username', () => {
    const base = { firstName: 'Abdullah', lastName: 'Shah' };
    const labels = [
      personLabel({
        ...base,
        username: 'abdullahshah34',
        role: { name: 'Operative' },
      }),
      personLabel({
        ...base,
        username: 'abdullahshah63',
        role: { name: 'Admin' },
      }),
    ];
    expect(labels).toEqual([
      'Abdullah Shah · Operative · abdullahshah34',
      'Abdullah Shah · Admin · abdullahshah63',
    ]);
    expect(new Set(labels).size).toBe(2);
  });

  it('leaves out a missing role', () => {
    expect(
      personLabel({ firstName: 'Sam', lastName: 'Lee', username: 'samlee1' }),
    ).toBe('Sam Lee · samlee1');
  });
});
