'use client';

import { Button, Group, Select, Stack, Text } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useDebouncedValue, useDisclosure } from '@mantine/hooks';
import { IconCalendar } from '@tabler/icons-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  type ApiError,
  NOTIFICATION_CHANNEL_LABELS,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUS_LABELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_KINDS,
  type NotificationChannel,
  type NotificationDelivery,
  type NotificationDeliveryStatus,
  type NotificationKind,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  DEFAULT_PAGE_SIZE,
  EmptyState,
  ErrorAlert,
  FilterButton,
  FilterPanel,
  formatDateTime,
  Pill,
  SearchInput,
  TableCard,
  type Tone,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import { useNotificationDeliveriesQuery } from '../../../../lib/api';
import { useSession } from '../../../../lib/session';

const STATUS_TONES: Record<NotificationDeliveryStatus, Tone> = {
  queued: 'info',
  sent: 'success',
  failed: 'danger',
  skipped: 'neutral',
  cancelled: 'neutral',
  bounced: 'danger',
};

interface Filters {
  kind: NotificationKind | null;
  channel: NotificationChannel | null;
  status: NotificationDeliveryStatus | null;
  from: string;
  to: string;
}
const NO_FILTERS: Filters = { kind: null, channel: null, status: null, from: '', to: '' };

/** Who was told what, by which channel, and whether it arrived (NTF-007). */
export default function NotificationHistoryPage() {
  const { me } = useSession();
  const tz = me?.organisation.timeZone;
  // The dashboard opens this already filtered (DSH-011).
  const params = useSearchParams();
  const fromLink: Filters = {
    ...NO_FILTERS,
    status: params.get('status') as NotificationDeliveryStatus | null,
    from: params.get('from') ?? '',
  };
  const [filters, setFilters] = useState<Filters>(fromLink);
  const [draft, setDraft] = useState<Filters>(fromLink);
  const [search, setSearch] = useState('');
  const [debounced] = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [panelOpen, panel] = useDisclosure();

  const { data, isFetching, error } = useNotificationDeliveriesQuery(
    {
      page,
      pageSize,
      kind: filters.kind ?? undefined,
      channel: filters.channel ?? undefined,
      status: filters.status ?? undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
      search: debounced || undefined,
    },
    // Queued messages move on within a minute.
    { pollingInterval: 60_000 },
  );
  const applied =
    [filters.kind, filters.channel, filters.status, filters.from, filters.to].filter(Boolean)
      .length;
  const apply = (next: Filters) => {
    setFilters(next);
    setDraft(next);
    setPage(1);
  };
  const filtered = !!search || applied > 0;

  const columns: Column<NotificationDelivery>[] = [
    {
      key: 'when',
      header: 'When',
      width: 170,
      render: (item) => (
        <Text size="sm" style={{ whiteSpace: 'nowrap' }}>
          {formatDateTime(item.createdAt, tz)}
        </Text>
      ),
    },
    {
      key: 'recipient',
      header: 'Recipient',
      width: 170,
      render: (item) => <Text size="sm">{item.recipient.name}</Text>,
    },
    {
      key: 'what',
      header: 'Notification',
      render: (item) => (
        <Stack gap={2}>
          <Group gap={4}>
            <Text size="xs" c="dimmed">
              {NOTIFICATION_KIND_LABELS[item.kind]}
            </Text>
            {item.urgency !== 'normal' && (
              <Pill tone={item.urgency === 'critical' ? 'danger' : 'warning'} size="xs">
                {item.urgency === 'critical' ? 'Critical' : 'High'}
              </Pill>
            )}
            {item.escalated && (
              <Pill tone="danger" size="xs">
                Escalated
              </Pill>
            )}
          </Group>
          <Text size="sm" fw={600} lineClamp={2}>
            {item.title}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'channel',
      header: 'Channel',
      width: 100,
      render: (item) => <Text size="sm">{NOTIFICATION_CHANNEL_LABELS[item.channel]}</Text>,
    },
    {
      key: 'status',
      header: 'Status',
      width: 230,
      render: (item) => (
        <Stack gap={2}>
          <Group gap={6}>
            <Pill tone={STATUS_TONES[item.status]} size="xs">
              {NOTIFICATION_DELIVERY_STATUS_LABELS[item.status]}
            </Pill>
            {item.attempts > 1 && (
              <Text size="xs" c="dimmed">
                {item.attempts} attempts
              </Text>
            )}
          </Group>
          {item.detail && (
            <Text size="xs" c="dimmed" lineClamp={2}>
              {item.detail}
            </Text>
          )}
          {item.status === 'sent' && (
            <Text size="xs" c="dimmed">
              {item.channel === 'in_app'
                ? item.readAt
                  ? `Read ${formatDateTime(item.readAt, tz)}`
                  : 'Not read yet'
                : item.sentAt && `Sent ${formatDateTime(item.sentAt, tz)}`}
            </Text>
          )}
        </Stack>
      ),
    },
  ];

  const option = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
    values.map((value) => ({ value, label: labels[value] }));

  return (
    <>
      <AppPageHeader
        title="Notification history"
        description={`Every in-app, email and push notification for your sites and whether it arrived. Times are in ${tz ?? 'your organisation’s time zone'}.`}
      />
      <TableCard
        toolbar={
          <>
            <SearchInput
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder="Search title or recipient"
              label="Search notification history"
            />
            <FilterButton
              count={applied}
              onOpen={() => {
                setDraft(filters);
                panel.open();
              }}
              onClear={() => apply(NO_FILTERS)}
            />
          </>
        }
      >
        {error ? (
          <ErrorAlert error={error as ApiError} />
        ) : (
          <DataTable
            columns={columns}
            rows={data?.items}
            rowKey={(item) => item.id}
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
                title="No notifications"
                message={filtered ? 'Try widening the filters.' : undefined}
                action={
                  filtered && (
                    <Button
                      variant="light"
                      onClick={() => {
                        setSearch('');
                        apply(NO_FILTERS);
                      }}
                    >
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
          apply(draft);
          panel.close();
        }}
        onClear={() => {
          apply(NO_FILTERS);
          panel.close();
        }}
        sections={[
          {
            key: 'kind',
            label: 'Event',
            count: draft.kind ? 1 : 0,
            content: (
              <Select
                placeholder="All events"
                data={option(NOTIFICATION_KINDS, NOTIFICATION_KIND_LABELS)}
                value={draft.kind}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, kind: value as NotificationKind | null }))
                }
                clearable
                searchable
                aria-label="Filter by event"
              />
            ),
          },
          {
            key: 'channel',
            label: 'Channel',
            count: draft.channel ? 1 : 0,
            content: (
              <Select
                placeholder="All channels"
                data={option(NOTIFICATION_CHANNELS, NOTIFICATION_CHANNEL_LABELS)}
                value={draft.channel}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    channel: value as NotificationChannel | null,
                  }))
                }
                clearable
                aria-label="Filter by channel"
              />
            ),
          },
          {
            key: 'status',
            label: 'Status',
            count: draft.status ? 1 : 0,
            content: (
              <Select
                placeholder="Any status"
                data={option(NOTIFICATION_DELIVERY_STATUSES, NOTIFICATION_DELIVERY_STATUS_LABELS)}
                value={draft.status}
                onChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    status: value as NotificationDeliveryStatus | null,
                  }))
                }
                clearable
                aria-label="Filter by status"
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
                  onChange={(value) => setDraft((current) => ({ ...current, from: value ?? '' }))}
                />
                <DateInput
                  label="To"
                  placeholder="Any date"
                  valueFormat="D MMM YYYY"
                  leftSection={<IconCalendar size={16} />}
                  clearable
                  minDate={draft.from || undefined}
                  value={draft.to || null}
                  onChange={(value) => setDraft((current) => ({ ...current, to: value ?? '' }))}
                />
              </>
            ),
          },
        ]}
      />
    </>
  );
}
