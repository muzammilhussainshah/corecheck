'use client';

import { Card, SimpleGrid, Text, Title } from '@mantine/core';
import Link from 'next/link';
import { type ApiError, REPORTS } from '@corecheck/shared';
import { COLORS, EmptyState, ErrorAlert, PageLoader } from '@corecheck/ui';
import { AppPageHeader } from '../../../components/AppPageHeader';
import { useReportCatalogueQuery } from '../../../lib/api';

/** The fixed reports the user may open (FRD 18.1, RPT-001). */
export default function ReportsPage() {
  const { data, error } = useReportCatalogueQuery();
  return (
    <>
      <AppPageHeader
        title="Reports"
        description="Standard reports on the sites you can see. Filter one, open the records behind it, or export it to Excel, CSV or PDF."
      />
      {error ? (
        <ErrorAlert error={error as ApiError} />
      ) : !data ? (
        <PageLoader />
      ) : data.length === 0 ? (
        <EmptyState
          title="No reports"
          message="Your role does not include the records these reports are made of."
        />
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, xl: 3 }}>
          {data.map((key) => (
            <Card
              key={key}
              component={Link}
              href={`/reports/${key}`}
              withBorder
              shadow="xs"
            >
              <Title order={2} fz={18} c={COLORS.title}>
                {REPORTS[key].name}
              </Title>
              <Text size="sm" c={COLORS.muted} mt={6}>
                {REPORTS[key].description}
              </Text>
            </Card>
          ))}
        </SimpleGrid>
      )}
    </>
  );
}
