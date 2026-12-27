import type { ExpenseRecord } from '../types';

const REQUIRED_COLUMNS = ['date', 'category', 'item', 'value', 'unit'] as const;

export interface CsvParseResult {
  records: ExpenseRecord[];
  skippedRows: number;
}

/**
 * Safely appends a cache-busting timestamp parameter `t` without breaking
 * existing query parameters such as `?output=csv`.
 */
export function appendCacheBuster(url: string): string {
  const trimmed = url.trim();
  const separator = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${separator}t=${Date.now()}`;
}

/**
 * RFC 4180 compliant CSV tokenizer supporting quoted fields,
 * escaped double quotes (""), commas inside quotes, and CRLF/LF newlines.
 */
function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}

function parseNumericValue(raw: string): number {
  const cleaned = raw
    .trim()
    .replace(/,/g, '')
    .replace(/^(NT\$|US\$|TWD|USD|\$|￥|¥)\s*/i, '')
    .replace(/\s*(元|塊)$/i, '');
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/**
 * Parses CSV content strictly by header column names:
 * date, category, item, value, unit.
 */
export function parseExpenseCsv(csvText: string): CsvParseResult {
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) {
    throw new Error('CSV 內容為空，無法解析資料。');
  }

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const columnIndex: Record<(typeof REQUIRED_COLUMNS)[number], number> = {
    date: headers.indexOf('date'),
    category: headers.indexOf('category'),
    item: headers.indexOf('item'),
    value: headers.indexOf('value'),
    unit: headers.indexOf('unit'),
  };

  const missingColumns = REQUIRED_COLUMNS.filter((col) => columnIndex[col] === -1);
  if (missingColumns.length > 0) {
    throw new Error(
      `CSV 缺少必要欄位：${missingColumns.join('、')}。請確認表頭包含 date、category、item、value、unit。`,
    );
  }

  const records: ExpenseRecord[] = [];
  let skippedRows = 0;

  for (let rowIdx = 1; rowIdx < rows.length; rowIdx++) {
    const row = rows[rowIdx];
    const date = (row[columnIndex.date] ?? '').trim();
    const category = (row[columnIndex.category] ?? '').trim();
    const item = (row[columnIndex.item] ?? '').trim();
    const rawValue = row[columnIndex.value] ?? '';
    const unit = (row[columnIndex.unit] ?? '').trim() || '元';
    const value = parseNumericValue(rawValue);

    if (!date || !category || !item || !Number.isFinite(value)) {
      skippedRows++;
      continue;
    }

    records.push({
      id: rowIdx,
      date,
      category,
      item,
      value,
      unit,
    });
  }

  if (records.length === 0) {
    throw new Error('CSV 表頭正確，但沒有解析出任何有效的消費紀錄（請確認 value 欄位為有效數值）。');
  }

  return { records, skippedRows };
}
