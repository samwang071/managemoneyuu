import { AlertOctagon, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { DashboardAnalytics } from '../types';
import { formatNumber, formatWithUnit } from '../utils/analytics';

interface BudgetProgressCardProps {
  analytics: DashboardAnalytics;
  selectedCategory: string;
  dateFilterLabel?: string;
  budgetInput: string;
  onBudgetInputChange: (value: string) => void;
  loading: boolean;
}

export function BudgetProgressCard({
  analytics,
  selectedCategory,
  dateFilterLabel,
  budgetInput,
  onBudgetInputChange,
  loading,
}: BudgetProgressCardProps) {
  if (loading) {
    return (
      <section
        aria-label="預算進度載入中"
        className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 animate-pulse"
      >
        <div className="h-5 w-36 bg-slate-200 rounded mb-3" />
        <div className="h-3 w-full bg-slate-100 rounded-full mb-3" />
        <div className="h-4 w-48 bg-slate-100 rounded" />
      </section>
    );
  }

  const unit = analytics.unit || '元';
  const parsedBudget = Number(budgetInput.replace(/,/g, '').trim());
  const isValidBudget = Number.isFinite(parsedBudget) && parsedBudget > 0;

  const usagePercent = isValidBudget ? (analytics.total / parsedBudget) * 100 : 0;
  const clampedWidth = Math.min(Math.max(usagePercent, 0), 100);
  const remaining = isValidBudget ? parsedBudget - analytics.total : 0;

  let statusLabel = '未設定';
  let statusTextClass = 'text-slate-500';
  let barColorClass = 'bg-slate-300';
  let StatusIcon = CheckCircle2;

  if (isValidBudget) {
    if (usagePercent < 80) {
      statusLabel = '安全';
      statusTextClass = 'text-emerald-700';
      barColorClass = 'bg-emerald-600';
      StatusIcon = CheckCircle2;
    } else if (usagePercent <= 100) {
      statusLabel = '接近上限';
      statusTextClass = 'text-amber-700';
      barColorClass = 'bg-amber-500';
      StatusIcon = AlertTriangle;
    } else {
      statusLabel = '已超支';
      statusTextClass = 'text-rose-700';
      barColorClass = 'bg-rose-600';
      StatusIcon = AlertOctagon;
    }
  }

  return (
    <section
      id="budget"
      aria-label="預算目標設定與使用進度"
      className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
            預算目標設定
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span>計算範圍：{selectedCategory}</span>
            {dateFilterLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">日期：{dateFilterLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>綠 &lt; 80% / 橘 80%–100% / 紅 &gt; 100%</span>
          </div>
        </div>

        <div className="w-full sm:w-56 shrink-0">
          <label
            htmlFor="budget-limit-input"
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            預算上限（{unit}）
          </label>
          <div className="relative">
            <input
              id="budget-limit-input"
              type="number"
              inputMode="decimal"
              min="1"
              step="100"
              value={budgetInput}
              onChange={(e) => onBudgetInputChange(e.target.value)}
              placeholder="輸入預算上限"
              className="w-full min-h-[44px] pl-3.5 pr-12 py-2 text-sm font-mono tabular-nums text-slate-900 bg-slate-50/60 border border-slate-300 rounded-lg focus:bg-white focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 transition-colors"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">
              {unit}
            </span>
          </div>
        </div>
      </div>

      {/* Progress Bar & Metrics */}
      <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-medium text-slate-700">預算使用率</span>
            <span className="font-mono tabular-nums text-lg sm:text-xl font-semibold text-slate-900">
              {isValidBudget ? `${formatNumber(usagePercent, 1)}%` : '—'}
            </span>
          </div>

          <div className={`inline-flex items-center gap-1.5 text-sm font-semibold ${statusTextClass}`}>
            {isValidBudget && <StatusIcon className="w-4 h-4 shrink-0" aria-hidden="true" />}
            <span>{statusLabel}</span>
          </div>
        </div>

        <div
          role="progressbar"
          aria-label="預算使用率進度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={isValidBudget ? Math.round(usagePercent) : 0}
          className="relative w-full h-3 bg-slate-100 rounded-full overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
            style={{ width: `${clampedWidth}%` }}
          />
          {/* 80% warning threshold subtle marker */}
          <div
            aria-hidden="true"
            title="80% 警戒線"
            className="absolute top-0 bottom-0 left-[80%] w-px bg-slate-400/70"
          />
        </div>

        {isValidBudget ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs sm:text-sm">
            <p className="text-slate-600 font-mono tabular-nums">
              已花費{' '}
              <span className="font-semibold text-slate-900">
                {formatWithUnit(analytics.total, unit)}
              </span>{' '}
              / 上限 {formatWithUnit(parsedBudget, unit)}
            </p>
            <p className={`font-mono tabular-nums font-medium ${remaining < 0 ? 'text-rose-700' : 'text-slate-700'}`}>
              {remaining >= 0
                ? `剩餘預算：${formatWithUnit(remaining, unit)}`
                : `已超支：${formatWithUnit(Math.abs(remaining), unit)}`}
            </p>
          </div>
        ) : (
          <p className="text-xs text-amber-700">
            請輸入大於 0 的預算上限金額以計算預算使用率與剩餘額度。
          </p>
        )}
      </div>
    </section>
  );
}
