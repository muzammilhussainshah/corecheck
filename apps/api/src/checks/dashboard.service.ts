import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  DashboardSummary,
  DashboardWorkload,
  RestrictionReason,
} from '@corecheck/shared';
import type { CustomerAuth } from '../auth/auth-context.js';
import { SqlParams } from '../common/sql.js';
import { TenantDb } from '../database/db-context.js';
import {
  COMPLIANCE_SQL,
  ComplianceService,
} from '../plants/compliance.service.js';
import { PLANT_ATTENTION_SQL } from '../plants/plant-attention.js';
import { addDaysTo, checkRef } from './recurrence.js';

/** How far back "recent" reaches on the dashboard. */
const RECENT_DAYS = 7;
/** Rows of each kind in the workload table. */
const WORKLOAD_ROWS = 10;

/**
 * The dashboard (FRD 6): plant awaiting reception or review and plant
 * Online/Offline (DSH-001/002), checks due today, this week and this month
 * with overdue work (DSH-004/005), recently completed checks with plant, type,
 * completer, time and result (DSH-006/007), open Defects by severity
 * (DSH-008), mandatory document exceptions (DSH-009), recent plant status
 * changes (DSH-010) and checks needing attention (DSH-011). Every figure is
 * counted within the user's scope (DSH-AC-02) with the same conditions the
 * list it opens uses (DSH-AC-01), in the organisation's time zone (DSH-AC-03).
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly compliance: ComplianceService,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  async summary(auth: CustomerAuth): Promise<DashboardSummary> {
    const has = (code: Parameters<CustomerAuth['permissions']['has']>[0]) =>
      auth.permissions.has(code);
    const today = await this.compliance.today();
    const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const weekEnd = addDaysTo(today, 6 - weekday);
    const [y, m] = today.split('-').map(Number) as [number, number];
    const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const recentFrom = addDaysTo(today, -(RECENT_DAYS - 1));
    const scope = (params: SqlParams) =>
      auth.orgWideScope
        ? 'true'
        : `p.site_id = any(${params.add([...auth.siteIds])}::uuid[])`;

    const personal = has('checks.perform') && !has('checks.review');

    let plant: DashboardSummary['plant'] = null;
    let documents: DashboardSummary['documents'] = null;
    const statusChanges: DashboardSummary['statusChanges'] = [];
    if (has('plant.view')) {
      const params = new SqlParams();
      const [row] = (await this.db.query(
        `select
           count(*) filter (where status = 'pending_reception')::int as "pendingReception",
           count(*) filter (where status = 'awaiting_approval')::int as "awaitingApproval",
           count(*) filter (where status = 'approved')::int as online,
           count(*) filter (where status = 'restricted')::int as offline,
           count(*) filter (where ${PLANT_ATTENTION_SQL.missing_information})::int as "missingInformation",
           count(*) filter (where ${PLANT_ATTENTION_SQL.possible_duplicate})::int as "possibleDuplicates"
         from corecheck.plants p
        where p.archived_at is null and ${scope(params)}`,
        params.values,
      )) as [NonNullable<DashboardSummary['plant']>];
      plant = row;
      const changes = new SqlParams();
      const events = (await this.db.query(
        `select e.action, e.summary, e.actor_name as "by", e.occurred_at as at,
                e.after->>'restrictionReason' as "restrictionReason", p.id, p.asset_id as "assetId", p.name
           from corecheck.audit_events e
           join corecheck.plants p on p.id = e.entity_id::uuid
          where e.entity_type = 'plant'
            and e.action in ('plant.restricted', 'plant.returned_to_service',
                             'plant.approved', 'plant.defect_override')
            and p.cold_stored_at is null and ${scope(changes)}
          order by e.occurred_at desc
          limit 6`,
        changes.values,
      )) as Array<{
        action: string;
        summary: string;
        restrictionReason: RestrictionReason | null;
        by: string | null;
        at: Date;
        id: string;
        assetId: string;
        name: string;
      }>;
      statusChanges.push(
        ...events.map((event) => ({
          plant: { id: event.id, assetId: event.assetId, name: event.name },
          action: event.action,
          summary: event.summary,
          restrictionReason: event.restrictionReason,
          by: event.by,
          at: new Date(event.at).toISOString(),
        })),
      );
    }
    if (has('documents.view')) {
      // The same conditions as the Plant Register's compliance filter and
      // the Documents page's state filters, so each count opens its list.
      const plantParams = new SqlParams();
      const [plantRow] = (await this.db.query(
        `select count(*) filter (where (${COMPLIANCE_SQL}) = 'non_compliant')::int as "notValid",
                count(*) filter (where ${PLANT_ATTENTION_SQL.missing_documents})::int as missing
           from corecheck.plants p
          where p.archived_at is null and ${scope(plantParams)}`,
        plantParams.values,
      )) as [{ notValid: number; missing: number }];
      const docParams = new SqlParams();
      const [docRow] = (await this.db.query(
        `select
           count(*) filter (where s.state = 'expired')::int as expired,
           count(*) filter (where s.expires_soon
             and s.state in ('approaching_expiry', 'awaiting_verification'))::int as "approachingExpiry"
         from corecheck.plant_documents d
         join corecheck.plant_document_states s on s.document_id = d.id
         join corecheck.plant_document_versions v on v.id = d.current_version_id
         join corecheck.plants p on p.id = d.plant_id
         join corecheck.document_types t on t.id = d.document_type_id
        where p.archived_at is null and ${scope(docParams)}`,
        docParams.values,
      )) as [{ expired: number; approachingExpiry: number }];
      documents = {
        plantMissing: plantRow.missing,
        plantNotValid: plantRow.notValid,
        expired: docRow.expired,
        approachingExpiry: docRow.approachingExpiry,
      };
    }

    let checks: DashboardSummary['checks'] = null;
    let recentlyCompleted: DashboardSummary['recentlyCompleted'] = [];
    let workload: DashboardWorkload[] = [];
    if (has('checks.view')) {
      const params = new SqlParams();
      const where = scope(params);
      const t = `${params.add(today)}::date`;
      const w = `${params.add(weekEnd)}::date`;
      const mEnd = `${params.add(monthEnd)}::date`;
      const since = `(${params.add(recentFrom)}::date::timestamp at time zone ${params.add(auth.org.timeZone)})`;
      const mine = `(c.assignee_user_id = ${params.add(auth.userId)}
        or c.assignee_team_id = any(${params.add([...auth.teamIds])}::uuid[])
        or c.assignee_discipline_id = any(${params.add([...auth.disciplineIds])}::uuid[]))`;
      const open = `c.status in ('due', 'in_progress', 'returned')`;
      const [row] = (await this.db.query(
        `select
           count(*) filter (where ${open} and ${mine})::int as mine,
           count(*) filter (where ${open} and ${mine} and c.due_on < ${t})::int as "mineOverdue",
           count(*) filter (where ${open} and c.due_on = ${t})::int as "dueToday",
           count(*) filter (where ${open} and c.due_on between ${t} and ${w})::int as "dueThisWeek",
           count(*) filter (where ${open} and c.due_on between ${t} and ${mEnd})::int as "dueThisMonth",
           count(*) filter (where ${open} and c.due_on < ${t})::int as overdue,
           count(*) filter (where c.status = 'submitted')::int as "awaitingReview",
           count(*) filter (where c.submitted_at >= ${since}
             and jsonb_array_length(c.outcome_reasons) > 0)::int as "failedRecently",
           count(*) filter (where c.submitted_at >= ${since}
             and exists (select 1 from corecheck.defects d where d.check_id = c.id))::int as "raisedDefectsRecently"
         from corecheck.checks c
         join corecheck.plants p on p.id = c.plant_id
        where ${where}`,
        params.values,
      )) as [NonNullable<DashboardSummary['checks']>];
      checks = row;
      const recent = new SqlParams();
      const rows = (await this.db.query(
        `select c.id, c.ref_no as "refNo", c.completed_at as "completedAt",
                jsonb_array_length(c.outcome_reasons)::int as failures,
                p.id as "plantId", p.asset_id as "assetId", p.name as "plantName",
                tp.name as template, tp.purpose,
                u.first_name || ' ' || u.last_name as "completedBy"
           from corecheck.checks c
           join corecheck.plants p on p.id = c.plant_id
           join corecheck.check_template_versions v on v.id = c.template_version_id
           join corecheck.check_templates tp on tp.id = v.template_id
           left join corecheck.users u on u.id = c.submitted_by
          where c.status = 'completed' and c.cold_stored_at is null and ${scope(recent)}
            ${personal ? `and c.submitted_by = ${recent.add(auth.userId)}` : ''}
          order by c.completed_at desc
          limit 6`,
        recent.values,
      )) as Array<{
        id: string;
        refNo: number;
        completedAt: Date;
        failures: number;
        plantId: string;
        assetId: string;
        plantName: string;
        template: string;
        purpose: DashboardSummary['recentlyCompleted'][number]['purpose'];
        completedBy: string | null;
      }>;
      recentlyCompleted = rows.map((item) => ({
        id: item.id,
        ref: checkRef(item.refNo),
        plant: { id: item.plantId, assetId: item.assetId, name: item.plantName },
        template: item.template,
        purpose: item.purpose,
        completedBy: item.completedBy ?? 'Unknown',
        completedAt: new Date(item.completedAt).toISOString(),
        failures: item.failures,
      }));
      if (!personal) workload = await this.workload(auth, today, recentFrom);
    }

    let defects: DashboardSummary['defects'] = null;
    if (has('defects.view')) {
      const params = new SqlParams();
      const where = scope(params);
      const [row] = (await this.db.query(
        `select
           count(*) filter (where d.severity = 'minor')::int as minor,
           count(*) filter (where d.severity = 'major')::int as major,
           count(*) filter (where d.severity = 'critical')::int as critical,
           count(*) filter (where d.assignee_user_id = ${params.add(auth.userId)})::int as "assignedToMe"
         from corecheck.defects d
         join corecheck.plants p on p.id = d.plant_id
        where d.status <> 'closed' and ${where}`,
        params.values,
      )) as [NonNullable<DashboardSummary['defects']>];
      defects = row;
    }

    let deliveries: DashboardSummary['deliveries'] = null;
    if (has('audit.view_operational')) {
      // Scoped and dated as the notification history it opens.
      const params = new SqlParams();
      const [row] = (await this.db.query(
        `select count(*) filter (where d.status = 'failed')::int as failed,
                count(*) filter (where d.status = 'bounced')::int as bounced
           from corecheck.notification_deliveries d
           join corecheck.notifications n on n.id = d.notification_id
          where d.status in ('failed', 'bounced')
            and (d.created_at at time zone ${params.add(auth.org.timeZone)})::date >= ${params.add(recentFrom)}::date
            ${auth.orgWideScope ? '' : `and n.site_id = any(${params.add([...auth.siteIds])}::uuid[])`}`,
        params.values,
      )) as [NonNullable<DashboardSummary['deliveries']>];
      deliveries = row;
    }

    return {
      personal,
      workload,
      deliveries,
      period: { today, weekEnd, monthEnd, recentFrom },
      plant,
      documents,
      checks,
      recentlyCompleted,
      defects,
      statusChanges,
    };
  }

  /**
   * Check work by site, team and discipline (FRD 6.2): the workload a
   * Supervisor runs and the performance a Manager compares. Each number uses
   * the condition of the Checks view it opens.
   */
  private async workload(
    auth: CustomerAuth,
    today: string,
    recentFrom: string,
  ): Promise<DashboardWorkload[]> {
    const groups = [
      { kind: 'site', table: 'sites', on: 'g.id = p.site_id', own: [] },
      {
        kind: 'team',
        table: 'teams',
        on: 'g.id = c.assignee_team_id',
        own: auth.teamIds,
      },
      {
        kind: 'discipline',
        table: 'disciplines',
        on: 'g.id = c.assignee_discipline_id',
        own: auth.disciplineIds,
      },
    ] as const;
    const result: DashboardWorkload[] = [];
    // One at a time: they share the request's database connection.
    for (const { kind, table, on, own } of groups) {
      const params = new SqlParams();
      const t = `${params.add(today)}::date`;
      const since = `(${params.add(recentFrom)}::date::timestamp at time zone ${params.add(auth.org.timeZone)})`;
      const where = [
        `(c.status in ('due', 'in_progress', 'returned', 'submitted')
           or (c.status = 'completed' and c.submitted_at >= ${since}))`,
      ];
      if (!auth.orgWideScope) {
        where.push(`p.site_id = any(${params.add([...auth.siteIds])}::uuid[])`);
        if (own.length) where.push(`g.id = any(${params.add([...own])}::uuid[])`);
      }
      const open = `c.status in ('due', 'in_progress', 'returned')`;
      const rows = (await this.db.query(
        `select g.id, g.name,
                count(*) filter (where ${open} and (c.due_on is null or c.due_on >= ${t}))::int as due,
                count(*) filter (where ${open} and c.due_on < ${t})::int as overdue,
                count(*) filter (where c.status = 'submitted')::int as "awaitingReview",
                count(*) filter (where c.status = 'completed')::int as "completedRecently"
           from corecheck.checks c
           join corecheck.plants p on p.id = c.plant_id
           join corecheck.${table} g on ${on}
          where ${where.join(' and ')}
          group by g.id, g.name
          order by overdue desc, due desc, g.name
          limit ${WORKLOAD_ROWS}`,
        params.values,
      )) as Array<Omit<DashboardWorkload, 'kind'>>;
      result.push(...rows.map((row) => ({ kind, ...row })));
    }
    return result;
  }
}
