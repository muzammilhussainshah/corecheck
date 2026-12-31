import { HttpException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { EntityManager } from 'typeorm';
import {
  type ApiError,
  createUserSchema,
  type ImportRowStatus,
  type IssuedCredentials,
  isPrivilegedRole,
  type StandardRoleKey,
  USER_IMPORT_BATCH,
  USER_IMPORT_COLUMNS,
  USER_IMPORT_MAX_BYTES,
  USER_IMPORT_MAX_ROWS,
  USER_IMPORT_ROW_STATUS_LABELS,
  type UserImportColumn,
  type UserImportCommit,
  type UserImportDetail,
  type UserImportRow,
  type UserImportSummary,
} from '@corecheck/shared';
import type { z } from 'zod';
import { AuditService, userActor } from '../audit/audit.service.js';
import type { CustomerAuth } from '../auth/auth-context.js';
import { Clock, dateInTimeZone } from '../common/clock.js';
import { isSeatLimitError } from '../common/db-errors.js';
import { conflict, fieldError, forbidden, notFound } from '../common/errors.js';
import { readTable } from '../common/spreadsheet.js';
import { TenantDb } from '../database/db-context.js';
import { UserImportEntity, UserImportRowEntity } from '../database/entities.js';
import { csvCell, type FileOutput } from '../plants/plant-output.service.js';
import {
  actorFrom,
  canAssignRole,
  canAssignSites,
  canViewUser,
} from './access-policy.js';
import { UsersService } from './users.service.js';

type RowData = Partial<Record<UserImportColumn, string>>;
type CreateInput = z.output<typeof createUserSchema>;
type Upload =
  { buffer: Buffer; size: number; originalname?: string } | undefined;

const SEATS_FULL =
  'All licensed seats are in use. Deactivate a user, contact CoreCheck to add seats, or set Account Status to Inactive.';

const nameFields = createUserSchema.pick({
  firstName: true,
  lastName: true,
  email: true,
});

const normal = (text: string) => text.trim().toLowerCase();
const nameKey = (first: string, last: string) =>
  `${normal(first)} ${normal(last)}`;

interface Named {
  id: string;
  name: string;
  archivedAt: Date | null;
}

interface RoleOption extends Named {
  standardKey: StandardRoleKey | null;
  permissions: string[];
}

interface ExistingUser {
  id: string;
  firstName: string;
  lastName: string;
  username: string;
  email: string | null;
  siteIds: string[];
  teamIds: string[];
}

interface Lookups {
  roles: RoleOption[];
  sites: Named[];
  teams: Named[];
  disciplines: Named[];
  usersByName: Map<string, ExistingUser[]>;
  emails: Set<string>;
}

interface Checked {
  status: ImportRowStatus;
  problems: string[];
  warnings: string[];
  input: CreateInput | null;
  active: boolean;
}

/** Values already used by rows higher up the file. */
interface Seen {
  names: Set<string>;
  emails: Set<string>;
}

const isWaiting = (row: UserImportRowEntity) =>
  row.status !== 'imported' && row.status !== 'skipped';

/** The names in one cell. A name that itself has a comma may stand alone. */
const splitNames = (value: string, items: Named[]): string[] => {
  if (items.some((item) => normal(item.name) === normal(value))) return [value];
  return value
    .split(value.includes(';') ? ';' : ',')
    .map((name) => name.trim())
    .filter(Boolean);
};

/**
 * User import (FRD 19.3): the plant import flow, creating users by the same
 * rules as the Add User form (UsersService.create). New users only; existing
 * users are never changed.
 */
@Injectable()
export class UserImportsService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  private get db(): EntityManager {
    return this.tenantDb.manager;
  }

  /** The template, with the values this user may assign (IMP-002). */
  async template(auth: CustomerAuth): Promise<FileOutput> {
    const actor = actorFrom(auth);
    const lookups = await this.lookups();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'CoreCheck';
    const sheet = workbook.addWorksheet('Users', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    const header = USER_IMPORT_COLUMNS.map((column) =>
      column.required ? `${column.label} *` : column.label,
    );
    sheet.addRow(header).font = { bold: true };
    sheet.columns.forEach((column, index) => {
      column.width = Math.max(header[index]!.length + 2, 18);
    });

    const names = (items: Named[]) =>
      items.filter((item) => !item.archivedAt).map((item) => item.name);
    const lists: Array<[string, string[]]> = [
      [
        'Role',
        lookups.roles
          .filter((role) => this.assignable(auth, role))
          .map((role) => role.name),
      ],
      [
        'Assigned Sites (comma separated)',
        names(lookups.sites.filter((site) => canAssignSites(actor, [site.id]))),
      ],
      ['Assigned Teams (comma separated)', names(lookups.teams)],
      ['Disciplines (comma separated)', names(lookups.disciplines)],
      ['Account Status', ['Active', 'Inactive']],
    ];
    const values = workbook.addWorksheet('Allowed values');
    values.addRow(lists.map(([title]) => title)).font = { bold: true };
    const longest = Math.max(...lists.map(([, list]) => list.length));
    for (let row = 0; row < longest; row += 1)
      values.addRow(lists.map(([, list]) => list[row] ?? ''));
    values.columns.forEach((column) => {
      column.width = 34;
    });
    return {
      body: Buffer.from(await workbook.xlsx.writeBuffer()),
      filename: 'user-import-template.xlsx',
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  async list(auth: CustomerAuth): Promise<UserImportSummary[]> {
    return this.summaries(auth);
  }

  async get(auth: CustomerAuth, id: string): Promise<UserImportDetail> {
    const [summary] = await this.summaries(auth, id);
    if (!summary) throw notFound('Import');
    const rows = (await this.db.query(
      `select r.id, r.row_number as "rowNumber", r.data, r.status, r.problems,
              r.warnings, r.confirmed,
              case when u.id is null then null else
                json_build_object('id', u.id, 'username', u.username,
                                  'name', u.first_name || ' ' || u.last_name)
              end as "user"
         from corecheck.user_import_rows r
         left join corecheck.users u on u.id = r.user_id
        where r.import_id = $1
        order by r.row_number`,
      [id],
    )) as UserImportRow[];
    const isActive = (row: UserImportRow) =>
      normal(row.data.status ?? '') !== 'inactive';
    return {
      ...summary,
      columns: USER_IMPORT_COLUMNS.map((column) => ({ ...column })),
      rows,
      seats: {
        available: (await this.users.seatUsage()).available,
        needed: rows.filter((row) => row.status === 'valid' && isActive(row))
          .length,
      },
    };
  }

  /** Reads a file into rows and checks each one; nothing is created yet. */
  async upload(auth: CustomerAuth, file: Upload): Promise<UserImportDetail> {
    if (!file || file.size === 0)
      throw fieldError('file', 'Choose a file to import.');
    if (file.size > USER_IMPORT_MAX_BYTES)
      throw fieldError('file', 'The file is larger than 5 MB.');
    const name = (file.originalname ?? 'import').replace(/^.*[\\/]/, '');
    const [headerRow, ...body] = await readTable(file.buffer, name);
    if (!headerRow) throw fieldError('file', 'The file is empty.');

    const byHeader = new Map(
      USER_IMPORT_COLUMNS.map((column) => [normal(column.label), column.key]),
    );
    const keys = headerRow.map((cell) =>
      byHeader.get(normal(cell.replace(/\*\s*$/, ''))),
    );
    const missing = USER_IMPORT_COLUMNS.filter(
      (column) => column.required && !keys.includes(column.key),
    );
    if (missing.length)
      throw fieldError(
        'file',
        `The file has no ${missing.map((c) => c.label).join(', ')} column. Use the template.`,
      );

    const rows = body
      // The spreadsheet row, after the heading.
      .map((cells, index) => ({ cells, rowNumber: index + 2 }))
      .filter(({ cells }) => cells.some((cell) => cell.trim()));
    if (rows.length === 0)
      throw fieldError('file', 'The file has no user rows.');
    if (rows.length > USER_IMPORT_MAX_ROWS)
      throw fieldError(
        'file',
        `Import up to ${USER_IMPORT_MAX_ROWS} users at a time.`,
      );

    const inserted = await this.db.insert(UserImportEntity, {
      orgId: this.tenantDb.orgId,
      fileName: name.slice(0, 200),
      createdBy: auth.userId,
    });
    const id = (inserted.identifiers[0] as { id: string }).id;
    const lookups = await this.lookups();
    const seen: Seen = { names: new Set(), emails: new Set() };
    await this.db.insert(
      UserImportRowEntity,
      rows.map(({ cells, rowNumber }) => {
        const data: RowData = {};
        keys.forEach((key, index) => {
          const value = (cells[index] ?? '').trim();
          if (key && value) data[key] = value;
        });
        const checked = this.check(auth, data, lookups, false, seen);
        return {
          orgId: this.tenantDb.orgId,
          importId: id,
          rowNumber,
          data,
          status: checked.status,
          problems: checked.problems,
          warnings: checked.warnings,
          confirmed: false,
          userId: null,
        };
      }),
    );
    return this.get(auth, id);
  }

  /**
   * Corrects a row, confirms a possible duplicate, or leaves the row out;
   * then checks the rows again (IMP-006).
   */
  async updateRow(
    auth: CustomerAuth,
    importId: string,
    rowId: string,
    input: {
      data?: Record<string, string>;
      confirmed?: boolean;
      skipped?: boolean;
    },
  ): Promise<UserImportDetail> {
    await this.load(auth, importId);
    const rows = await this.lockRows(importId);
    const row = rows.find((item) => item.id === rowId);
    if (!row) throw notFound('Row');
    if (row.status === 'imported')
      throw conflict('CONFLICT', 'This row has already been imported.');

    if (input.data) {
      const data: RowData = {};
      for (const { key } of USER_IMPORT_COLUMNS) {
        const value = input.data[key]?.trim();
        if (value) data[key] = value;
      }
      row.data = data;
      // A confirmation was for the details as they were.
      row.confirmed = false;
    }
    if (input.confirmed !== undefined) row.confirmed = input.confirmed;
    row.status = input.skipped ? 'skipped' : 'invalid';
    await this.db.update(
      UserImportRowEntity,
      { id: rowId },
      { data: row.data, confirmed: row.confirmed, status: row.status },
    );
    // Another row may have been waiting on this one's name or email.
    await this.recheck(auth, rows);
    return this.get(auth, importId);
  }

  /**
   * Creates up to USER_IMPORT_BATCH users from the rows that are ready and
   * returns their temporary PINs, which are not stored and cannot be shown
   * again (IUS-002, SEC-002). Rows that need attention wait (IMP-005).
   */
  async commit(auth: CustomerAuth, id: string): Promise<UserImportCommit> {
    const fileName = await this.load(auth, id);
    // A second click or tab waits here, then finds the rows already imported.
    const rows = await this.lockRows(id);
    const ready = await this.recheck(auth, rows);
    let seatsFull = false;
    let noSeats = (await this.users.seatUsage()).available === 0;
    const created: UserImportCommit['created'] = [];
    const userIds: string[] = [];
    let remaining = 0;

    for (const { row, input, active } of ready) {
      // The refusal is recorded once, not on every request for this file.
      if (active && (seatsFull || (noSeats && row.problems.length > 0))) {
        seatsFull = true;
        await this.note(row, 'valid', [SEATS_FULL]);
        continue;
      }
      if (created.length === USER_IMPORT_BATCH) {
        remaining += 1;
        continue;
      }
      try {
        const { user, credentials } = await this.users.create(
          auth,
          input,
          active ? 'active' : 'inactive',
        );
        await this.db.update(
          UserImportRowEntity,
          { id: row.id },
          { status: 'imported', problems: [], userId: user.id },
        );
        userIds.push(user.id);
        created.push({
          rowNumber: row.rowNumber,
          name: `${user.firstName} ${user.lastName}`,
          role: user.role.name,
          credentials: credentials satisfies IssuedCredentials,
        });
      } catch (error) {
        if (isSeatLimitError(error)) {
          seatsFull = noSeats = true;
          await this.note(row, 'valid', [SEATS_FULL]);
        } else if (error instanceof HttpException) {
          await this.note(row, 'invalid', [
            (error.getResponse() as ApiError).message ?? error.message,
          ]);
        } else throw error;
      }
    }

    if (created.length)
      await this.audit.record(this.db, {
        scope: 'tenant',
        orgId: auth.orgId,
        actor: userActor(auth),
        action: 'user.imported',
        entityType: 'user_import',
        entityId: id,
        summary: `Imported ${created.length} ${created.length === 1 ? 'user' : 'users'} from ${fileName}`,
        metadata: { fileName, imported: created.length, userIds },
      });
    return { created, remaining };
  }

  /** Rows that did not go in, with what is wrong, as CSV (IMP-004). */
  async report(auth: CustomerAuth, id: string): Promise<FileOutput> {
    const detail = await this.get(auth, id);
    const lines = [
      [
        'Row',
        ...detail.columns.map((column) => column.label),
        'Status',
        'Problems',
      ],
      ...detail.rows
        .filter((row) => row.status !== 'imported' && row.status !== 'skipped')
        .map((row) => [
          String(row.rowNumber),
          ...detail.columns.map((column) => row.data[column.key] ?? ''),
          USER_IMPORT_ROW_STATUS_LABELS[row.status],
          [...row.problems, ...row.warnings].join('; '),
        ]),
    ].map((cells) => cells.map(csvCell).join(','));
    const stamp = dateInTimeZone(this.clock.now(), auth.org.timeZone);
    return {
      body: Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8'),
      filename: `user-import-report-${stamp}.csv`,
      contentType: 'text/csv; charset=utf-8',
    };
  }

  // ---------------------------------------------------------------- shared

  /** The file name, once the caller is known to have access to the import. */
  private async load(auth: CustomerAuth, id: string): Promise<string> {
    const record = await this.db.findOneBy(UserImportEntity, { id });
    if (!record || (!auth.orgWideScope && record.createdBy !== auth.userId))
      throw notFound('Import');
    return record.fileName;
  }

  private async lockRows(importId: string): Promise<UserImportRowEntity[]> {
    return this.db.find(UserImportRowEntity, {
      where: { importId },
      order: { rowNumber: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async note(
    row: UserImportRowEntity,
    status: ImportRowStatus,
    problems: string[],
  ): Promise<void> {
    if (
      row.status === status &&
      JSON.stringify(row.problems) === JSON.stringify(problems)
    )
      return;
    row.status = status;
    row.problems = problems;
    await this.db.update(
      UserImportRowEntity,
      { id: row.id },
      { status, problems },
    );
  }

  /**
   * Checks every waiting row against the organisation as it is now, saves
   * what changed and returns the rows that are ready.
   */
  private async recheck(
    auth: CustomerAuth,
    rows: UserImportRowEntity[],
  ): Promise<
    Array<{ row: UserImportRowEntity; input: CreateInput; active: boolean }>
  > {
    const lookups = await this.lookups();
    const seen: Seen = { names: new Set(), emails: new Set() };
    const ready = [];
    for (const row of rows.filter(isWaiting)) {
      const checked = this.check(auth, row.data, lookups, row.confirmed, seen);
      const { status, warnings } = checked;
      // A ready row's only note is that no seat was free; it stays until a
      // commit gets past it.
      const problems =
        status === 'valid' && row.problems[0] === SEATS_FULL && checked.active
          ? row.problems
          : checked.problems;
      const next = { status, problems, warnings };
      if (
        JSON.stringify(next) !==
        JSON.stringify({
          status: row.status,
          problems: row.problems,
          warnings: row.warnings,
        })
      ) {
        await this.db.update(UserImportRowEntity, { id: row.id }, next);
        Object.assign(row, next);
      }
      if (checked.input)
        ready.push({ row, input: checked.input, active: checked.active });
    }
    return ready;
  }

  private assignable(auth: CustomerAuth, role: RoleOption): boolean {
    return canAssignRole(actorFrom(auth), {
      archived: role.archivedAt !== null,
      privileged: isPrivilegedRole(role),
    });
  }

  private async lookups(): Promise<Lookups> {
    const named = (table: string) =>
      this.db.query(
        `select id, name, archived_at as "archivedAt"
           from corecheck.${table} order by lower(name)`,
      ) as Promise<Named[]>;
    const sites = await named('sites');
    const teams = await named('teams');
    const disciplines = await named('disciplines');
    const roles = (await this.db.query(
      `select r.id, r.name, r.archived_at as "archivedAt",
              r.standard_key as "standardKey",
              array(select rp.permission from corecheck.role_permissions rp
                     where rp.role_id = r.id) as permissions
         from corecheck.roles r
        order by r.standard_key is null, array_position(
          array['operative','technician','supervisor','manager','admin'], r.standard_key),
          lower(r.name)`,
    )) as RoleOption[];
    const users = (await this.db.query(
      `select u.id, u.first_name as "firstName", u.last_name as "lastName",
              u.username, u.email,
              array(select s.site_id from corecheck.user_sites s where s.user_id = u.id) as "siteIds",
              array(select t.team_id from corecheck.user_teams t where t.user_id = u.id) as "teamIds"
         from corecheck.users u`,
    )) as ExistingUser[];
    const usersByName = new Map<string, ExistingUser[]>();
    for (const user of users) {
      const key = nameKey(user.firstName, user.lastName);
      usersByName.set(key, [...(usersByName.get(key) ?? []), user]);
    }
    return {
      roles,
      sites,
      teams,
      disciplines,
      usersByName,
      emails: new Set(
        users.flatMap((user) => (user.email ? [normal(user.email)] : [])),
      ),
    };
  }

  /** Checks one row by the rules of the Add User form (IUS-003, IUS-004). */
  private check(
    auth: CustomerAuth,
    data: RowData,
    lookups: Lookups,
    confirmed: boolean,
    seen: Seen,
  ): Checked {
    const actor = actorFrom(auth);
    const problems: string[] = [];
    const warnings: string[] = [];

    const person = nameFields.safeParse({
      firstName: data.firstName ?? '',
      lastName: data.lastName ?? '',
      email: data.email ?? '',
    });
    if (!person.success)
      problems.push(...person.error.issues.map((issue) => issue.message));

    const role = lookups.roles.find(
      (item) => normal(item.name) === normal(data.role ?? ''),
    );
    if (!data.role) problems.push('Role is required.');
    else if (!role) problems.push(`Role "${data.role}" was not found.`);
    else if (role.archivedAt) problems.push(`Role "${role.name}" is archived.`);
    else if (!this.assignable(auth, role))
      problems.push(
        `Only an Admin can assign the privileged role ${role.name}.`,
      );

    const pick = (value: string | undefined, items: Named[], label: string) => {
      const found = new Map<string, Named>();
      for (const name of value ? splitNames(value, items) : []) {
        const item = items.find((i) => normal(i.name) === normal(name));
        if (!item) problems.push(`${label} "${name}" was not found.`);
        else if (item.archivedAt)
          problems.push(`${label} "${item.name}" is archived.`);
        else found.set(item.id, item);
      }
      return [...found.values()];
    };
    const sites = pick(data.sites, lookups.sites, 'Site');
    const teams = pick(data.teams, lookups.teams, 'Team');
    const disciplines = pick(
      data.disciplines,
      lookups.disciplines,
      'Discipline',
    );
    if (
      sites.length + teams.length + disciplines.length > 0 &&
      !auth.permissions.has('users.assign_scope')
    )
      problems.push(
        'You do not have permission to assign sites, teams or disciplines.',
      );
    for (const site of sites)
      if (!canAssignSites(actor, [site.id]))
        problems.push(
          `Site "${site.name}" is outside the sites you are assigned to.`,
        );
    if (!data.sites && !actor.orgWide)
      problems.push('Assigned Sites must have at least one of your sites.');

    const status = normal(data.status ?? 'active');
    if (status !== 'active' && status !== 'inactive')
      problems.push('Account Status must be Active or Inactive.');

    if (data.email) {
      const email = normal(data.email);
      if (lookups.emails.has(email))
        problems.push(`Another user already has the email ${data.email}.`);
      else if (seen.emails.has(email))
        problems.push(`The email ${data.email} is repeated in this file.`);
      seen.emails.add(email);
    }

    // People can share a name, so a match warns and needs confirming.
    if (data.firstName && data.lastName) {
      const key = nameKey(data.firstName, data.lastName);
      const same = lookups.usersByName.get(key) ?? [];
      const visible = same.filter((user) =>
        canViewUser(actor, {
          ...user,
          status: 'active',
          privileged: false,
        }),
      );
      if (visible.length)
        warnings.push(
          `A user with this name already exists: ${visible.map((user) => user.username).join(', ')}.`,
        );
      else if (same.length)
        warnings.push(
          'A user with this name already exists outside your sites.',
        );
      if (seen.names.has(key))
        warnings.push('This name is repeated in the file.');
      seen.names.add(key);
    }

    const ready = problems.length === 0 && (warnings.length === 0 || confirmed);
    return {
      status: problems.length ? 'invalid' : ready ? 'valid' : 'warning',
      problems,
      warnings,
      active: status === 'active',
      input:
        ready && person.success && role
          ? {
              ...person.data,
              roleId: role.id,
              siteIds: sites.map((item) => item.id),
              teamIds: teams.map((item) => item.id),
              disciplineIds: disciplines.map((item) => item.id),
            }
          : null,
    };
  }

  /**
   * Imports the caller may open, newest first. Files name people, so someone
   * limited to their own sites sees only the files they uploaded.
   */
  private async summaries(
    auth: CustomerAuth,
    id: string | null = null,
  ): Promise<UserImportSummary[]> {
    const rows = (await this.db.query(
      `select i.id, i.file_name as "fileName", i.created_at as "createdAt",
              u.first_name || ' ' || u.last_name as "createdBy",
              (select coalesce(json_object_agg(c.status, c.count), '{}'::json)
                 from (select status, count(*)::int as count
                         from corecheck.user_import_rows
                        where import_id = i.id group by status) c) as counts
         from corecheck.user_imports i
         join corecheck.users u on u.id = i.created_by
        where ($1::uuid is null or i.id = $1)
          and ($2::uuid is null or i.created_by = $2)
        order by i.created_at desc
        limit 50`,
      [id, auth.orgWideScope ? null : auth.userId],
    )) as Array<
      Omit<UserImportSummary, 'createdAt' | 'counts'> & {
        createdAt: Date;
        counts: Partial<UserImportSummary['counts']>;
      }
    >;
    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      counts: {
        valid: 0,
        warning: 0,
        invalid: 0,
        imported: 0,
        skipped: 0,
        ...row.counts,
      },
    }));
  }
}
