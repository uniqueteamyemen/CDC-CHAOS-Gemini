#!/usr/bin/env node
/**
 * Converts archived binary OLE2 .xls specialist files (GPR Daily/Monthly, NY Fed GSCPI)
 * into plain UTF-8 CSV files so cdc-chaos-repo's pure Python stdlib engines can consume
 * them with zero pip dependencies and preserved SHA-256 provenance.
 */
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import * as XLSX from 'xlsx';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EXT_DIR = path.resolve(__dirname, '../runs/live_vintages/external_specialists');

const JOBS = [
  {
    src: 'gpr_daily_recent.xls',
    sheetPreference: ['Sheet1', 'GPRD'],
    outCsv: 'gpr_daily_recent.csv',
  },
  {
    src: 'gpr_monthly.xls',
    sheetPreference: ['Sheet1', 'GPR'],
    outCsv: 'gpr_monthly.csv',
  },
  {
    src: 'gscpi_data.xlsx',
    sheetPreference: ['GSCPI Monthly Data', 'Sheet1'],
    outCsv: 'gscpi_monthly.csv',
  },
];

for (const job of JOBS) {
  const srcPath = path.join(EXT_DIR, job.src);
  if (!fs.existsSync(srcPath)) {
    console.log(`SKIP missing ${job.src}`);
    continue;
  }
  const buf = fs.readFileSync(srcPath);
  const wb = XLSX.read(buf, {type: 'buffer', cellDates: true});
  const picked =
    job.sheetPreference.find((name) => wb.SheetNames.includes(name)) ??
    wb.SheetNames[0];
  const ws = wb.Sheets[picked];
  const csv = XLSX.utils.sheet_to_csv(ws, {dateNF: 'yyyy-mm-dd', blankrows: false});
  const outPath = path.join(EXT_DIR, job.outCsv);
  fs.writeFileSync(outPath, csv, 'utf8');
  const lines = csv.split(/\r?\n/).filter(Boolean).length;
  console.log(`OK ${job.src} [${picked}] -> ${job.outCsv} (${lines} rows, sheets=${wb.SheetNames.join('|')})`);
}
