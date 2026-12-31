'use client';

import {
  Alert,
  Card,
  Center,
  Loader,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import type { ApiError } from '@corecheck/shared';
import { DetailList, EmptyState, ErrorAlert, formatDate } from '@corecheck/ui';
import { AppPageHeader } from '../../../../components/AppPageHeader';
import { useOrganisationQuery, useSeatUsageQuery } from '../../../../lib/api';
import { useSession } from '../../../../lib/session';

/**
 * The organisation's record with CoreCheck (NAV-003, ADM-002). It is set up
 * and changed by CoreCheck staff (IAD-002), so it is shown, not edited.
 */
export default function OrganisationPage() {
  const { can } = useSession();
  const allowed = can('org_settings.manage');
  const { data, error } = useOrganisationQuery(undefined, { skip: !allowed });
  const { data: seats } = useSeatUsageQuery(undefined, {
    skip: !can('users.view'),
  });
  if (!allowed)
    return (
      <EmptyState
        title="No access"
        message="You do not have permission to view organisation settings."
      />
    );
  if (error) return <ErrorAlert error={error as ApiError} />;
  if (!data)
    return (
      <Center py="xl">
        <Loader />
      </Center>
    );

  return (
    <>
      <AppPageHeader
        title="Organisation"
        description="Your organisation's details and licence with CoreCheck."
      />
      <Stack>
        <SimpleGrid cols={{ base: 1, lg: 2 }}>
          <Card withBorder>
            <Title order={4} mb="md">
              Details
            </Title>
            <DetailList
              labelWidth={110}
              items={[
                { label: 'Name', value: data.name },
                { label: 'Industry', value: data.industry || '—' },
                { label: 'Address', value: data.address || '—' },
                { label: 'Country', value: data.country || '—' },
                { label: 'Time zone', value: data.timeZone },
              ]}
            />
          </Card>
          <Card withBorder>
            <Title order={4} mb="md">
              Contact and licence
            </Title>
            <DetailList
              labelWidth={110}
              items={[
                { label: 'Main contact', value: data.contactName || '—' },
                { label: 'Email', value: data.contactEmail || '—' },
                { label: 'Telephone', value: data.contactPhone || '—' },
                { label: 'Started', value: formatDate(data.startsOn) },
                { label: 'Expires', value: formatDate(data.expiresOn) },
                ...(seats
                  ? [
                      {
                        label: 'Licensed seats',
                        value: `${seats.used} of ${seats.limit} in use`,
                      },
                    ]
                  : []),
              ]}
            />
          </Card>
        </SimpleGrid>
        <Alert color="gray">
          <Text size="sm">
            These details are kept by CoreCheck. Contact CoreCheck to change
            them or to add seats. Due dates, reports and notifications follow
            the time zone.
          </Text>
        </Alert>
      </Stack>
    </>
  );
}
