// Sends tabular data as JSON, CSV, Excel or PDF. Used by reports and finance exports.
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import { reportPdf } from './pdf';
import { getSettings } from './services';

export type Row = Record<string, string | number | null | undefined>;

export async function sendRows(res: Response, format: string, name: string, title: string, rows: Row[]) {
  const safeName = name.replace(/[^a-z0-9-]/gi, '-');
  if (format === 'csv') {
    const cols = Object.keys(rows[0] ?? { empty: '' });
    // Cells starting with = + - @ are prefixed so spreadsheet apps never run them as formulas.
    const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.csv"`);
    return res.send([cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n'));
  }
  if (format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.pdf"`);
    return reportPdf(res, { settings: await getSettings(), title, rows });
  }
  if (format === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(safeName.slice(0, 31));
    const cols = Object.keys(rows[0] ?? { empty: '' });
    ws.columns = cols.map((c) => ({ header: c, key: c, width: Math.max(12, c.length + 4) }));
    rows.forEach((r) => ws.addRow(r));
    ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1F3A' } };
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  }
  return res.json(rows);
}
