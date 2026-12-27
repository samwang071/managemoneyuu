import type {
  CategoryAggregate,
  DailyAggregate,
  DashboardAnalytics,
  ExpenseRecord,
  ItemAggregate,
} from '../types';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function normalizeIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) {
    const year = match[1];
    const month = match[2].padStart(2, '0');
    const day = match[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getFullYear();
    const month = String(parsed.getMonth() + 1).padStart(2, '0');
    const day = String(parsed.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return null;
}

function compareDateStrings(a: string, b: string): number {
  const isoA = normalizeIsoDate(a);
  const isoB = normalizeIsoDate(b);
  if (isoA && isoB && isoA !== isoB) {
    return isoA.localeCompare(isoB);
  }
  return a.localeCompare(b, 'zh-Hant');
}

export function formatNumber(value: number, maxFractionDigits = 2): string {
  return value.toLocaleString('zh-TW', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  });
}

export function formatWithUnit(value: number, unit: string, maxFractionDigits = 2): string {
  const formatted = formatNumber(value, maxFractionDigits);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatCompactAxis(value: number): string {
  if (Math.abs(value) >= 1000000) {
    return `${round2(value / 1000000)}M`;
  }
  if (Math.abs(value) >= 10000) {
    return `${round2(value / 1000)}k`;
  }
  return value.toLocaleString('zh-TW');
}

export function computeDashboardAnalytics(
  records: ExpenseRecord[],
  selectedCategory: string,
): DashboardAnalytics {
  const count = records.length;

  if (count === 0) {
    return {
      count: 0,
      total: 0,
      average: 0,
      max: null,
      min: null,
      unit: '',
      hasMixedUnits: false,
      units: [],
      dailySeries: [],
      categorySeries: [],
      itemSeries: [],
      pieSeries: [],
      dateRange: { start: '', end: '', uniqueDates: 0 },
      summaryPayload: null,
    };
  }

  let total = 0;
  let maxRecord = records[0];
  let minRecord = records[0];

  const unitCounts = new Map<string, number>();
  const dateMap = new Map<string, { total: number; count: number }>();
  const categoryMap = new Map<string, { total: number; count: number }>();
  const itemMap = new Map<string, { total: number; count: number }>();

  for (const record of records) {
    total += record.value;

    if (record.value > maxRecord.value) maxRecord = record;
    if (record.value < minRecord.value) minRecord = record;

    if (record.unit) {
      unitCounts.set(record.unit, (unitCounts.get(record.unit) ?? 0) + 1);
    }

    const dEntry = dateMap.get(record.date);
    if (dEntry) {
      dEntry.total += record.value;
      dEntry.count += 1;
    } else {
      dateMap.set(record.date, { total: record.value, count: 1 });
    }

    const cEntry = categoryMap.get(record.category);
    if (cEntry) {
      cEntry.total += record.value;
      cEntry.count += 1;
    } else {
      categoryMap.set(record.category, { total: record.value, count: 1 });
    }

    const iEntry = itemMap.get(record.item);
    if (iEntry) {
      iEntry.total += record.value;
      iEntry.count += 1;
    } else {
      itemMap.set(record.item, { total: record.value, count: 1 });
    }
  }

  const sortedUnits = Array.from(unitCounts.entries()).sort((a, b) => b[1] - a[1]);
  const primaryUnit = sortedUnits[0]?.[0] ?? '元';
  const units = sortedUnits.map(([u]) => u);
  const hasMixedUnits = units.length > 1;

  const roundedTotal = round2(total);
  const average = round2(total / count);

  const dailySeries: DailyAggregate[] = Array.from(dateMap.entries())
    .map(([date, agg]) => ({
      date,
      total: round2(agg.total),
      count: agg.count,
      sharePercent: total > 0 ? round2((agg.total / total) * 100) : 0,
    }))
    .sort((a, b) => compareDateStrings(a.date, b.date));

  const categorySeries: CategoryAggregate[] = Array.from(categoryMap.entries())
    .map(([category, agg]) => ({
      category,
      total: round2(agg.total),
      count: agg.count,
      sharePercent: total > 0 ? round2((agg.total / total) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const itemSeries: ItemAggregate[] = Array.from(itemMap.entries())
    .map(([item, agg]) => ({
      item,
      total: round2(agg.total),
      count: agg.count,
      sharePercent: total > 0 ? round2((agg.total / total) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  let pieSeries: ItemAggregate[];
  if (itemSeries.length <= 10) {
    pieSeries = itemSeries;
  } else {
    const topNine = itemSeries.slice(0, 9);
    const rest = itemSeries.slice(9);
    const restTotal = round2(rest.reduce((acc, entry) => acc + entry.total, 0));
    const restCount = rest.reduce((acc, entry) => acc + entry.count, 0);
    const restShare = total > 0 ? round2((restTotal / total) * 100) : 0;
    pieSeries = [
      ...topNine,
      {
        item: `其他（${rest.length} 項）`,
        total: restTotal,
        count: restCount,
        sharePercent: restShare,
      },
    ];
  }

  const dateRange = {
    start: dailySeries[0]?.date ?? '',
    end: dailySeries[dailySeries.length - 1]?.date ?? '',
    uniqueDates: dailySeries.length,
  };

  const maxSummary = {
    value: round2(maxRecord.value),
    item: maxRecord.item,
    category: maxRecord.category,
    date: maxRecord.date,
  };

  const minSummary = {
    value: round2(minRecord.value),
    item: minRecord.item,
    category: minRecord.category,
    date: minRecord.date,
  };

  return {
    count,
    total: roundedTotal,
    average,
    max: { ...maxSummary, unit: maxRecord.unit || primaryUnit },
    min: { ...minSummary, unit: minRecord.unit || primaryUnit },
    unit: primaryUnit,
    hasMixedUnits,
    units,
    dailySeries,
    categorySeries,
    itemSeries,
    pieSeries,
    dateRange,
    summaryPayload: {
      selectedCategory,
      unit: primaryUnit,
      hasMixedUnits,
      count,
      total: roundedTotal,
      average,
      max: maxSummary,
      min: minSummary,
      dateRange,
      categoryBreakdown: categorySeries,
      topItems: itemSeries.slice(0, 8),
    },
  };
}
