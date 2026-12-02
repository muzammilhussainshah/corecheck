'use client';

import {
  type ComboboxItem,
  type ComboboxLikeRenderOptionInput,
  type SelectProps,
  SimpleGrid,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import { personLabel, type UserSummary } from '@corecheck/shared';
import {
  useDisciplinesQuery,
  useTeamsQuery,
  useUsersQuery,
} from '../../lib/api';
import { useSession } from '../../lib/session';

/**
 * Options for picking a person: the label carries name, role and username
 * (searchable, and shown once chosen); the list shows the name with the
 * role and username beneath, so people with one name are told apart
 * (tracker 12).
 */
export const personOptions = (users: UserSummary[] | undefined) =>
  (users ?? []).map((user) => ({
    value: user.id,
    label: personLabel(user),
    name: `${user.firstName} ${user.lastName}`,
    detail: `${user.role.name} · ${user.username}`,
  }));

export const personSelectProps: Pick<
  SelectProps,
  'renderOption' | 'comboboxProps'
> = {
  comboboxProps: { width: 320, position: 'bottom-start' },
  renderOption: ({ option }: ComboboxLikeRenderOptionInput<ComboboxItem>) => {
    const person = option as ComboboxItem & { name?: string; detail?: string };
    return (
      <Stack gap={0}>
        <Text size="sm" fw={500}>
          {person.name ?? person.label}
        </Text>
        {person.detail && (
          <Text size="xs" c="dimmed">
            {person.detail}
          </Text>
        )}
      </Stack>
    );
  },
};

export interface AssigneeValues {
  assigneeUserId: string | null;
  assigneeTeamId: string | null;
  assigneeDisciplineId: string | null;
}

/**
 * Who the work goes to: a user, a team and/or a discipline (Appendix B,
 * SCH-004). At least one is needed; the API says so under the user field.
 */
export function AssigneeFields({
  value,
  onChange,
  error,
}: {
  value: AssigneeValues;
  onChange: (value: AssigneeValues) => void;
  error?: string;
}) {
  const { can } = useSession();
  const { data: users } = useUsersQuery(
    { page: 1, pageSize: 100, status: 'active' },
    { skip: !can('users.view') },
  );
  const { data: teams } = useTeamsQuery();
  const { data: disciplines } = useDisciplinesQuery();
  return (
    <SimpleGrid cols={{ base: 1, sm: 3 }}>
      <Select
        label="User"
        placeholder="Anyone in the team or discipline"
        searchable
        clearable
        data={personOptions(users?.items)}
        {...personSelectProps}
        value={value.assigneeUserId}
        onChange={(assigneeUserId) => onChange({ ...value, assigneeUserId })}
        error={error}
      />
      <Select
        label="Team"
        placeholder="No team"
        searchable
        clearable
        data={(teams ?? [])
          .filter((t) => !t.archivedAt)
          .map((team) => ({
            value: team.id,
            label: team.name,
          }))}
        value={value.assigneeTeamId}
        onChange={(assigneeTeamId) => onChange({ ...value, assigneeTeamId })}
      />
      <Select
        label="Discipline"
        placeholder="No discipline"
        searchable
        clearable
        data={(disciplines ?? [])
          .filter((d) => !d.archivedAt)
          .map((discipline) => ({
            value: discipline.id,
            label: discipline.name,
          }))}
        value={value.assigneeDisciplineId}
        onChange={(assigneeDisciplineId) =>
          onChange({ ...value, assigneeDisciplineId })
        }
      />
    </SimpleGrid>
  );
}
