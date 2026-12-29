'use client';

import { Button, Group, Menu, Pill, Select, Text, TextInput } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconChevronDown, IconDownload } from '@tabler/icons-react';
import { notFound, useParams, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import {
  type ApiError,
  isReportKey,
  REPORT_FILTERS,
  type ReportFilterKey,
  type ReportFilterValues,
  type ReportFormat,
  type ReportOption,
  type ReportRow,
  REPORTS,
} from '@corecheck/shared';
import {
  type Column,
  DataTable,
  DEFAULT_PAGE_SIZE,
  EmptyState,
  ErrorAlert,
  FilterButton,
  FilterPanel,
  TableCard,
} from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import { useReportOptionsQuery, useReportQuery } from '../../../../lib/api';
import { downloadFile } from '../../../../lib/download';
import { useSession } from '../../../../lib/session';

const FORMATS: Array<{ format: ReportFormat; label: string }> = [
  { format: 'xlsx', label: 'Excel (.xlsx)' },
  { format: 'csv', label: 'CSV (.csv)' },
  { format: 'pdf', label: 'PDF (.pdf)' },
];

const RECORD_PATHS: Record<ReportRow['record']['kind'], (id: string) => string> =
  {
    plant: (id) => `/plant/${id}`,
    plant_reception: (id) => `/plant/${id}?tab=reception`,
    plant_documents: (id) => `/plant/${id}?tab=documents`,
    plant_history: (id) => `/plant/${id}?tab=history`,
    check: (id) => `/checks/${id}`,
    defect: (id) => `/defects/${id}`,
    check_group: (id) => {
      const [siteId, templateId] = id.split(':') as [string, string];
      return `/reports/check-history?${new URLSearchParams({ siteId, templateId }).toString()}`;
    },
  };

const setOnly = (filters: ReportFilterValues): Record<string, string> =>
  Object.fromEntries(
    Object.entries(filters)
      .map(([key, value]) => [key, value?.trim()])
      .filter((entry): entry is [string, string] => !!entry[1]),
  );

export default function ReportPage() {
  const { key } = useParams<{ key: string }>();
  if (!isReportKey(key)) notFound();
  const report = REPORTS[key];
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useSession();
  // Filters live in the address, so a report can be bookmarked, shared or
  // returned to from a record with the same filters.
  const filters: ReportFilterValues = Object.fromEntries(
    report.filters
      .map((filter) => [filter, searchParams.get(filter)])
      .filter((entry): entry is [string, string] => !!entry[1]),
  );
  const applied = report.filters.filter((filter) => filters[filter]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [draft, setDraft] = useState<ReportFilterValues>({});
  const [panelOpen, panel] = useDisclosure();
  const [exporting, setExporting] = useState(false);
  const { data: options } = useReportOptionsQuery(key);
  const { data, isFetching, error } = useReportQuery({
    key,
    ...filters,
    page,
    pageSize,
  });

  const apply = (next: ReportFilterValues) => {
    const query = new URLSearchParams(setOnly(next)).toString();
    router.replace(`/reports/${key}${query ? `?${query}` : ''}`, {
      scroll: false,
    });
    setPage(1);
    panel.close();
  };

  const choicesOf = (filter: ReportFilterKey): readonly ReportOption[] => {
    const definition = REPORT_FILTERS[filter];
    if (definition.kind !== 'choice') return options?.[filter] ?? [];
    const only = report.only?.[filter];
    return only
      ? definition.choices.filter((item) => only.includes(item.value))
      : definition.choices;
  };
  const shown = (filter: ReportFilterKey): string => {
    const value = filters[filter]!;
    return choicesOf(filter).find((item) => item.value === value)?.label ?? value;
  };

  const control = (filter: ReportFilterKey) => {
    const { kind, label } = REPORT_FILTERS[filter];
    const value = draft[filter] ?? '';
    const change = (next: string | null) =>
      setDraft((current) => ({ ...current, [filter]: next ?? undefined }));
    return kind === 'choice' || kind === 'option' ? (
      <Select
        aria-label={label}
        placeholder="Any"
        searchable={kind === 'option'}
        clearable
        nothingFoundMessage="Nothing found"
        data={choicesOf(filter).map((item) => ({ ...item }))}
        value={value || null}
        onChange={change}
      />
    ) : (
      <TextInput
        aria-label={label}
        type={kind === 'date' ? 'date' : 'text'}
        placeholder={kind === 'text' ? 'Contains…' : undefined}
        maxLength={kind === 'text' ? 100 : undefined}
        value={value}
        onChange={(event) => change(event.currentTarget.value)}
      />
    );
  };

  const save = async (format: ReportFormat) => {
    setExporting(true);
    const query = new URLSearchParams({ ...setOnly(filters), format });
    await downloadFile(`/reports/${key}/export?${query.toString()}`, `${key}.${format}`);
    setExporting(false);
  };

  const open = ({ record }: ReportRow) => {
    const path = RECORD_PATHS[record.kind](record.id);
    if (record.kind !== 'check_group') return router.push(path);
    // A count opens the checks it counted, so it keeps the other filters.
    const kept = new URLSearchParams(setOnly(filters));
    const [base, own] = path.split('?') as [string, string];
    for (const [name, value] of new URLSearchParams(own)) kept.set(name, value);
    router.push(`${base}?${kept.toString()}`);
  };

  const columns: Column<ReportRow>[] = (data?.columns ?? []).map(
    (header, index) => ({
      key: header,
      header,
      render: (row) =>
        index === 0 ? (
          // A real button, so the record also opens from the keyboard.
          <Button
            variant="transparent"
            size="compact-sm"
            p={0}
            onClick={(event) => {
              event.stopPropagation();
              open(row);
            }}
          >
            {row.cells[index]}
          </Button>
        ) : (
          <Text size="sm" miw={90} maw={260} lineClamp={2}>
            {row.cells[index] || '—'}
          </Text>
        ),
    }),
  );

  return (
    <>
      <AppPageHeader
        title={report.name}
        description={report.description}
        crumbs={[{ label: 'Reports', href: '/reports' }, { label: report.name }]}
        actions={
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
                {FORMATS.map(({ format, label }) => (
                  <Menu.Item key={format} onClick={() => void save(format)}>
                    {label}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          )
        }
      />
      <TableCard
        toolbar={
          <>
            <Group gap="xs">
              {applied.length === 0 ? (
                <Text size="sm" c="dimmed">
                  No filters applied
                </Text>
              ) : (
                applied.map((filter) => (
                  <Pill
                    key={filter}
                    size="lg"
                    withRemoveButton
                    removeButtonProps={{
                      'aria-label': `Remove filter ${REPORT_FILTERS[filter].label}`,
                      'aria-hidden': false,
                      tabIndex: 0,
                    }}
                    onRemove={() => apply({ ...filters, [filter]: undefined })}
                  >
                    {REPORT_FILTERS[filter].label}: {shown(filter)}
                  </Pill>
                ))
              )}
            </Group>
            <FilterButton
              count={applied.length}
              onOpen={() => {
                setDraft(filters);
                panel.open();
              }}
              onClear={() => apply({})}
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
            rowKey={(row) => row.id}
            loading={isFetching}
            onRowClick={open}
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
                title="No matching records"
                message={
                  applied.length
                    ? 'Nothing on your sites matches these filters.'
                    : 'There is nothing to report on your sites yet.'
                }
                action={
                  applied.length > 0 && (
                    <Button variant="light" onClick={() => apply({})}>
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
        onApply={() => apply(draft)}
        onClear={() => apply({})}
        sections={report.filters.map((filter) => ({
          key: filter,
          label:
            filter === 'from' || filter === 'to'
              ? `${REPORT_FILTERS[filter].label} date`
              : REPORT_FILTERS[filter].label,
          count: draft[filter] ? 1 : 0,
          content: (
            <>
              {(filter === 'from' || filter === 'to') && (
                <Text size="xs" c="dimmed">
                  {report.dateMeaning}
                </Text>
              )}
              {control(filter)}
            </>
          ),
        }))}
      />
    </>
  );
}
