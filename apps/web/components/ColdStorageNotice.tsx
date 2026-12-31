'use client';

import { Alert, Button, Group, Text } from '@mantine/core';
import { IconSnowflake } from '@tabler/icons-react';
import type { ColdKind } from '@corecheck/shared';
import { formatDate } from '@corecheck/ui';
import { useRetrieveColdRecordMutation } from '../lib/api';
import { useSession } from '../lib/session';

/** Shown on a record opened from cold storage, where it is read-only. */
export const ColdStorageNotice = ({
  kind,
  id,
  since,
}: {
  kind: ColdKind;
  id: string;
  since: string | null;
}) => {
  const { me } = useSession();
  const [retrieve, { isLoading }] = useRetrieveColdRecordMutation();
  if (!since) return null;
  return (
    <Alert
      color="blue"
      mb="md"
      icon={<IconSnowflake size={18} />}
      title="In cold storage"
    >
      <Group justify="space-between">
        <Text size="sm">
          Moved on {formatDate(since, me?.organisation.timeZone)}. It can be
          read and its files opened, but not changed until it is retrieved.
        </Text>
        <Button
          size="xs"
          disabled={me?.organisation.readOnly}
          loading={isLoading}
          onClick={() => void retrieve({ kind, id })}
        >
          Retrieve
        </Button>
      </Group>
    </Alert>
  );
};
