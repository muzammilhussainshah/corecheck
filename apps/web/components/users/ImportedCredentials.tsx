'use client';

import {
  Alert,
  Button,
  Checkbox,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import {
  IconDownload,
  IconEye,
  IconEyeOff,
  IconShieldLock,
} from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import type { UserImportCommit } from '@corecheck/shared';
import { formatDateTime } from '@corecheck/ui';

type Created = UserImportCommit['created'];

const quote = (value: string) => `"${value.replace(/"/g, '""')}"`;
/** Text a spreadsheet must not run as a formula. */
const text = (value: string) =>
  quote(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
/** Kept as text, so a PIN such as 012345 does not lose its zero in Excel. */
const digits = (value: string) => quote(`="${value}"`);

const saveFile = (users: Created, timeZone?: string) => {
  const lines = [
    ['Name', 'Role', 'Username', 'Temporary PIN', 'Valid until']
      .map(quote)
      .join(','),
    ...users.map(({ name, role, credentials }) =>
      [
        text(name),
        text(role),
        text(credentials.username),
        digits(credentials.temporaryPin),
        text(formatDateTime(credentials.expiresAt, timeZone)),
      ].join(','),
    ),
  ];
  const url = URL.createObjectURL(
    new Blob([`\uFEFF${lines.join('\r\n')}\r\n`], { type: 'text/csv' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'corecheck-sign-in-details.csv';
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

/**
 * Usernames and temporary PINs of the users just imported (IUS-002). They are
 * only in this page's memory, so it closes once the user says they have them.
 */
export function ImportedCredentials({
  users,
  importing,
  timeZone,
  onClose,
}: {
  users: Created;
  importing: boolean;
  timeZone?: string;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(false);
  const [kept, setKept] = useState(false);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  return (
    <Modal
      opened
      onClose={onClose}
      withCloseButton={false}
      closeOnClickOutside={false}
      closeOnEscape={false}
      size="xl"
      title={
        importing
          ? `Adding users… ${users.length} so far`
          : `${users.length} ${users.length === 1 ? 'user' : 'users'} added`
      }
    >
      <Stack gap="md">
        <Alert
          color="yellow"
          icon={<IconShieldLock size={18} />}
          title="Shown only once"
        >
          Download these details now and give each person their own, in person
          or through a secure channel. They choose their own PIN when they first
          sign in. If a PIN is lost, use Reset PIN on the Users page.
        </Alert>
        <ScrollArea.Autosize mah={360}>
          <Table stickyHeader>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>Role</Table.Th>
                <Table.Th>Username</Table.Th>
                <Table.Th>Temporary PIN</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {users.map(({ name, role, credentials }) => (
                <Table.Tr key={credentials.username}>
                  <Table.Td>{name}</Table.Td>
                  <Table.Td>{role}</Table.Td>
                  <Table.Td>
                    <Text ff="monospace" size="sm">
                      {credentials.username}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text ff="monospace" size="sm">
                      {shown
                        ? credentials.temporaryPin
                        : '●'.repeat(credentials.temporaryPin.length)}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </ScrollArea.Autosize>
        <Text size="sm" c="dimmed">
          Valid until{' '}
          {formatDateTime(users[0]?.credentials.expiresAt, timeZone)}
        </Text>
        <Checkbox
          label="I have saved these details"
          checked={kept}
          onChange={(event) => setKept(event.currentTarget.checked)}
        />
        <Group justify="space-between" gap="sm">
          <Button
            variant="subtle"
            leftSection={
              shown ? <IconEyeOff size={16} /> : <IconEye size={16} />
            }
            onClick={() => setShown((current) => !current)}
          >
            {shown ? 'Hide PINs' : 'Show PINs'}
          </Button>
          <Group gap="sm">
            <Button
              variant="default"
              leftSection={<IconDownload size={16} />}
              disabled={importing}
              onClick={() => saveFile(users, timeZone)}
            >
              Download list
            </Button>
            <Button disabled={!kept || importing} onClick={onClose}>
              Done
            </Button>
          </Group>
        </Group>
      </Stack>
    </Modal>
  );
}
