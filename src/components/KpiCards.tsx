import type { DashboardAnalytics } from '../types';
import { formatNumber, formatWithUnit } from '../utils/analytics';

interface KpiCardsProps {
  analytics: DashboardAnalytics;
  selectedCategory: string;
  loading: boolean;
}

export function KpiCards({ analytics, selectedCategory, loading }: KpiCardsProps) {
  if (loading) {
    return (
      <section aria-label="統計摘要載入中" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 animate-pulse"
          >
            <div className="h-3.5 w-20 bg-slate-200 rounded mb-3" />
            <div className="h-7 w-28 bg-slate-200 rounded mb-2.5" />
            <div className="h-3 w-24 bg-slate-100 rounded" />
          </div>
        ))}
      </section>
    );
  }

  const unitLabel = analytics.unit || '元';
  const scopeText = selectedCategory === '全部' ? '全部分類' : `分類：${selectedCategory}`;

  const cards = [
    {
      label: '總筆數',
      value: `${formatNumber(analytics.count, 0)} 筆`,
      subtext:
        analytics.dateRange.uniqueDates > 0
          ? `${scopeText} · ${analytics.dateRange.uniqueDates} 個日期`
          : scopeText,
    },
    {
      label: '總金額',
      value: formatWithUnit(analytics.total, unitLabel),
      subtext: analytics.hasMixedUnits
        ? `含多種單位（${analytics.units.join(' / ')}）`
        : analytics.dateRange.start && analytics.dateRange.end
          ? `${analytics.dateRange.start} 至 ${analytics.dateRange.end}`
          : '加總金額',
    },
    {
      label: '平均金額',
      value: formatWithUnit(analytics.average, unitLabel),
      subtext: analytics.min
        ? `最低單筆 ${formatWithUnit(analytics.min.value, analytics.min.unit)}`
        : '單筆消費平均',
    },
    {
      label: '最高單筆金額',
      value: analytics.max
        ? formatWithUnit(analytics.max.value, analytics.max.unit)
        : formatWithUnit(0, unitLabel),
      subtext: analytics.max
        ? `${analytics.max.item} · ${analytics.max.date}`
        : '尚無紀錄',
    },
  ];

  return (
    <section
      id="overview"
      aria-label="核心統計指標"
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
    >
      {cards.map((card) => (
        <article
          key={card.label}
          className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-5 min-w-0 flex flex-col justify-between"
        >
          <p className="text-xs sm:text-[13px] font-medium text-slate-500">{card.label}</p>
          <p className="mt-2 font-mono tabular-nums text-lg sm:text-2xl font-semibold text-slate-900 tracking-tight break-words">
            {card.value}
          </p>
          <p className="mt-2 text-xs text-slate-500 truncate" title={card.subtext}>
            {card.subtext}
          </p>
        </article>
      ))}
    </section>
  );
}
