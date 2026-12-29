import type { DashboardSummary, DashboardWorkload } from './api-types.js';
import { DEFECT_SEVERITY_LABELS, PLANT_STATUS_LABELS } from './statuses.js';

export type DashboardSection =
  | 'mine'
  | 'due'
  | 'attention'
  | 'plantData'
  | 'plant'
  | 'defects'
  | 'documents'
  | 'system';

export const DASHBOARD_SECTION_LABELS: Record<DashboardSection, string> = {
  mine: 'My work',
  due: 'Due checks',
  attention: 'Needs attention',
  plantData: 'Reception and plant data',
  plant: 'Plant',
  defects: 'Open Defects',
  documents: 'Documents',
  system: 'Notifications not delivered (7 days)',
};

export interface DashboardFigure {
  section: DashboardSection;
  label: string;
  value: number;
  /**
   * The list the figure opens. Its query, but for "label" (what the list
   * calls the filter), is the list API's own, so a test can follow it and
   * compare the totals (DSH-AC-01).
   */
  href: string;
  /** Needs attention when above zero. */
  alert?: boolean;
}

const link = (path: string, query: Record<string, string>) =>
  `${path}?${new URLSearchParams(query).toString()}`;

/** Every figure on the dashboard with the list behind it (DSH-011). */
export const dashboardFigures = (data: DashboardSummary): DashboardFigure[] => {
  const { period, checks, plant, documents, defects, deliveries } = data;
  const due = (label: string, value: number, to: string): DashboardFigure => ({
    section: 'due',
    label,
    value,
    href: link('/checks', {
      view: 'due',
      dueFrom: period.today,
      dueTo: to,
      label,
    }),
  });
  const recent = (label: string, value: number, filter: string): DashboardFigure => ({
    section: 'attention',
    label: `${label} (7 days)`,
    value,
    href: link('/checks', {
      view: 'all',
      submittedFrom: period.recentFrom,
      [filter]: 'true',
      label: `${label} in the last 7 days`,
    }),
    alert: true,
  });
  const plantStatus = (
    section: DashboardSection,
    status: 'pending_reception' | 'awaiting_approval' | 'approved' | 'restricted',
    value: number,
    alert?: boolean,
  ): DashboardFigure => ({
    section,
    label: PLANT_STATUS_LABELS[status],
    value,
    href: link('/plant', { status }),
    alert,
  });
  const plantAttention = (
    section: DashboardSection,
    label: string,
    value: number,
    attention: string,
  ): DashboardFigure => ({
    section,
    label,
    value,
    href: link('/plant', { attention }),
    alert: true,
  });
  return [
    ...(checks
      ? [
          {
            section: 'mine' as const,
            label: 'To do now',
            value: checks.mine,
            href: link('/checks', { view: 'mine' }),
          },
          {
            section: 'mine' as const,
            label: 'My overdue',
            value: checks.mineOverdue,
            href: link('/checks', { view: 'mine', status: 'overdue' }),
            alert: true,
          },
        ]
      : []),
    ...(defects
      ? [
          {
            section: 'mine' as const,
            label: 'Defects assigned to me',
            value: defects.assignedToMe,
            href: link('/defects', { status: 'active', assignedToMe: 'true' }),
          },
        ]
      : []),
    ...(checks
      ? [
          due('Due today', checks.dueToday, period.today),
          due('Due this week', checks.dueThisWeek, period.weekEnd),
          due('Due this month', checks.dueThisMonth, period.monthEnd),
          {
            section: 'due' as const,
            label: 'Overdue',
            value: checks.overdue,
            href: link('/checks', { view: 'overdue' }),
            alert: true,
          },
          {
            section: 'attention' as const,
            label: 'Awaiting review',
            value: checks.awaitingReview,
            href: link('/checks', { view: 'review' }),
          },
          recent('Failed checks', checks.failedRecently, 'failed'),
          recent('Raised Defects', checks.raisedDefectsRecently, 'withDefects'),
        ]
      : []),
    ...(plant
      ? [
          plantStatus('plantData', 'pending_reception', plant.pendingReception),
          plantStatus('plantData', 'awaiting_approval', plant.awaitingApproval),
          plantAttention(
            'plantData',
            'Missing information',
            plant.missingInformation,
            'missing_information',
          ),
          plantAttention(
            'plantData',
            'Possible duplicates',
            plant.possibleDuplicates,
            'possible_duplicate',
          ),
          plantStatus('plant', 'approved', plant.online),
          plantStatus('plant', 'restricted', plant.offline, true),
        ]
      : []),
    ...(defects
      ? (['critical', 'major', 'minor'] as const).map((severity) => ({
          section: 'defects' as const,
          label: DEFECT_SEVERITY_LABELS[severity],
          value: defects[severity],
          href: link('/defects', { status: 'active', severity }),
          alert: severity === 'critical',
        }))
      : []),
    ...(documents
      ? [
          plantAttention(
            'documents',
            'Plant missing documents',
            documents.plantMissing,
            'missing_documents',
          ),
          {
            section: 'documents' as const,
            label: 'Plant not valid',
            value: documents.plantNotValid,
            href: link('/plant', { compliance: 'non_compliant' }),
            alert: true,
          },
          {
            section: 'documents' as const,
            label: 'Expired',
            value: documents.expired,
            href: link('/documents', { state: 'expired' }),
            alert: true,
          },
          {
            section: 'documents' as const,
            label: 'Expiring soon',
            value: documents.approachingExpiry,
            href: link('/documents', { state: 'approaching_expiry' }),
          },
        ]
      : []),
    ...(deliveries
      ? (['failed', 'bounced'] as const).map((status) => ({
          section: 'system' as const,
          label: status === 'failed' ? 'Failed' : 'Bounced',
          value: deliveries[status],
          href: link('/admin/notification-history', {
            status,
            from: period.recentFrom,
          }),
          alert: true,
        }))
      : []),
  ];
};

const WORKLOAD_FILTER = {
  site: 'siteId',
  team: 'assigneeTeamId',
  discipline: 'assigneeDisciplineId',
} as const;

/** The figures of one row of the workload table, with their lists. */
export const workloadFigures = (
  row: DashboardWorkload,
  period: DashboardSummary['period'],
): Array<{ label: string; value: number; href: string; alert?: boolean }> => {
  const open = (query: Record<string, string>) =>
    link('/checks', {
      ...query,
      [WORKLOAD_FILTER[row.kind]]: row.id,
      label: row.name,
    });
  return [
    { label: 'Due', value: row.due, href: open({ view: 'due' }) },
    {
      label: 'Overdue',
      value: row.overdue,
      href: open({ view: 'overdue' }),
      alert: true,
    },
    {
      label: 'Awaiting review',
      value: row.awaitingReview,
      href: open({ view: 'review' }),
    },
    {
      label: 'Completed (7 days)',
      value: row.completedRecently,
      href: open({ view: 'completed', submittedFrom: period.recentFrom }),
    },
  ];
};
