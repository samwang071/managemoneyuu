export interface ExpenseRecord {
  id: number;
  date: string;
  category: string;
  item: string;
  value: number;
  unit: string;
}

export interface DailyAggregate {
  date: string;
  total: number;
  count: number;
  sharePercent: number;
}

export interface CategoryAggregate {
  category: string;
  total: number;
  count: number;
  sharePercent: number;
}

export interface ItemAggregate {
  item: string;
  total: number;
  count: number;
  sharePercent: number;
}

export interface ExtremeRecordSummary {
  value: number;
  item: string;
  category: string;
  date: string;
}

export interface ExpenseSummaryPayload {
  selectedCategory: string;
  unit: string;
  hasMixedUnits: boolean;
  count: number;
  total: number;
  average: number;
  max: ExtremeRecordSummary;
  min: ExtremeRecordSummary;
  dateRange: {
    start: string;
    end: string;
    uniqueDates: number;
  };
  categoryBreakdown: CategoryAggregate[];
  topItems: ItemAggregate[];
}

export interface DashboardAnalytics {
  count: number;
  total: number;
  average: number;
  max: (ExtremeRecordSummary & { unit: string }) | null;
  min: (ExtremeRecordSummary & { unit: string }) | null;
  unit: string;
  hasMixedUnits: boolean;
  units: string[];
  dailySeries: DailyAggregate[];
  categorySeries: CategoryAggregate[];
  itemSeries: ItemAggregate[];
  pieSeries: ItemAggregate[];
  dateRange: {
    start: string;
    end: string;
    uniqueDates: number;
  };
  summaryPayload: ExpenseSummaryPayload | null;
}

export interface AiInsightResult {
  summary: string;
  reminder: string;
}
