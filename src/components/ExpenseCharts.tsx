import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardAnalytics } from '../types';
import { formatCompactAxis, formatNumber, formatWithUnit } from '../utils/analytics';

interface ExpenseChartsProps {
  analytics: DashboardAnalytics;
  selectedCategory: string;
  loading: boolean;
}

const CHART_PALETTE = [
  '#0F766E',
  '#2563EB',
  '#D97706',
  '#E11D48',
  '#059669',
  '#4F46E5',
  '#0891B2',
  '#EA580C',
  '#7C3AED',
  '#64748B',
];

function formatShortDateTick(dateStr: string): string {
  const isoMatch = dateStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return `${isoMatch[2].padStart(2, '0')}/${isoMatch[3].padStart(2, '0')}`;
  }
  return dateStr.length > 8 ? `${dateStr.slice(0, 8)}…` : dateStr;
}

function truncateLabel(label: string, maxLen = 6): string {
  return label.length > maxLen ? `${label.slice(0, maxLen)}…` : label;
}

export function ExpenseCharts({ analytics, selectedCategory, loading }: ExpenseChartsProps) {
  const [activePieIndex, setActivePieIndex] = useState<number | null>(null);
  const unit = analytics.unit || '元';

  if (loading) {
    return (
      <section aria-label="圖表載入中" className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
        <div className="lg:col-span-2 bg-white border border-slate-200/90 rounded-xl p-5 animate-pulse">
          <div className="h-5 w-44 bg-slate-200 rounded mb-4" />
          <div className="h-[260px] bg-slate-100 rounded-lg" />
        </div>
        <div className="bg-white border border-slate-200/90 rounded-xl p-5 animate-pulse">
          <div className="h-5 w-40 bg-slate-200 rounded mb-4" />
          <div className="h-[260px] bg-slate-100 rounded-lg" />
        </div>
        <div className="bg-white border border-slate-200/90 rounded-xl p-5 animate-pulse">
          <div className="h-5 w-40 bg-slate-200 rounded mb-4" />
          <div className="h-[260px] bg-slate-100 rounded-lg" />
        </div>
      </section>
    );
  }

  if (analytics.count === 0) {
    return null;
  }

  const shouldAngleCategories = analytics.categorySeries.length > 4;
  const activePieItem =
    activePieIndex !== null && analytics.pieSeries[activePieIndex]
      ? analytics.pieSeries[activePieIndex]
      : null;

  return (
    <section
      id="charts"
      aria-label="視覺化圖表"
      className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5"
    >
      {/* Chart 1: Daily trend line chart */}
      <article className="lg:col-span-2 bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 mb-3">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
            每日消費金額趨勢
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            共 {formatNumber(analytics.dailySeries.length, 0)} 個消費日期 · 總額{' '}
            {formatWithUnit(analytics.total, unit)}
          </p>
        </div>

        {/* Clear horizontal Y-axis title & unit above the Y-axis ticks */}
        <p className="text-xs font-medium text-slate-600 mb-1.5 pl-1">
          金額（{unit}）
        </p>

        <div className="w-full h-[250px] sm:h-[290px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={analytics.dailySeries}
              margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={formatShortDateTick}
                tick={{ fontSize: 12, fill: '#64748B' }}
                tickLine={false}
                axisLine={{ stroke: '#CBD5E1' }}
                minTickGap={20}
              />
              <YAxis
                tickFormatter={formatCompactAxis}
                tick={{ fontSize: 12, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                width={56}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const point = payload[0].payload as {
                    date: string;
                    total: number;
                    count: number;
                    sharePercent: number;
                  };
                  return (
                    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs space-y-1">
                      <p className="font-semibold text-slate-900">{point.date}</p>
                      <p className="font-mono tabular-nums text-teal-700 font-medium">
                        當日合計：{formatWithUnit(point.total, unit)}
                      </p>
                      <p className="font-mono tabular-nums text-slate-600">
                        佔篩選總額：{formatNumber(point.sharePercent, 1)}% · {point.count} 筆
                      </p>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="total"
                name={`當日合計（${unit}）`}
                stroke="#0F766E"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#0F766E', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#0F766E', stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Clear X-axis title */}
        <p className="mt-1 text-center text-xs font-medium text-slate-600">
          消費日期（月／日）
        </p>
      </article>

      {/* Chart 2: Category comparison bar chart */}
      <article className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 min-w-0 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 mb-3">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
            各分類消費金額比較
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {selectedCategory === '全部'
              ? `共 ${analytics.categorySeries.length} 個分類`
              : `篩選分類：${selectedCategory}`}
          </p>
        </div>

        {/* Clear horizontal Y-axis title & unit */}
        <p className="text-xs font-medium text-slate-600 mb-1.5 pl-1">
          金額（{unit}）
        </p>

        <div className="w-full h-[260px] sm:h-[290px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={analytics.categorySeries}
              margin={{
                top: 8,
                right: 14,
                left: 4,
                bottom: shouldAngleCategories ? 22 : 8,
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="category"
                interval={0}
                tickFormatter={(val) => truncateLabel(String(val), 6)}
                angle={shouldAngleCategories ? -22 : 0}
                textAnchor={shouldAngleCategories ? 'end' : 'middle'}
                height={shouldAngleCategories ? 48 : 30}
                tick={{ fontSize: 12, fill: '#475569' }}
                tickLine={false}
                axisLine={{ stroke: '#CBD5E1' }}
              />
              <YAxis
                tickFormatter={formatCompactAxis}
                tick={{ fontSize: 12, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                width={56}
              />
              <Tooltip
                cursor={{ fill: '#F1F5F9' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const entry = payload[0].payload as {
                    category: string;
                    total: number;
                    count: number;
                    sharePercent: number;
                  };
                  return (
                    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs space-y-1">
                      <p className="font-semibold text-slate-900">{entry.category}</p>
                      <p className="font-mono tabular-nums text-slate-900 font-medium">
                        分類合計：{formatWithUnit(entry.total, unit)}
                      </p>
                      <p className="font-mono tabular-nums text-slate-600">
                        佔篩選總額：{formatNumber(entry.sharePercent, 1)}% · {entry.count} 筆
                      </p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="total" name={`分類合計（${unit}）`} radius={[6, 6, 0, 0]} maxBarSize={52}>
                {analytics.categorySeries.map((entry, idx) => (
                  <Cell key={entry.category} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Clear X-axis title */}
        <p className="mt-1 text-center text-xs font-medium text-slate-600">
          消費分類
        </p>
      </article>

      {/* Chart 3: Item share pie chart with portrait-mobile-safe structured legend */}
      <article className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 min-w-0 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 mb-3">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
            各項目消費佔比
          </h2>
          <p className="text-xs text-slate-500 tabular-nums">
            共 {formatNumber(analytics.itemSeries.length, 0)} 個項目 · 單位：{unit}
          </p>
        </div>

        <div className="relative w-full h-[210px] sm:h-[235px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={analytics.pieSeries}
                dataKey="total"
                nameKey="item"
                cx="50%"
                cy="50%"
                innerRadius="52%"
                outerRadius="84%"
                paddingAngle={analytics.pieSeries.length > 1 ? 1.5 : 0}
                onMouseEnter={(_, index) => setActivePieIndex(index)}
                onMouseLeave={() => setActivePieIndex(null)}
                onClick={(_, index) =>
                  setActivePieIndex((prev) => (prev === index ? null : index))
                }
              >
                {analytics.pieSeries.map((entry, idx) => (
                  <Cell
                    key={entry.item}
                    fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                    fillOpacity={activePieIndex === null || activePieIndex === idx ? 1 : 0.4}
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                    className="cursor-pointer outline-none"
                  />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const entry = payload[0].payload as {
                    item: string;
                    total: number;
                    count: number;
                    sharePercent: number;
                  };
                  return (
                    <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3.5 py-2.5 text-xs space-y-1">
                      <p className="font-semibold text-slate-900">{entry.item}</p>
                      <p className="font-mono tabular-nums text-slate-900 font-medium">
                        金額：{formatWithUnit(entry.total, unit)}
                      </p>
                      <p className="font-mono tabular-nums text-slate-600">
                        佔比：{formatNumber(entry.sharePercent, 1)}% · {entry.count} 筆
                      </p>
                    </div>
                  );
                }}
              />
            </PieChart>
          </ResponsiveContainer>

          {/* Center readout inside donut ring */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            <span className="text-[11px] text-slate-500 max-w-[110px] truncate">
              {activePieItem ? activePieItem.item : '篩選總計'}
            </span>
            <span className="mt-0.5 font-mono tabular-nums text-sm sm:text-base font-semibold text-slate-900">
              {activePieItem
                ? `${formatNumber(activePieItem.sharePercent, 1)}%`
                : formatNumber(analytics.total, 0)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-500">
              {activePieItem ? formatWithUnit(activePieItem.total, unit) : unit}
            </span>
          </div>
        </div>

        {/* Mobile-portrait-optimized legend: single column, full wrapping labels, zero overlap/clipping */}
        <ul className="mt-3 pt-3 border-t border-slate-100 divide-y divide-slate-100/80">
          {analytics.pieSeries.map((entry, idx) => {
            const isHighlighted = activePieIndex === idx;
            return (
              <li key={entry.item} className="min-w-0">
                <button
                  type="button"
                  onMouseEnter={() => setActivePieIndex(idx)}
                  onMouseLeave={() => setActivePieIndex(null)}
                  onClick={() => setActivePieIndex((prev) => (prev === idx ? null : idx))}
                  className={`w-full text-left flex items-start justify-between gap-3 py-2 px-2 rounded-md transition-colors cursor-pointer ${
                    isHighlighted ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0 mt-1"
                      style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                      aria-hidden="true"
                    />
                    <span className="text-xs sm:text-[13px] text-slate-800 leading-snug break-words">
                      {entry.item}
                    </span>
                  </div>
                  <div className="shrink-0 text-right leading-snug">
                    <span className="block font-mono tabular-nums text-xs sm:text-[13px] font-semibold text-slate-900 whitespace-nowrap">
                      {formatNumber(entry.sharePercent, 1)}%
                    </span>
                    <span className="block font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                      {formatWithUnit(entry.total, unit)}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </article>
    </section>
  );
}
