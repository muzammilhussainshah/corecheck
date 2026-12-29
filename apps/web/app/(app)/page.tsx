'use client';

import {
  Box,
  Card,
  Group,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { COLORS, Pill } from '@corecheck/ui';
import { useSeatUsageQuery, useSitesQuery } from '../../lib/api';
import { WorkDashboard } from '../../components/dashboard/WorkDashboard';
import { ADMIN_NAV } from '../../lib/navigation';
import { useSession } from '../../lib/session';

/** "Good morning" etc. at the user's own hour of day. */
const greeting = (): string => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 18) return 'Good Afternoon';
  return 'Good Evening';
};

/** Today in the organisation's zone, e.g. "Sunday, October 19". */
const today = (timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone,
  }).format(new Date());

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <Text fz="xs" c={COLORS.muted} fw={500} mb={2}>
        {label}
      </Text>
      <Box fz="sm" fw={600} c={COLORS.title}>
        {children}
      </Box>
    </Box>
  );
}

export default function DashboardPage() {
  const { me, can, canAny } = useSession();
  const { data: seats } = useSeatUsageQuery(undefined, {
    skip: !can('users.view'),
  });
  const { data: sites } = useSitesQuery(undefined, {
    skip: !can('org_structure.view'),
  });
  if (!me) return null;

  const shortcuts = ADMIN_NAV.filter(
    (item) => !item.anyOf || canAny(...item.anyOf),
  );
  const siteNames = me.scope.orgWide
    ? 'All sites'
    : (sites ?? []).map((site) => site.name).join(', ') ||
      'No sites assigned yet';

  return (
    <Stack gap="lg">
      <Card withBorder shadow="xs">
        <Group justify="space-between" align="flex-start" gap="lg">
          <Box>
            <Text fz="sm" c={COLORS.muted} fw={500}>
              {today(me.organisation.timeZone)}
            </Text>
            <Title order={2} fz={{ base: 22, sm: 26 }} c={COLORS.title} mt={4}>
              {greeting()}, {me.user.firstName} 👋
            </Title>
            <Text fz="sm" c={COLORS.muted} mt={4}>
              {me.organisation.name}
            </Text>
          </Box>
          <Group gap="xl" align="flex-start">
            <Fact label="Your role">
              <Group gap={8}>
                {me.role.name}
                {me.role.privileged && <Pill tone="info">Privileged</Pill>}
              </Group>
            </Fact>
            <Fact label="Your sites">
              <Text fz="sm" fw={600} maw={260} lineClamp={2} title={siteNames}>
                {siteNames}
              </Text>
            </Fact>
            {seats && (
              <Fact label="Licensed seats">
                {seats.used} / {seats.limit}
                <Progress
                  value={(seats.used / seats.limit) * 100}
                  mt={6}
                  size="sm"
                  radius="xl"
                  color={seats.available === 0 ? 'red' : 'brand'}
                  aria-label="Seats in use"
                />
              </Fact>
            )}
          </Group>
        </Group>
        {seats?.available === 0 && (
          <Text size="xs" c="red.7" mt="sm" fw={500}>
            All licensed seats are in use. Contact CoreCheck to add more.
          </Text>
        )}
      </Card>

      <WorkDashboard />

      {shortcuts.length > 0 && (
        <Card withBorder shadow="xs">
          <Title order={3} fz={18} c={COLORS.title} mb="md">
            Manage
          </Title>
          <SimpleGrid cols={{ base: 1, xs: 2, md: 3, xl: 6 }} spacing="sm">
            {shortcuts.map((item) => (
              <UnstyledButton
                key={item.href}
                component={Link}
                href={item.href}
                p="md"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  borderRadius: 12,
                  border: `1px solid ${COLORS.border}`,
                  backgroundColor: COLORS.panel,
                  color: COLORS.secondaryText,
                  fontWeight: 600,
                }}
              >
                <Group gap={10} wrap="nowrap">
                  <item.icon size={18} stroke={1.8} />
                  {item.label}
                </Group>
                <IconArrowRight size={16} color={COLORS.muted} />
              </UnstyledButton>
            ))}
          </SimpleGrid>
        </Card>
      )}
    </Stack>
  );
}
