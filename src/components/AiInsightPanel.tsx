import { AlertCircle, Info, Loader2, Sparkles } from 'lucide-react';
import type { AiInsightResult, DashboardAnalytics } from '../types';
import { formatNumber, formatWithUnit } from '../utils/analytics';

export const MIN_RECORDS_FOR_AI = 3;
export const INSUFFICIENT_DATA_MESSAGE = '資料筆數不足（少於 3 筆），無法進行可靠解讀';

interface AiInsightPanelProps {
  analytics: DashboardAnalytics;
  selectedCategory: string;
  dateFilterLabel?: string;
  insight: AiInsightResult | null;
  loading: boolean;
  error: string | null;
  insufficientNotice: boolean;
  onGenerate: () => void;
}

export function AiInsightPanel({
  analytics,
  selectedCategory,
  dateFilterLabel,
  insight,
  loading,
  error,
  insufficientNotice,
  onGenerate,
}: AiInsightPanelProps) {
  const hasAnyData = analytics.count > 0 && analytics.summaryPayload !== null;
  const isInsufficient = analytics.count < MIN_RECORDS_FOR_AI;

  return (
    <section
      id="ai-insight"
      aria-label="AI 解讀分析"
      className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 min-w-0"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
            AI 消費解讀
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span>篩選分類：{selectedCategory}</span>
            {dateFilterLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">日期：{dateFilterLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">共 {formatNumber(analytics.count, 0)} 筆</span>
            {hasAnyData && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  合計 {formatWithUnit(analytics.total, analytics.unit)}
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onGenerate}
          disabled={!hasAnyData || loading}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 active:bg-teal-900 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
          ) : (
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{loading ? 'AI 分析中...' : insight ? '重新 AI 解讀' : 'AI 解讀'}</span>
        </button>
      </div>

      <div className="mt-4 pt-4 border-t border-slate-100">
        {loading ? (
          <div className="space-y-3 animate-pulse" aria-live="polite">
            <div className="h-3.5 bg-slate-200 rounded w-20" />
            <div className="space-y-2">
              <div className="h-4 bg-slate-200 rounded w-full" />
              <div className="h-4 bg-slate-200 rounded w-11/12" />
              <div className="h-4 bg-slate-100 rounded w-4/5" />
            </div>
            <div className="pt-2 space-y-2">
              <div className="h-3.5 bg-slate-200 rounded w-28" />
              <div className="h-4 bg-slate-100 rounded w-3/4" />
            </div>
          </div>
        ) : isInsufficient || insufficientNotice ? (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-2.5 text-sm text-amber-800 bg-amber-50/70 border border-amber-200/80 rounded-lg p-3.5"
          >
            <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">{INSUFFICIENT_DATA_MESSAGE}</p>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 text-sm text-rose-700 bg-rose-50/70 border border-rose-200/80 rounded-lg p-3.5"
          >
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">{error}</p>
          </div>
        ) : insight ? (
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 tracking-wide mb-1.5">
                重點摘要
              </h3>
              <p className="text-[15px] leading-7 text-slate-800 whitespace-pre-line">
                {insight.summary}
              </p>
            </div>

            <div className="pt-3.5 border-t border-slate-100">
              <h3 className="text-xs font-semibold text-teal-800 tracking-wide mb-1.5">
                支出觀察提醒
              </h3>
              <p className="text-[15px] leading-7 text-slate-700 whitespace-pre-line">
                {insight.reminder}
              </p>
            </div>

            <p className="pt-3 border-t border-slate-100 text-xs text-slate-500">
              ※ 本解讀由 AI 依統計摘要生成，請自行核對圖表數據
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-500 leading-relaxed">
            點擊「AI 解讀」，系統將僅傳送目前畫面上篩選後的統計摘要（筆數、總和、平均、最大／最小值、各分類及前幾大項目合計）至伺服器端模型，固定輸出「重點摘要」與「支出觀察提醒」。
          </p>
        )}
      </div>
    </section>
  );
}
