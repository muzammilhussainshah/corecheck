import { PassThrough } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { setImmediate as nextTurn } from 'node:timers/promises';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { ReportFormat } from '@corecheck/shared';
import {
  csvCell,
  type FileOutput,
  fitLines,
  safeCell,
} from '../plants/plant-output.service.js';

/** A report ready to be written, in any format. */
export interface ReportDocument {
  name: string;
  /** Who, when and which filters (RPT-006), as label and value. */
  about: Array<[label: string, value: string]>;
  columns: Array<{ label: string; width: number; number: boolean }>;
  rows: string[][];
}

/** Rows written before other requests get a turn. */
const BATCH = 250;

/** Runs `write` for every row without holding up the rest of the API. */
const eachRow = async (
  rows: string[][],
  write: (row: string[]) => void,
): Promise<void> => {
  for (const [index, row] of rows.entries()) {
    if (index % BATCH === BATCH - 1) await nextTurn();
    write(row);
  }
};

const csv = (report: ReportDocument): Buffer => {
  const lines = [
    ['Report', report.name],
    ...report.about,
    [],
    report.columns.map((column) => column.label),
    ...report.rows,
  ].map((cells) => cells.map(csvCell).join(','));
  // The byte-order mark makes Excel read the file as UTF-8.
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
};

/** Written row by row, so a long report does not hold every cell twice. */
const xlsx = async (report: ReportDocument): Promise<Buffer> => {
  const stream = new PassThrough();
  const body = buffer(stream);
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
  });
  workbook.creator = 'CoreCheck';
  const headerRow = report.about.length + 3;
  const sheet = workbook.addWorksheet(report.name.slice(0, 31), {
    views: [{ state: 'frozen', ySplit: headerRow }],
  });
  const longest = report.columns.map((column) => column.label.length);
  for (const row of report.rows)
    row.forEach((cell, index) => {
      if (cell.length > longest[index]!) longest[index] = cell.length;
    });
  sheet.columns = longest.map((length) => ({
    width: Math.min(Math.max(length + 2, 12), 50),
  }));
  const add = (cells: Array<string | number>, bold = false) => {
    const row = sheet.addRow(
      cells.map((cell) => (typeof cell === 'number' ? cell : safeCell(cell))),
    );
    if (bold) row.font = { bold: true };
    row.commit();
  };
  add(['Report', report.name], true);
  for (const line of report.about) add(line);
  add([]);
  add(
    report.columns.map((column) => column.label),
    true,
  );
  await eachRow(report.rows, (row) =>
    add(
      row.map((cell, index) =>
        report.columns[index]!.number && cell !== '' ? Number(cell) : cell,
      ),
    ),
  );
  sheet.autoFilter = {
    from: { row: headerRow, column: 1 },
    to: { row: headerRow, column: report.columns.length },
  };
  sheet.commit();
  await workbook.commit();
  return Buffer.from(await body);
};

const MARGIN = 24;
const FONT_SIZE = 6.5;
const LINE = 8;
const PADDING = 3;
const MAX_LINES = 5;

/** The widest a single word may push its column. */
const MAX_WORD = 70;

/**
 * Column widths by share, but never narrower than the column's longest word,
 * so headings and references such as "Approved/Online" are not cut.
 */
const columnWidths = (
  doc: PDFKit.PDFDocument,
  report: ReportDocument,
  pageWidth: number,
): number[] => {
  doc.font('Helvetica-Bold').fontSize(FONT_SIZE);
  const least = report.columns.map((column, index) => {
    const words = new Set(column.label.split(/\s+/));
    for (const row of report.rows)
      for (const word of row[index]!.split(/\s+/)) words.add(word);
    let widest = 0;
    for (const word of words) widest = Math.max(widest, doc.widthOfString(word));
    return Math.min(widest, MAX_WORD) + PADDING * 2 + 0.5;
  });
  const total = least.reduce((sum, width) => sum + width, 0);
  if (total >= pageWidth)
    return least.map((width) => (width / total) * pageWidth);

  const pinned = new Set<number>();
  for (;;) {
    let space = pageWidth;
    let shares = 0;
    report.columns.forEach((column, index) => {
      if (pinned.has(index)) space -= least[index]!;
      else shares += column.width;
    });
    const widths = report.columns.map((column, index) =>
      pinned.has(index) ? least[index]! : (column.width / shares) * space,
    );
    const narrow = widths.findIndex(
      (width, index) => !pinned.has(index) && width < least[index]!,
    );
    if (narrow < 0) return widths;
    pinned.add(narrow);
  }
};

/** A4 landscape table; the heading row repeats and every page is numbered. */
const pdf = async (report: ReportDocument): Promise<Buffer> => {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: MARGIN,
    bufferPages: true,
    info: { Title: report.name, Creator: 'CoreCheck' },
  });
  const body = buffer(doc);
  const pageWidth = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - MARGIN - 14;
  const widths = columnWidths(doc, report, pageWidth);

  doc.font('Helvetica-Bold').fontSize(14).fillColor('#111');
  doc.text(report.name);
  doc.moveDown(0.3).fontSize(8);
  for (const [label, value] of report.about) {
    doc.font('Helvetica-Bold').text(`${label}: `, { continued: true });
    doc.font('Helvetica').text(value);
  }
  let y = doc.y + 8;

  const drawRow = (cells: string[], heading: boolean) => {
    doc
      .font(heading ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(FONT_SIZE);
    const lines = cells.map((cell, index) =>
      fitLines(doc, cell, widths[index]! - PADDING * 2, MAX_LINES),
    );
    const height =
      Math.max(1, ...lines.map((cell) => cell.length)) * LINE + PADDING * 2;
    if (y + height > bottom) {
      doc.addPage();
      y = MARGIN;
      if (!heading) {
        drawRow(
          report.columns.map((column) => column.label),
          true,
        );
        doc.font('Helvetica').fontSize(FONT_SIZE);
      }
    }
    if (heading)
      doc.rect(MARGIN, y, pageWidth, height).fill('#EEF2F7');
    doc.fillColor('#111');
    let x = MARGIN;
    lines.forEach((cell, index) => {
      cell.forEach((line, n) =>
        doc.text(line, x + PADDING, y + PADDING + n * LINE, {
          lineBreak: false,
        }),
      );
      x += widths[index]!;
    });
    doc
      .moveTo(MARGIN, y + height)
      .lineTo(MARGIN + pageWidth, y + height)
      .lineWidth(0.4)
      .stroke('#C8CFD9');
    y += height;
  };

  drawRow(
    report.columns.map((column) => column.label),
    true,
  );
  await eachRow(report.rows, (row) => drawRow(row, false));
  if (report.rows.length === 0)
    doc.fontSize(8).text('No records match these filters.', MARGIN, y + 8);

  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page += 1) {
    doc.switchToPage(page);
    // Below the margin, where text would otherwise start a new page.
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor('#555');
    doc.text(
      `CoreCheck · ${report.name} · Page ${page + 1} of ${count}`,
      MARGIN,
      doc.page.height - MARGIN - 6,
      { lineBreak: false },
    );
  }
  doc.end();
  return Buffer.from(await body);
};

const WRITERS: Record<
  ReportFormat,
  { type: string; write: (report: ReportDocument) => Buffer | Promise<Buffer> }
> = {
  csv: { type: 'text/csv; charset=utf-8', write: csv },
  xlsx: {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    write: xlsx,
  },
  pdf: { type: 'application/pdf', write: pdf },
};

export const writeReport = async (
  report: ReportDocument,
  format: ReportFormat,
  basename: string,
): Promise<FileOutput> => ({
  body: await WRITERS[format].write(report),
  filename: `${basename}.${format}`,
  contentType: WRITERS[format].type,
});
