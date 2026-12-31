'use client';

import {
  Alert,
  Button,
  Card,
  Center,
  Group,
  Loader,
  NumberInput,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useState } from 'react';
import {
  type ApiError,
  COLD_KIND_LABELS,
  COLD_KINDS,
  RETENTION_MAX_YEARS,
  RETENTION_MIN_YEARS,
  RETRIEVED_DAYS,
} from '@corecheck/shared';
import { confirmAction, EmptyState, ErrorAlert } from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import {
  useRetentionQuery,
  useSetRetentionMutation,
} from '../../../../lib/api';
import { useSession } from '../../../../lib/session';

/** How long finished records stay in everyday use (AUD-005). */
export default function RetentionPage() {
  const { me, can } = useSession();
  const allowed = can('org_settings.manage');
  const [draft, setDraft] = useState<number | null>(null);
  const [previewed] = useDebouncedValue(draft, 300);
  const { data, isFetching, error } = useRetentionQuery(
    { years: previewed ?? undefined },
    { skip: !allowed },
  );
  const [save, saving] = useSetRetentionMutation();
  if (!allowed)
    return (
      <EmptyState
        title="No access"
        message="You do not have permission to change data retention."
      />
    );
  if (error) return <ErrorAlert error={error as ApiError} />;
  if (!data)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );

  const years = draft ?? data.years;
  const changed = years !== data.years;
  // The figures shown must be those of the period being saved.
  const ready = previewed === draft && !isFetching;
  const due = COLD_KINDS.reduce((sum, kind) => sum + data.due[kind], 0);
  const submit = async () => {
    const result = await save({ years });
    if (!('error' in result)) setDraft(null);
  };

  return (
    <>
      <AppPageHeader
        title="Data retention"
        description="How long finished records stay in everyday lists and reports before they move to cold storage. Nothing is deleted."
      />
      <Card withBorder maw={720}>
        <Stack>
          <Group align="flex-start">
            <NumberInput
              label="Keep finished records for (years)"
              description={`From ${RETENTION_MIN_YEARS} to ${RETENTION_MAX_YEARS} years after they were finished.`}
              min={RETENTION_MIN_YEARS}
              max={RETENTION_MAX_YEARS}
              clampBehavior="strict"
              allowDecimal={false}
              allowNegative={false}
              value={years}
              onChange={(value) =>
                setDraft(typeof value === 'number' ? value : null)
              }
            />
            <Button
              // Level with the field, below its label.
              mt={{ base: 0, xs: 24 }}
              disabled={!changed || !ready || me?.organisation.readOnly}
              loading={saving.isLoading}
              onClick={() =>
                years < data.years
                  ? confirmAction({
                      title: 'Shorten the retention period?',
                      message: `${due.toLocaleString('en-GB')} finished records will move to cold storage at the next daily run. A Manager or Admin can retrieve them.`,
                      confirmLabel: 'Shorten',
                      onConfirm: submit,
                    })
                  : void submit()
              }
            >
              Save
            </Button>
          </Group>
          <Table.ScrollContainer minWidth={420}>
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Records</Table.Th>
                  <Table.Th ta="right">Move at the next run</Table.Th>
                  <Table.Th ta="right">In cold storage</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {COLD_KINDS.map((kind) => (
                  <Table.Tr key={kind}>
                    <Table.Td>{COLD_KIND_LABELS[kind]}</Table.Td>
                    <Table.Td ta="right">
                      {data.due[kind].toLocaleString('en-GB')}
                    </Table.Td>
                    <Table.Td ta="right">
                      {data.stored[kind].toLocaleString('en-GB')}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          <Alert color="gray">
            <Text size="sm">
              Open checks and Defects, plant in use and its current documents
              never move. Records already in cold storage stay there if you
              lengthen the period. A retrieved record stays in use for{' '}
              {RETRIEVED_DAYS} days.
            </Text>
          </Alert>
        </Stack>
      </Card>
    </>
  );
}
