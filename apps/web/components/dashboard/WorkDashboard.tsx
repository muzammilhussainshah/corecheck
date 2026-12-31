'use client';

import {
  Anchor,
  Box,
  Card,
  Center,
  Group,
  Loader,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import {
  type ApiError,
  auditActionLabel,
  DASHBOARD_SECTION_LABELS,
  type DashboardFigure,
  dashboardFigures,
  type DashboardSection,
  type DashboardSummary,
  type DashboardWorkload,
  RESTRICTION_REASON_LABELS,
  TEMPLATE_PURPOSE_LABELS,
  workloadFigures,
} from '@corecheck/shared';
import { COLORS, ErrorAlert, formatCount, formatDateTime, Pill } from '@corecheck/ui';
import { useDashboardQuery } from '../../lib/api';
import { useSession } from '../../lib/session';

/** One dashboard figure; it opens its list with the same filters (DSH-AC-01). */
function Figure({
  label,
  value,
  href,
  alert,
}: DashboardFigure) {
  // Needs attention: an icon and bold text, never colour alone (DSH-AC-04).
  const flagged = alert && value > 0;
  return (
    <UnstyledButton
      component={Link}
      href={href}
      p="sm"
      style={{
        borderRadius: 12,
        border: `1px solid ${flagged ? 'var(--mantine-color-red-4)' : COLORS.border}`,
        backgroundColor: flagged ? 'var(--mantine-color-red-0)' : COLORS.panel,
        display: 'block',
      }}
    >
      <Text size="sm" c={COLORS.muted} fw={500}>
        {label.replace('7 days', '7\u00a0days')}
      </Text>
      <Group gap={6} wrap="nowrap">
        {flagged && (
          <IconAlertTriangle
            size={18}
            color="var(--mantine-color-red-7)"
            aria-hidden
            style={{ flexShrink: 0 }}
          />
        )}
        <Text fz={24} fw={700} c={flagged ? 'red.8' : '#1E293B'} lh={1.3}>
          {formatCount(value)}
        </Text>
      </Group>
    </UnstyledButton>
  );
}

function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card withBorder shadow="xs">
      <Group justify="space-between" mb="md">
        <Title order={3} fz={18} c={COLORS.title}>
          {title}
        </Title>
        {actions}
      </Group>
      {children}
    </Card>
  );
}

const WORKLOAD_LABELS: Record<DashboardWorkload['kind'], string> = {
  site: 'Sites',
  team: 'Teams',
  discipline: 'Disciplines',
};

/** Check work side by side, each number opening its checks (FRD 6.2). */
function Workload({ data }: { data: DashboardSummary }) {
  const kinds = (['site', 'team', 'discipline'] as const).filter((kind) =>
    data.workload.some((row) => row.kind === kind),
  );
  const [chosen, setChosen] = useState<DashboardWorkload['kind']>('site');
  const { can } = useSession();
  const kind = kinds.includes(chosen) ? chosen : kinds[0];
  if (!kind) return null;
  const rows = data.workload
    .filter((row) => row.kind === kind)
    .map((row) => ({ row, figures: workloadFigures(row, data.period) }));
  return (
    <Section
      title="Check workload"
      actions={
        <Group gap="sm">
          {can('reports.view') && (
            <Anchor component={Link} href="/reports/check-compliance" size="sm">
              Check Compliance report
            </Anchor>
          )}
          {kinds.length > 1 && (
            <SegmentedControl
              size="xs"
              aria-label="Show workload by"
              data={kinds.map((value) => ({
                value,
                label: WORKLOAD_LABELS[value],
              }))}
              value={kind}
              onChange={(value) => setChosen(value as DashboardWorkload['kind'])}
            />
          )}
        </Group>
      }
    >
      <Table.ScrollContainer minWidth={480}>
        <Table verticalSpacing={6}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{WORKLOAD_LABELS[kind]}</Table.Th>
              {rows[0]!.figures.map((figure) => (
                <Table.Th key={figure.label}>{figure.label}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map(({ row, figures }) => (
              <Table.Tr key={row.id}>
                <Table.Td>
                  <Text size="sm" fw={600}>
                    {row.name}
                  </Text>
                </Table.Td>
                {figures.map((figure) => {
                  const flagged = figure.alert && figure.value > 0;
                  return (
                    <Table.Td
                      key={figure.label}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      <Anchor
                        component={Link}
                        href={figure.href}
                        size="sm"
                        fw={flagged ? 700 : 500}
                        c={flagged ? 'red.8' : undefined}
                        aria-label={`${row.name}, ${figure.label}: ${formatCount(figure.value)}`}
                      >
                        {flagged && (
                          <IconAlertTriangle
                            size={14}
                            aria-hidden
                            style={{ verticalAlign: '-2px', marginRight: 4 }}
                          />
                        )}
                        {formatCount(figure.value)}
                      </Anchor>
                    </Table.Td>
                  );
                })}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Section>
  );
}

/**
 * What comes first (FRD 6.2). People who do checks start with their own
 * work; those who review and manage start with what needs a decision.
 */
const ORDER: Record<'personal' | 'managing', DashboardSection[]> = {
  personal: ['mine', 'due', 'defects', 'plant', 'plantData', 'documents', 'attention', 'system'],
  managing: ['due', 'attention', 'plantData', 'plant', 'defects', 'documents', 'mine', 'system'],
};

/**
 * The work part of the dashboard (FRD 6): the figures of dashboardFigures()
 * in the order that suits the user, check workload for those who manage it,
 * recently completed checks and recent plant status changes, all within the
 * user's scope.
 */
export function WorkDashboard() {
  const { me, canAny } = useSession();
  const allowed = canAny(
    'plant.view',
    'checks.view',
    'defects.view',
    'documents.view',
  );
  const { data, error } = useDashboardQuery(undefined, { skip: !allowed });
  if (!allowed || !me) return null;
  if (!data)
    return error ? (
      <ErrorAlert error={error as ApiError} />
    ) : (
      <Center py="xl">
        <Loader aria-label="Loading your dashboard" />
      </Center>
    );
  const tz = me.organisation.timeZone;
  const { checks, plant } = data;
  const figures = dashboardFigures(data);
  const sections = ORDER[data.personal ? 'personal' : 'managing']
    .map((section) => ({
      section,
      items: figures.filter((figure) => figure.section === section),
    }))
    .filter(({ items }) => items.length > 0);
  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        {sections.map(({ section, items }) => (
          <Section key={section} title={DASHBOARD_SECTION_LABELS[section]}>
            <SimpleGrid
              cols={{ base: 2, sm: Math.min(items.length, 4) }}
              spacing="sm"
            >
              {items.map((figure) => (
                <Figure key={figure.label} {...figure} />
              ))}
            </SimpleGrid>
          </Section>
        ))}
      </SimpleGrid>
      <Workload data={data} />
      <SimpleGrid cols={{ base: 1, lg: 2 }}>
        {checks && (
          <Section
            title={
              data.personal ? 'Checks you completed' : 'Recently completed checks'
            }
          >
            {data.recentlyCompleted.length === 0 ? (
              <Text size="sm" c="dimmed">
                No completed checks yet.
              </Text>
            ) : (
              <Table.ScrollContainer minWidth={420}>
                <Table verticalSpacing={6}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Plant</Table.Th>
                      <Table.Th>Check</Table.Th>
                      <Table.Th>Result</Table.Th>
                      <Table.Th>Completed</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {data.recentlyCompleted.map((item) => (
                      <Table.Tr key={item.id}>
                        <Table.Td>
                          <Anchor component={Link} href={`/plant/${item.plant.id}`} size="sm" fw={600}>
                            {item.plant.assetId}
                          </Anchor>
                        </Table.Td>
                        <Table.Td>
                          <Anchor component={Link} href={`/checks/${item.id}`} size="sm">
                            {item.template}
                          </Anchor>
                          <Text size="xs" c="dimmed">
                            {TEMPLATE_PURPOSE_LABELS[item.purpose]}
                          </Text>
                        </Table.Td>
                        <Table.Td style={{ whiteSpace: 'nowrap' }}>
                          {item.failures > 0 ? (
                            <Pill tone="danger">Failed ({item.failures})</Pill>
                          ) : (
                            <Pill tone="success">Passed</Pill>
                          )}
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">{item.completedBy}</Text>
                          <Text size="xs" c="dimmed">
                            {formatDateTime(item.completedAt, tz)}
                          </Text>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            )}
          </Section>
        )}
        {plant && (
          <Section title="Recent plant status changes">
            {data.statusChanges.length === 0 ? (
              <Text size="sm" c="dimmed">
                No status changes yet.
              </Text>
            ) : (
              <Stack gap={8}>
                {data.statusChanges.map((change, index) => (
                  <Box key={index}>
                    <Group gap={6}>
                      <Anchor component={Link} href={`/plant/${change.plant.id}?tab=history`} size="sm" fw={600}>
                        {change.plant.assetId}
                      </Anchor>
                      <Text size="sm" fw={500}>
                        {auditActionLabel(change.action)}
                      </Text>
                      {change.restrictionReason && (
                        <Pill tone="neutral">
                          {RESTRICTION_REASON_LABELS[change.restrictionReason]}
                        </Pill>
                      )}
                    </Group>
                    <Text size="xs" c="dimmed" lineClamp={2}>
                      {formatDateTime(change.at, tz)}
                      {change.by ? ` · ${change.by}` : ''} — {change.summary}
                    </Text>
                  </Box>
                ))}
              </Stack>
            )}
          </Section>
        )}
      </SimpleGrid>
    </Stack>
  );
}
