'use client';

import { Button, Card, FileInput, Group, Stack, Text } from '@mantine/core';
import { IconDownload, IconUpload } from '@tabler/icons-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  type ApiError,
  USER_IMPORT_MAX_ROWS,
  type UserImportSummary,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  EmptyState,
  ErrorAlert,
  formatDateTime,
  TableCard,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../../components/AppPageHeader';
import {
  useUploadUserImportMutation,
  useUserImportsQuery,
} from '../../../../../lib/api';
import { downloadFile } from '../../../../../lib/download';
import { useSession } from '../../../../../lib/session';

const columnsFor = (tz?: string): Column<UserImportSummary>[] => [
  { key: 'file', header: 'File', render: (row) => row.fileName },
  { key: 'by', header: 'Imported by', render: (row) => row.createdBy },
  {
    key: 'when',
    header: 'When',
    render: (row) => formatDateTime(row.createdAt, tz),
  },
  {
    key: 'imported',
    header: 'Imported',
    align: 'right',
    render: (row) => row.counts.imported,
  },
  {
    key: 'waiting',
    header: 'Waiting',
    align: 'right',
    render: (row) => row.counts.valid + row.counts.warning + row.counts.invalid,
  },
];

/** Upload a user file, and earlier imports (IUS-001, IMP-007). */
export default function UserImportPage() {
  const router = useRouter();
  const { can, me } = useSession();
  const allowed = can('users.manage');
  const { data, isLoading, error } = useUserImportsQuery(undefined, {
    skip: !allowed,
  });
  const [upload, { isLoading: uploading }] = useUploadUserImportMutation();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const send = async () => {
    if (!file) {
      setFileError('Choose a file to import.');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    const result = await upload(form);
    if (result.data) router.push(`/admin/users/import/${result.data.id}`);
    else {
      const failure = result.error as ApiError;
      setFileError(
        failure.fieldErrors?.find((item) => item.field === 'file')?.message ??
          null,
      );
    }
  };

  return (
    <Stack gap="lg">
      <AppPageHeader
        crumbs={[{ label: 'Users', href: '/admin/users' }, { label: 'Import' }]}
        title="Import users"
        description="Add new users from a spreadsheet. Nobody is added until you have checked the rows."
      />
      {!allowed ? (
        <EmptyState
          title="No access"
          message="You do not have permission to add users."
        />
      ) : (
        <>
          <Card withBorder radius="md" padding="lg">
            <Stack gap="md">
              <Text size="sm" c="dimmed">
                Excel or CSV, up to {USER_IMPORT_MAX_ROWS} users and 5 MB. The
                template lists the columns and the roles, sites, teams and
                disciplines you can assign. CoreCheck creates each username and
                temporary PIN. Existing users are never changed.
              </Text>
              <FileInput
                label="File"
                placeholder="Choose an .xlsx or .csv file"
                accept=".xlsx,.csv"
                value={file}
                error={fileError}
                onChange={(next) => {
                  setFile(next);
                  setFileError(null);
                }}
              />
              <Group gap="sm">
                <Button
                  leftSection={<IconUpload size={16} />}
                  loading={uploading}
                  onClick={() => void send()}
                >
                  Upload and check
                </Button>
                <Button
                  variant="default"
                  leftSection={<IconDownload size={16} />}
                  onClick={() =>
                    void downloadFile(
                      '/user-imports/template',
                      'user-import-template.xlsx',
                    )
                  }
                >
                  Download template
                </Button>
              </Group>
            </Stack>
          </Card>
          {error ? (
            <ErrorAlert error={error as ApiError} />
          ) : (
            <TableCard>
              <DataTable
                columns={columnsFor(me?.organisation.timeZone)}
                rows={data ?? []}
                rowKey={(row) => row.id}
                loading={isLoading}
                onRowClick={(row) =>
                  router.push(`/admin/users/import/${row.id}`)
                }
                empty={
                  <EmptyState
                    title="No imports yet"
                    message="Files you upload are kept here with the outcome of each row."
                  />
                }
              />
            </TableCard>
          )}
        </>
      )}
    </Stack>
  );
}
