/** What a person picker needs to tell people apart. */
export interface PersonLike {
  firstName: string;
  lastName: string;
  username: string;
  role?: { name: string } | null;
}

/**
 * The label of a person in an assignment list: name, role and username, so
 * two people with the same name cannot be confused (tracker 12), e.g.
 * "Abdullah Shah · Operative · abdullahshah34".
 */
export const personLabel = (person: PersonLike): string =>
  [
    `${person.firstName} ${person.lastName}`.trim(),
    person.role?.name,
    person.username,
  ]
    .filter(Boolean)
    .join(' · ');
