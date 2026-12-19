'use client';

import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  MultiSelect,
  NumberInput,
  Stack,
  Switch,
  Text,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { useState } from 'react';
import {
  type ApiError,
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
  type NotificationRule,
  notificationRuleSchema,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  EmptyState,
  ErrorAlert,
  formatDateTime,
  Pill,
  showApiErrors,
  TableCard,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import {
  useNotificationSettingsQuery,
  useUpdateNotificationRuleMutation,
} from '../../../../lib/api';
import { useSession } from '../../../../lib/session';

type Roles = Array<{ id: string; name: string }>;

const roleNames = (ids: string[], roles: Roles) =>
  ids.map((id) => roles.find((role) => role.id === id)?.name ?? 'Archived role').join(', ');

function RuleModal({
  rule,
  roles,
  onClose,
}: {
  rule: NotificationRule;
  roles: Roles;
  onClose: () => void;
}) {
  const [update, { isLoading }] = useUpdateNotificationRuleMutation();
  const form = useForm({
    initialValues: {
      channels: rule.channels as NotificationChannel[],
      mandatory: rule.mandatory,
      recipientRoleIds: rule.recipientRoleIds,
      escalateAfterHours: rule.escalateAfterHours,
      escalateRoleIds: rule.escalateRoleIds,
    },
    validate: schemaResolver(notificationRuleSchema, { sync: true }),
  });
  const roleOptions = roles.map((role) => ({ value: role.id, label: role.name }));

  const submit = form.onSubmit(async (values) => {
    const result = await update({ kind: rule.kind, ...values });
    if (result.error) return showApiErrors(form, result.error as ApiError);
    onClose();
  });

  return (
    <Modal opened onClose={onClose} title={rule.label} size="lg">
      <form onSubmit={submit} noValidate>
        <Stack>
          <Text size="sm" c="dimmed">
            Sent to: {rule.audience}
          </Text>
          <Checkbox.Group
            label="Channels"
            description="How it is sent. At least one."
            required
            {...form.getInputProps('channels')}
          >
            <Group mt={6}>
              {NOTIFICATION_CHANNELS.map((channel) => (
                <Checkbox
                  key={channel}
                  value={channel}
                  label={NOTIFICATION_CHANNEL_LABELS[channel]}
                />
              ))}
            </Group>
          </Checkbox.Group>
          <Switch
            label="Mandatory"
            description="Users cannot turn it off in their preferences."
            {...form.getInputProps('mandatory', { type: 'checkbox' })}
          />
          <MultiSelect
            label="Also tell"
            description="Everyone holding these roles who can see the record’s site."
            placeholder="No other roles"
            data={roleOptions}
            searchable
            clearable
            {...form.getInputProps('recipientRoleIds')}
          />
          {rule.escalatable && (
            <>
              <NumberInput
                label="Escalate after (hours)"
                description="If the record is still waiting this long, the roles below are told. Leave empty for no escalation."
                min={1}
                max={720}
                allowDecimal={false}
                value={form.values.escalateAfterHours ?? ''}
                error={form.errors.escalateAfterHours}
                onChange={(value) =>
                  form.setFieldValue(
                    'escalateAfterHours',
                    typeof value === 'number' ? value : null,
                  )
                }
              />
              <MultiSelect
                label="Escalate to"
                placeholder="Choose roles"
                data={roleOptions}
                searchable
                clearable
                {...form.getInputProps('escalateRoleIds')}
              />
            </>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={isLoading}>
              Save
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

/** Triggers, channels, mandatory rules, recipients and escalation (NTF-003). */
export default function NotificationSettingsPage() {
  const { me } = useSession();
  const tz = me?.organisation.timeZone;
  const { data, isFetching, error } = useNotificationSettingsQuery();
  const [editing, setEditing] = useState<NotificationRule | null>(null);
  const roles = data?.roles ?? [];
  const offline = data
    ? NOTIFICATION_CHANNELS.filter((channel) => !data.delivery[channel])
    : [];

  const columns: Column<NotificationRule>[] = [
    {
      key: 'trigger',
      header: 'Event',
      render: (rule) => (
        <Stack gap={0}>
          <Text size="sm" fw={600}>
            {rule.label}
          </Text>
          <Text size="xs" c="dimmed" lineClamp={1}>
            {rule.audience}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'channels',
      header: 'Channels',
      width: 210,
      render: (rule) => (
        <Group gap={4}>
          {rule.channels.map((channel) => (
            <Pill key={channel} tone="info" size="xs">
              {NOTIFICATION_CHANNEL_LABELS[channel]}
            </Pill>
          ))}
        </Group>
      ),
    },
    {
      key: 'mandatory',
      header: 'Users can turn off',
      width: 150,
      render: (rule) =>
        rule.mandatory ? <Pill tone="warning" size="xs">Mandatory</Pill> : <Text size="sm">Yes</Text>,
    },
    {
      key: 'extra',
      header: 'Also tells',
      width: 180,
      render: (rule) => (
        <Text size="sm" lineClamp={2}>
          {rule.recipientRoleIds.length ? roleNames(rule.recipientRoleIds, roles) : '—'}
        </Text>
      ),
    },
    {
      key: 'escalation',
      header: 'Escalation',
      width: 200,
      render: (rule) => (
        <Text size="sm" lineClamp={2}>
          {!rule.escalatable
            ? 'Not applicable'
            : rule.escalateAfterHours
              ? `After ${rule.escalateAfterHours} h to ${roleNames(rule.escalateRoleIds, roles)}`
              : 'Off'}
        </Text>
      ),
    },
    {
      key: 'changed',
      header: 'Last changed',
      width: 170,
      render: (rule) => (
        <Text size="xs" c="dimmed">
          {rule.updatedAt
            ? `${formatDateTime(rule.updatedAt, tz)}${rule.updatedBy ? ` · ${rule.updatedBy}` : ''}`
            : 'Default'}
        </Text>
      ),
    },
  ];

  return (
    <>
      <AppPageHeader
        title="Notifications"
        description="Choose how each event is sent, who else is told, which ones users cannot turn off, and when an event that is still waiting is escalated."
      />
      {offline.length > 0 && (
        <Alert color="yellow" mb="md">
          {offline.map((channel) => NOTIFICATION_CHANNEL_LABELS[channel]).join(' and ')}{' '}
          {offline.length > 1 ? 'are' : 'is'} not connected to a provider yet. These
          notifications are recorded in the history but not sent until it is.
        </Alert>
      )}
      <TableCard>
        {error ? (
          <ErrorAlert error={error as ApiError} />
        ) : (
          <DataTable
            columns={columns}
            rows={data?.rules}
            rowKey={(rule) => rule.kind}
            loading={isFetching}
            onRowClick={setEditing}
            empty={<EmptyState title="No notification events" />}
          />
        )}
      </TableCard>
      {editing && (
        <RuleModal
          key={editing.kind}
          rule={editing}
          roles={roles}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
