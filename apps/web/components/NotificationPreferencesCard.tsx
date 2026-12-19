'use client';

import { Alert, Card, Group, Switch, Table, Text, Title, Tooltip } from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import {
  type ApiError,
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
  type NotificationPreference,
} from '@corecheck/shared';
import { COLORS, ErrorAlert, Pill } from '@corecheck/ui';
import {
  useNotificationPreferencesQuery,
  useSetNotificationPreferenceMutation,
} from '../lib/api';

/**
 * The user's own notification choices (NTF-004): each trigger on each
 * channel the organisation uses for it. Mandatory triggers are shown but
 * cannot be turned off.
 */
export function NotificationPreferencesCard() {
  const { data, error } = useNotificationPreferencesQuery();
  const [save, { isLoading, originalArgs }] = useSetNotificationPreferenceMutation();

  const cell = (item: NotificationPreference, channel: NotificationChannel) => {
    const choice = item.channels.find((c) => c.channel === channel);
    if (!choice)
      return (
        <Text size="sm" c={COLORS.muted} aria-label="Not sent this way">
          —
        </Text>
      );
    const label = `${item.label} by ${NOTIFICATION_CHANNEL_LABELS[channel].toLowerCase()}`;
    const saving =
      isLoading && originalArgs?.kind === item.kind && originalArgs.channel === channel;
    const toggle = (
      <Switch
        aria-label={label}
        checked={item.mandatory || choice.enabled}
        disabled={item.mandatory || saving}
        onChange={(event) =>
          void save({ kind: item.kind, channel, enabled: event.currentTarget.checked })
        }
      />
    );
    return item.mandatory ? (
      <Tooltip label="Required by your organisation">{toggle}</Tooltip>
    ) : (
      toggle
    );
  };

  return (
    <Card withBorder id="notifications">
      <Title order={4}>Notifications</Title>
      <Text size="sm" c={COLORS.muted} mb="md">
        Choose how you hear about each event. Those your organisation requires
        cannot be turned off.
      </Text>
      {error ? (
        <ErrorAlert error={error as ApiError} />
      ) : (
        <>
          {data && !data.email && (
            <Alert color="yellow" mb="md">
              There is no email address on your account, so email notifications
              cannot reach you. Ask your administrator to add one.
            </Alert>
          )}
          <Table.ScrollContainer minWidth={520}>
            <Table verticalSpacing="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Event</Table.Th>
                  {NOTIFICATION_CHANNELS.map((channel) => (
                    <Table.Th key={channel} w={90} ta="center">
                      {NOTIFICATION_CHANNEL_LABELS[channel]}
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data?.items.map((item) => (
                  <Table.Tr key={item.kind}>
                    <Table.Td>
                      <Group gap={8} wrap="nowrap">
                        <Text size="sm" fw={500}>
                          {item.label}
                        </Text>
                        {item.mandatory && (
                          <Pill tone="neutral" size="xs">
                            <IconLock size={11} /> Required
                          </Pill>
                        )}
                      </Group>
                    </Table.Td>
                    {NOTIFICATION_CHANNELS.map((channel) => (
                      <Table.Td key={channel}>
                        <Group justify="center">{cell(item, channel)}</Group>
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </>
      )}
    </Card>
  );
}
