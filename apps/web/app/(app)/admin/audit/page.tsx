'use client';

import {
  Anchor,
  Badge,
  Button,
  Code,
  Group,
  Menu,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useDebouncedValue, useDisclosure } from '@mantine/hooks';
import {
  IconCalendar,
  IconChevronDown,
  IconDownload,
} from '@tabler/icons-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  type ApiError,
  AUDIT_CATEGORIES,
  AUDIT_VIEWS,
  type AuditEvent,
  type AuditView,
  auditActionLabel,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  EmptyState,
  ErrorAlert,
  FilterButton,
  FilterPanel,
  formatDateTime,
  SearchInput,
  TableCard,
  DEFAULT_PAGE_SIZE,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import { useAuditEventsQuery } from '../../../../lib/api';
import { downloadFile } from '../../../../lib/download';
import { useSession } from '../../../../lib/session';

interface AuditFilters {
  category: string | null;
  from: string;
  to: string;
}
const NO_FILTERS: AuditFilters = { category: null, from: '', to: '' };

const VIEWS: Record<AuditView, { label: string; description: string }> = {
  security: {
    label: 'Security and settings',
    description: 'Sign-ins, PINs, users, roles, structure and settings.',
  },
  operational: {
    label: 'Operational',
    description: 'Work on plant, documents, checks and Defects.',
  },
};

/** Where the record an entry is about can be opened. */
const RECORDS: Record<string, { label: string; path: string }> = {
  plant: { label: 'Open plant', path: '/plant' },
  check: { label: 'Open check', path: '/checks' },
  defect: { label: 'Open Defect', path: '/defects' },
};

/**
 * The organisation's audit history (AUD-001..003): security for an Admin, and
 * operational work within their sites for a Manager (Appendix C).
 */
export default function AuditPage() {
  const { me, can } = useSession();
  const security = can('audit.view_security');
  const allowed = security || can('audit.view_operational');
  const [view, setView] = useState<AuditView>('security');
  const shown = security ? view : 'operational';
  const [exporting, setExporting] = useState(false);
  const tz = me?.organisation.timeZone;
  const [category, setCategory] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [open, setOpen] = useState<AuditEvent | null>(null);

  const query = {
    view: shown,
    category: category ?? undefined,
    search: debounced || undefined,
    from: from || undefined,
    to: to || undefined,
  };
  const { data, isFetching, error } = useAuditEventsQuery(
    { ...query, page, pageSize },
    { skip: !allowed },
  );
  const [draft, setDraft] = useState<AuditFilters>(NO_FILTERS);
  const [panelOpen, panel] = useDisclosure();
  const applied = [category, from, to].filter(Boolean).length;
  const filtered = !!search || applied > 0;
  const applyFilters = (next: AuditFilters) => {
    setCategory(next.category);
    setFrom(next.from);
    setTo(next.to);
    setDraft(next);
    setPage(1);
  };
  const reset = () => {
    setSearch('');
    applyFilters(NO_FILTERS);
  };

  const save = async (format: 'xlsx' | 'csv') => {
    setExporting(true);
    const params = new URLSearchParams({ format });
    for (const [key, value] of Object.entries(query))
      if (value) params.set(key, value);
    await downloadFile(
      `/audit-events/export?${params.toString()}`,
      `audit-history.${format}`,
    );
    setExporting(false);
  };
  const record = open?.entityId ? RECORDS[open.entityType ?? ''] : undefined;

  const columns: Column<AuditEvent>[] = [
    {
      key: 'when',
      header: 'When',
      width: 170,
      render: (event) => (
        <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
          {formatDateTime(event.occurredAt, tz)}
        </Text>
      ),
    },
    {
      key: 'who',
      header: 'Who',
      width: 210,
      render: (event) => (
        <Group gap={6} wrap="nowrap">
          <Text size="sm">{event.actorName ?? 'System'}</Text>
          {event.actorType === 'staff' && (
            <Badge size="xs" variant="outline">
              CoreCheck
            </Badge>
          )}
        </Group>
      ),
    },
    {
      key: 'what',
      header: 'What',
      width: 210,
      render: (event) => (
        <Text size="sm" fw={600}>
          {auditActionLabel(event.action)}
        </Text>
      ),
    },
    {
      key: 'summary',
      header: 'Details',
      render: (event) => (
        <Text size="sm" lineClamp={2}>
          {event.summary}
        </Text>
      ),
    },
  ];

  return (
    <>
      <AppPageHeader
        title="Audit history"
        description={`${VIEWS[shown].description} Times are in ${tz ?? 'your organisation’s time zone'}. Entries cannot be edited or deleted.`}
        actions={
          allowed &&
          can('reports.export') && (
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
                <Menu.Item onClick={() => void save('xlsx')}>
                  Excel (.xlsx)
                </Menu.Item>
                <Menu.Item onClick={() => void save('csv')}>CSV</Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )
        }
      />
      {security && (
        <SegmentedControl
          mb="md"
          aria-label="Audit history"
          data={AUDIT_VIEWS.map((value) => ({
            value,
            label: VIEWS[value].label,
          })).reverse()}
          value={view}
          onChange={(value) => {
            setView(value as AuditView);
            // The activities differ between the two.
            applyFilters({ category: null, from, to });
          }}
        />
      )}
      <TableCard
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder="Search details or person"
              label="Search audit history"
            />
            <FilterButton
              count={applied}
              onOpen={() => {
                setDraft({ category, from, to });
                panel.open();
              }}
              onClear={() => applyFilters(NO_FILTERS)}
            />
          </>
        }
      >
        {!allowed ? (
          <EmptyState
            title="No access"
            message="You do not have permission to view the audit history."
          />
        ) : error ? (
          <ErrorAlert error={error as ApiError} />
        ) : (
          <DataTable
            columns={columns}
            rows={data?.items}
            rowKey={(event) => event.id}
            loading={isFetching}
            onRowClick={setOpen}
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
                title="No matching activity"
                message={filtered ? 'Try widening the filters.' : undefined}
                action={
                  filtered && (
                    <Button variant="light" onClick={reset}>
                      Clear filters
                    </Button>
                  )
                }
              />
            }
          />
        )}
      </TableCard>

      <FilterPanel
        opened={panelOpen}
        onClose={panel.close}
        onApply={() => {
          applyFilters(draft);
          panel.close();
        }}
        onClear={() => {
          applyFilters(NO_FILTERS);
          panel.close();
        }}
        sections={[
          {
            key: 'category',
            label: 'Activity',
            count: draft.category ? 1 : 0,
            content: (
              <Select
                placeholder="All activity"
                data={AUDIT_CATEGORIES.filter((c) => c.view === shown).map(
                  (c) => ({
                    value: c.key,
                    label: c.label,
                  }),
                )}
                value={draft.category}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, category: value }))
                }
                clearable
                aria-label="Filter by activity"
              />
            ),
          },
          {
            key: 'dates',
            label: 'Date range',
            count: (draft.from ? 1 : 0) + (draft.to ? 1 : 0),
            content: (
              <>
                <DateInput
                  label="From"
                  placeholder="Any date"
                  valueFormat="D MMM YYYY"
                  leftSection={<IconCalendar size={16} />}
                  clearable
                  maxDate={draft.to || undefined}
                  value={draft.from || null}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, from: value ?? '' }))
                  }
                />
                <DateInput
                  label="To"
                  placeholder="Any date"
                  valueFormat="D MMM YYYY"
                  leftSection={<IconCalendar size={16} />}
                  clearable
                  minDate={draft.from || undefined}
                  value={draft.to || null}
                  onChange={(value) =>
                    setDraft((current) => ({ ...current, to: value ?? '' }))
                  }
                />
              </>
            ),
          },
        ]}
      />

      <Modal
        opened={!!open}
        onClose={() => setOpen(null)}
        title={open ? auditActionLabel(open.action) : ''}
        size="lg"
      >
        {open && (
          <Stack gap="sm">
            <Text size="sm">{open.summary}</Text>
            <Text size="sm" c="dimmed">
              {open.actorName ?? 'System'} ·{' '}
              {formatDateTime(open.occurredAt, tz)}
            </Text>
            {record && (
              <Anchor
                component={Link}
                href={`${record.path}/${open.entityId}`}
                size="sm"
              >
                {record.label}
              </Anchor>
            )}
            {open.before && (
              <>
                <Text size="sm" fw={600}>
                  Before
                </Text>
                <Code block>{JSON.stringify(open.before, null, 2)}</Code>
              </>
            )}
            {open.after && (
              <>
                <Text size="sm" fw={600}>
                  After
                </Text>
                <Code block>{JSON.stringify(open.after, null, 2)}</Code>
              </>
            )}
            {Object.keys(open.metadata).length > 0 && (
              <>
                <Text size="sm" fw={600}>
                  Context
                </Text>
                <Code block>{JSON.stringify(open.metadata, null, 2)}</Code>
              </>
            )}
          </Stack>
        )}
      </Modal>
    </>
  );
}
