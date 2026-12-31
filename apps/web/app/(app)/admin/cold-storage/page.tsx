'use client';

import { Anchor, Button, Menu, SegmentedControl, Text } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconChevronDown, IconDownload } from '@tabler/icons-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  type ApiError,
  COLD_KIND_LABELS,
  COLD_KINDS,
  type ColdKind,
  type ColdRecord,
  REPORT_FORMATS,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  DEFAULT_PAGE_SIZE,
  EmptyState,
  ErrorAlert,
  formatDate,
  SearchInput,
  TableCard,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import {
  useColdStorageQuery,
  useRetrieveColdRecordMutation,
} from '../../../../lib/api';
import { downloadFile } from '../../../../lib/download';
import { useSession } from '../../../../lib/session';

const FORMAT_LABELS = {
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV',
  pdf: 'PDF',
} as const;

/** A version opens with its plant's documents; the others are pages. */
const pageOf = (record: ColdRecord): string =>
  record.kind === 'check'
    ? `/checks/${record.id}`
    : record.kind === 'defect'
      ? `/defects/${record.id}`
      : record.kind === 'plant'
        ? `/plant/${record.id}`
        : `/plant/${record.plant.id}?tab=documents`;

/** Records past the retention period: find, export, retrieve (AUD-007). */
export default function ColdStoragePage() {
  const { me, can } = useSession();
  const allowed = can('cold_storage.retrieve');
  const tz = me?.organisation.timeZone;
  const [kind, setKind] = useState<ColdKind>('check');
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [exporting, setExporting] = useState(false);
  const [retrieve, retrieving] = useRetrieveColdRecordMutation();
  const { data, isFetching, error } = useColdStorageQuery(
    { kind, search: debounced || undefined, page, pageSize },
    { skip: !allowed },
  );

  const save = async (format: (typeof REPORT_FORMATS)[number]) => {
    setExporting(true);
    const params = new URLSearchParams({ kind, format });
    if (debounced) params.set('search', debounced);
    await downloadFile(
      `/cold-storage/export?${params.toString()}`,
      `cold-storage.${format}`,
    );
    setExporting(false);
  };

  const columns: Column<ColdRecord>[] = [
    {
      key: 'ref',
      header: 'Record',
      render: (record) => (
        <>
          <Anchor component={Link} href={pageOf(record)} size="sm" fw={600}>
            {record.ref}
          </Anchor>
          <Text size="xs" c="dimmed" lineClamp={2}>
            {record.title}
          </Text>
        </>
      ),
    },
    {
      key: 'plant',
      header: 'Plant',
      render: (record) => (
        <>
          <Text size="sm">{record.plant.name}</Text>
          <Text size="xs" c="dimmed">
            {record.plant.assetId} · {record.site}
          </Text>
        </>
      ),
    },
    {
      key: 'finished',
      header: 'Finished',
      width: 130,
      render: (record) => (
        <Text size="sm">{formatDate(record.finishedAt, tz)}</Text>
      ),
    },
    {
      key: 'moved',
      header: 'Moved here',
      width: 130,
      render: (record) => (
        <Text size="sm">{formatDate(record.coldStoredAt, tz)}</Text>
      ),
    },
    {
      key: 'files',
      header: 'Files',
      width: 80,
      render: (record) => <Text size="sm">{record.files}</Text>,
    },
    {
      key: 'retrieve',
      header: '',
      width: 120,
      render: (record) => (
        <Button
          size="xs"
          variant="default"
          disabled={me?.organisation.readOnly}
          aria-label={`Retrieve ${record.ref}`}
          loading={
            retrieving.isLoading && retrieving.originalArgs?.id === record.id
          }
          onClick={() => void retrieve({ kind: record.kind, id: record.id })}
        >
          Retrieve
        </Button>
      ),
    },
  ];

  return (
    <>
      <AppPageHeader
        title="Cold storage"
        description="Finished records past your organisation’s retention period. Nothing is deleted: open one to read it, or retrieve it to use it again."
        actions={
          allowed && (
            <Menu position="bottom-end">
              <Menu.Target>
                <Button
                  loading={exporting}
                  leftSection={<IconDownload size={16} />}
                  rightSection={<IconChevronDown size={14} />}
                >
                  Export
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                {REPORT_FORMATS.map((format) => (
                  <Menu.Item key={format} onClick={() => void save(format)}>
                    {FORMAT_LABELS[format]}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          )
        }
      />
      <SegmentedControl
        mb="md"
        maw="100%"
        style={{ overflowX: 'auto' }}
        aria-label="Kind of record"
        data={COLD_KINDS.map((value) => ({
          value,
          label: COLD_KIND_LABELS[value],
        }))}
        value={kind}
        onChange={(value) => {
          setKind(value as ColdKind);
          setPage(1);
        }}
      />
      <TableCard
        toolbar={
          <SearchInput
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
            placeholder="Search reference, details or plant"
            label="Search cold storage"
          />
        }
      >
        {!allowed ? (
          <EmptyState
            title="No access"
            message="You do not have permission to use cold storage."
          />
        ) : error ? (
          <ErrorAlert error={error as ApiError} />
        ) : (
          <DataTable
            columns={columns}
            rows={data?.items}
            rowKey={(record) => record.id}
            loading={isFetching}
            pagination={
              data && {
                page,
                pageSize,
                total: data.total,
                onChange: setPage,
                onPageSizeChange: (size: number) => {
                  setPageSize(size);
                  setPage(1);
                },
              }
            }
            empty={
              <EmptyState
                title={search ? 'No matching records' : 'Nothing here yet'}
                message={
                  search
                    ? 'Try another search.'
                    : 'Records move here once they are finished and past the retention period.'
                }
              />
            }
          />
        )}
      </TableCard>
    </>
  );
}
