'use client';

import {
  Alert,
  Anchor,
  Button,
  Group,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { IconDownload, IconFileImport } from '@tabler/icons-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import {
  type ApiError,
  type ImportRowStatus,
  USER_IMPORT_ROW_STATUS_LABELS,
  type UserImportCommit,
  type UserImportDetail,
  type UserImportRow,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  EmptyState,
  ErrorAlert,
  PageLoader,
  Pill,
  StatCard,
  TableCard,
  type Tone,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../../../components/AppPageHeader';
import { ImportedCredentials } from '../../../../../../components/users/ImportedCredentials';
import {
  useCommitUserImportMutation,
  useUpdateUserImportRowMutation,
  useUserImportQuery,
} from '../../../../../../lib/api';
import { downloadFile } from '../../../../../../lib/download';
import { useSession } from '../../../../../../lib/session';

const TONES: Record<ImportRowStatus, Tone> = {
  valid: 'success',
  warning: 'warning',
  invalid: 'danger',
  imported: 'neutral',
  skipped: 'neutral',
};

const STATS: Array<{ status: ImportRowStatus; label: string }> = [
  { status: 'valid', label: 'Ready' },
  { status: 'warning', label: 'Possible duplicates' },
  { status: 'invalid', label: 'Need correcting' },
  { status: 'imported', label: 'Imported' },
];

const HINTS: Record<string, string> = {
  sites: 'Separate several with commas',
  teams: 'Separate several with commas',
  disciplines: 'Separate several with commas',
  status: 'Active or Inactive. Blank means Active',
};

function CorrectRowModal({
  importId,
  row,
  columns,
  onClose,
}: {
  importId: string;
  row: UserImportRow;
  columns: UserImportDetail['columns'];
  onClose: () => void;
}) {
  const [values, setValues] = useState(row.data);
  const [update, { isLoading }] = useUpdateUserImportRowMutation();

  const save = async () => {
    const result = await update({ importId, rowId: row.id, data: values });
    if (!result.error) onClose();
  };

  return (
    <Modal
      opened
      onClose={onClose}
      title={`Correct row ${row.rowNumber}`}
      size="lg"
    >
      <Stack gap="md">
        {row.problems.map((problem) => (
          <Text key={problem} size="sm" c="red.7">
            {problem}
          </Text>
        ))}
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          {columns.map((column) => (
            <TextInput
              key={column.key}
              label={column.label}
              description={HINTS[column.key]}
              inputWrapperOrder={['label', 'input', 'description', 'error']}
              withAsterisk={column.required}
              value={values[column.key] ?? ''}
              onChange={(event) => {
                const { value } = event.currentTarget;
                setValues((current) => ({ ...current, [column.key]: value }));
              }}
            />
          ))}
        </SimpleGrid>
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={isLoading} onClick={() => void save()}>
            Save and check
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Row-by-row preview, correction and import (IMP-003 to IMP-006). */
export default function UserImportDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can, me } = useSession();
  const { data, isLoading, error } = useUserImportQuery(id);
  const [commit] = useCommitUserImportMutation();
  const [update, { isLoading: updating }] = useUpdateUserImportRowMutation();
  const [editing, setEditing] = useState<UserImportRow | null>(null);
  const [filter, setFilter] = useState<ImportRowStatus | null>(null);
  const [created, setCreated] = useState<UserImportCommit['created']>([]);
  const [importing, setImporting] = useState(false);

  /**
   * Users are created a batch at a time. PINs already received stay on
   * screen even if a later batch fails.
   */
  const run = async () => {
    setImporting(true);
    for (;;) {
      const { data: batch } = await commit(id);
      if (!batch) break;
      setCreated((current) => [...current, ...batch.created]);
      if (batch.remaining === 0 || batch.created.length === 0) break;
    }
    setImporting(false);
  };

  if (isLoading) return <PageLoader />;
  if (error || !data) return <ErrorAlert error={error as ApiError} />;

  const columns: Column<UserImportRow>[] = [
    { key: 'row', header: 'Row', render: (row) => row.rowNumber, width: 70 },
    {
      key: 'name',
      header: 'Name',
      render: (row) =>
        [row.data.firstName, row.data.lastName].filter(Boolean).join(' ') ||
        '—',
    },
    { key: 'role', header: 'Role', render: (row) => row.data.role ?? '—' },
    { key: 'sites', header: 'Sites', render: (row) => row.data.sites ?? '—' },
    {
      key: 'account',
      header: 'Account',
      render: (row) => row.data.status ?? 'Active',
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Pill tone={TONES[row.status]}>
          {row.status === 'valid' && row.confirmed
            ? 'Confirmed'
            : USER_IMPORT_ROW_STATUS_LABELS[row.status]}
        </Pill>
      ),
    },
    {
      key: 'notes',
      header: 'Notes',
      width: 300,
      render: (row) =>
        row.user ? (
          <Anchor
            component={Link}
            href={`/admin/users/${row.user.id}`}
            size="sm"
          >
            {row.user.username}
          </Anchor>
        ) : (
          <Stack gap={2}>
            {row.status !== 'skipped' &&
              [...row.problems, ...row.warnings].map((note) => (
                <Text key={note} size="sm">
                  {note}
                </Text>
              ))}
          </Stack>
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => {
        const change = (body: { confirmed?: boolean; skipped?: boolean }) =>
          void update({ importId: id, rowId: row.id, ...body });
        if (row.status === 'imported' || importing) return null;
        if (row.status === 'skipped')
          return (
            <Button
              size="xs"
              variant="default"
              disabled={updating}
              onClick={() => change({ skipped: false })}
            >
              Put back
            </Button>
          );
        return (
          <Group gap="xs" justify="flex-end" wrap="nowrap">
            {row.status === 'warning' && (
              <Button
                size="xs"
                variant="light"
                disabled={updating}
                onClick={() => change({ confirmed: true })}
              >
                Import anyway
              </Button>
            )}
            <Button size="xs" variant="default" onClick={() => setEditing(row)}>
              Correct
            </Button>
            <Button
              size="xs"
              variant="default"
              disabled={updating}
              onClick={() => change({ skipped: true })}
            >
              Leave out
            </Button>
          </Group>
        );
      },
    },
  ];

  const { counts, seats } = data;
  const waiting = counts.warning + counts.invalid;
  const finished = waiting === 0 && counts.valid === 0;

  return (
    <Stack gap="lg">
      <AppPageHeader
        mb={0}
        crumbs={[
          { label: 'Users', href: '/admin/users' },
          { label: 'Import', href: '/admin/users/import' },
          { label: data.fileName },
        ]}
        title={data.fileName}
        description={
          finished
            ? 'Every row of this file has been dealt with.'
            : 'Rows that need attention stay here until they are corrected, so you never upload the file again.'
        }
        actions={
          <Group gap="sm">
            {!finished && (
              <Button
                variant="default"
                leftSection={<IconDownload size={16} />}
                onClick={() =>
                  void downloadFile(
                    `/user-imports/${id}/report`,
                    'user-import-report.csv',
                  )
                }
              >
                Error report
              </Button>
            )}
            {can('users.manage') && !finished && (
              <Button
                leftSection={<IconFileImport size={16} />}
                disabled={counts.valid === 0}
                loading={importing}
                onClick={() => void run()}
              >
                Import {counts.valid} ready{' '}
                {counts.valid === 1 ? 'user' : 'users'}
              </Button>
            )}
          </Group>
        }
      />
      {seats.needed > seats.available && !importing && (
        <Alert color="yellow" title="Not enough licensed seats">
          {seats.needed} ready{' '}
          {seats.needed === 1 ? 'user needs' : 'users need'} a seat and{' '}
          {seats.available} {seats.available === 1 ? 'is' : 'are'} free. Rows
          without a seat stay here. Inactive users do not use a seat.
        </Alert>
      )}
      {counts.valid === 0 && waiting > 0 && (
        <Alert color="yellow" title="No rows are ready to import">
          Correct the rows below, or confirm the possible duplicates.
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
        {STATS.map(({ status, label }) => (
          <StatCard
            key={status}
            label={label}
            value={counts[status]}
            selected={filter === status}
            onClick={() => setFilter(filter === status ? null : status)}
          />
        ))}
      </SimpleGrid>
      <TableCard>
        <DataTable
          columns={columns}
          rows={data.rows.filter((row) => !filter || row.status === filter)}
          rowKey={(row) => row.id}
          empty={<EmptyState title="No rows with this status" />}
        />
      </TableCard>
      {editing && (
        <CorrectRowModal
          importId={id}
          row={editing}
          columns={data.columns}
          onClose={() => setEditing(null)}
        />
      )}
      {created.length > 0 && (
        <ImportedCredentials
          users={created}
          importing={importing}
          timeZone={me?.organisation.timeZone}
          onClose={() => setCreated([])}
        />
      )}
    </Stack>
  );
}
