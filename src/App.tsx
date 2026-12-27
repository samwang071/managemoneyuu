import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Download,
  FilterX,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import type { AiInsightResult, ExpenseRecord, ExpenseSummaryPayload } from './types';
import { parseExpenseCsv } from './utils/csv';
import { computeDashboardAnalytics, formatNumber, normalizeIsoDate } from './utils/analytics';
import { KpiCards } from './components/KpiCards';
import { BudgetProgressCard } from './components/BudgetProgressCard';
import { AiInsightPanel, MIN_RECORDS_FOR_AI } from './components/AiInsightPanel';
import { ExpenseCharts } from './components/ExpenseCharts';
import { ExpenseTable } from './components/ExpenseTable';

const DEFAULT_CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vT9AblVSHp_hw6HgSdVZXQCI3wu_xaN5-aLJIfdnEL-P7ONEFzbKfJYDlMf2ROwlylCsKl2xie4Smhm/pub?output=csv';
const ALL_CATEGORIES = '全部';
const AUTO_REFRESH_INTERVAL_MS = 60_000;
const DEFAULT_BUDGET_LIMIT = '5000';

function formatFullTimestamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function filterRecordsByCriteria(
  records: ExpenseRecord[],
  category: string,
  startDate: string,
  endDate: string,
): ExpenseRecord[] {
  return records.filter((record) => {
    if (category !== ALL_CATEGORIES && record.category !== category) {
      return false;
    }
    if (startDate || endDate) {
      const normalized = normalizeIsoDate(record.date);
      if (!normalized) return false;
      if (startDate && normalized < startDate) return false;
      if (endDate && normalized > endDate) return false;
    }
    return true;
  });
}

export default function App() {
  const [csvUrl, setCsvUrl] = useState<string>(DEFAULT_CSV_URL);
  const [loadedUrl, setLoadedUrl] = useState<string>('');
  const [records, setRecords] = useState<ExpenseRecord[]>([]);
  const [skippedRows, setSkippedRows] = useState<number>(0);
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORIES);
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [lastUpdated, setLastUpdated] = useState<string>('');

  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState<boolean>(true);
  const [budgetInput, setBudgetInput] = useState<string>(DEFAULT_BUDGET_LIMIT);

  const [csvLoading, setCsvLoading] = useState<boolean>(false);
  const [backgroundRefreshing, setBackgroundRefreshing] = useState<boolean>(false);
  const [refreshStatusNotice, setRefreshStatusNotice] = useState<string>('');
  const [csvError, setCsvError] = useState<string | null>(null);

  const [aiInsight, setAiInsight] = useState<AiInsightResult | null>(null);
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiInsufficientNotice, setAiInsufficientNotice] = useState<boolean>(false);

  const aiAbortRef = useRef<AbortController | null>(null);
  const csvAbortRef = useRef<AbortController | null>(null);
  const isFetchingCsvRef = useRef<boolean>(false);
  const csvUrlRef = useRef<string>(DEFAULT_CSV_URL);
  const loadedUrlRef = useRef<string>('');
  const lastRawCsvRef = useRef<string>('');
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    csvUrlRef.current = csvUrl;
  }, [csvUrl]);

  const dateBounds = useMemo(() => {
    let min = '';
    let max = '';
    for (const record of records) {
      const iso = normalizeIsoDate(record.date);
      if (!iso) continue;
      if (!min || iso < min) min = iso;
      if (!max || iso > max) max = iso;
    }
    return { min, max };
  }, [records]);

  const categories = useMemo(() => {
    const allNames = new Set<string>();
    const countsInDateRange = new Map<string, number>();

    for (const record of records) {
      allNames.add(record.category);
    }

    const dateFiltered = filterRecordsByCriteria(records, ALL_CATEGORIES, startDate, endDate);
    for (const record of dateFiltered) {
      countsInDateRange.set(record.category, (countsInDateRange.get(record.category) ?? 0) + 1);
    }

    return Array.from(allNames)
      .map((name) => [name, countsInDateRange.get(name) ?? 0] as const)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'));
  }, [records, startDate, endDate]);

  const dateFilteredCount = useMemo(
    () => filterRecordsByCriteria(records, ALL_CATEGORIES, startDate, endDate).length,
    [records, startDate, endDate],
  );

  const filteredRecords = useMemo(
    () => filterRecordsByCriteria(records, selectedCategory, startDate, endDate),
    [records, selectedCategory, startDate, endDate],
  );

  const analytics = useMemo(
    () => computeDashboardAnalytics(filteredRecords, selectedCategory),
    [filteredRecords, selectedCategory],
  );

  const hasActiveFilters =
    selectedCategory !== ALL_CATEGORIES || startDate !== '' || endDate !== '';
  const isInvalidDateOrder = Boolean(startDate && endDate && startDate > endDate);

  const dateFilterLabel = useMemo(() => {
    if (startDate && endDate) return `${startDate} 至 ${endDate}`;
    if (startDate) return `${startDate} 起`;
    if (endDate) return `至 ${endDate}`;
    return undefined;
  }, [startDate, endDate]);

  const clearAiState = useCallback(() => {
    aiAbortRef.current?.abort();
    setAiInsight(null);
    setAiError(null);
    setAiLoading(false);
    setAiInsufficientNotice(false);
  }, []);

  const flashNotice = useCallback((message: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setRefreshStatusNotice(message);
    noticeTimerRef.current = window.setTimeout(() => {
      setRefreshStatusNotice('');
      noticeTimerRef.current = null;
    }, 3500);
  }, []);

  const requestAiInsight = useCallback(async (summaryPayload: ExpenseSummaryPayload) => {
    if (summaryPayload.count < MIN_RECORDS_FOR_AI) {
      aiAbortRef.current?.abort();
      setAiInsight(null);
      setAiError(null);
      setAiLoading(false);
      setAiInsufficientNotice(true);
      return;
    }

    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiLoading(true);
    setAiError(null);
    setAiInsight(null);
    setAiInsufficientNotice(false);

    try {
      const response = await fetch('/api/ai-insight', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(summaryPayload),
        signal: controller.signal,
      });

      const data = (await response.json().catch(() => ({}))) as {
        summary?: string;
        reminder?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(data.error || `AI 解讀失敗（HTTP ${response.status}）。`);
      }

      if (!data.summary || !data.reminder) {
        throw new Error('伺服器未回傳完整格式的分析內容，請稍後再試。');
      }

      setAiInsight({ summary: data.summary, reminder: data.reminder });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setAiError(error instanceof Error ? error.message : '呼叫 AI 解讀時發生錯誤。');
    } finally {
      if (aiAbortRef.current === controller) {
        setAiLoading(false);
      }
    }
  }, []);

  const loadCsvData = useCallback(
    async (
      rawInputUrl: string,
      options?: { background?: boolean; triggerLabel?: string },
    ) => {
      const trimmedUrl = rawInputUrl.trim();
      const isBackground = Boolean(options?.background);
      const triggerLabel = options?.triggerLabel ?? (isBackground ? '背景自動更新中...' : '');

      if (!trimmedUrl) {
        if (!isBackground) {
          setCsvError('請先輸入有效的 CSV 網址。');
        }
        return;
      }

      if (isBackground && isFetchingCsvRef.current) {
        return;
      }

      csvAbortRef.current?.abort();
      const controller = new AbortController();
      csvAbortRef.current = controller;
      isFetchingCsvRef.current = true;

      if (isBackground) {
        setBackgroundRefreshing(true);
        setRefreshStatusNotice(triggerLabel);
      } else {
        clearAiState();
        setCsvLoading(true);
        setCsvError(null);
        setRefreshStatusNotice('正在載入最新資料...');
      }

      try {
        const proxyUrl = `/api/fetch-csv?url=${encodeURIComponent(trimmedUrl)}&t=${Date.now()}`;
        const response = await fetch(proxyUrl, {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (!response.ok) {
          const errPayload = (await response.json().catch(() => null)) as {
            error?: string;
            statusCode?: number;
          } | null;
          const statusLabel = errPayload?.statusCode ?? response.status;
          const baseMessage =
            errPayload?.error || '讀取 CSV 失敗，請確認網址是否公開可存取。';
          const fullMessage = baseMessage.includes(`HTTP ${statusLabel}`)
            ? baseMessage
            : `${baseMessage}（HTTP ${statusLabel}）`;
          throw new Error(fullMessage);
        }

        const csvText = await response.text();
        const parsed = parseExpenseCsv(csvText);

        const isSameUrl = loadedUrlRef.current === trimmedUrl;
        const dataChanged = lastRawCsvRef.current !== csvText;

        setRecords(parsed.records);
        setSkippedRows(parsed.skippedRows);
        setLoadedUrl(trimmedUrl);
        loadedUrlRef.current = trimmedUrl;
        lastRawCsvRef.current = csvText;
        setCsvError(null);
        setLastUpdated(formatFullTimestamp(new Date()));

        if (!isBackground || !isSameUrl) {
          setSelectedCategory(ALL_CATEGORIES);
          setStartDate('');
          setEndDate('');
          clearAiState();
        } else {
          // Keep current filters when refreshing the same CSV; reset category only if removed
          setSelectedCategory((prev) => {
            if (prev === ALL_CATEGORIES) return prev;
            const stillExists = parsed.records.some((r) => r.category === prev);
            return stillExists ? prev : ALL_CATEGORIES;
          });
          if (dataChanged) {
            clearAiState();
          }
        }

        flashNotice(isBackground ? '已同步最新資料' : '資料載入完成');
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        const message =
          error instanceof Error ? error.message : '讀取或解析 CSV 時發生未知錯誤。';
        setCsvError(message);
        setRefreshStatusNotice('');
        if (!isBackground) {
          setRecords([]);
          setSkippedRows(0);
          setLoadedUrl('');
          loadedUrlRef.current = '';
          lastRawCsvRef.current = '';
          setLastUpdated('');
          setSelectedCategory(ALL_CATEGORIES);
          setStartDate('');
          setEndDate('');
        }
      } finally {
        if (csvAbortRef.current === controller) {
          isFetchingCsvRef.current = false;
          setCsvLoading(false);
          setBackgroundRefreshing(false);
        }
      }
    },
    [clearAiState, flashNotice],
  );

  // Initial dynamic load directly from the Google Sheets CSV URL on mount
  useEffect(() => {
    void loadCsvData(DEFAULT_CSV_URL, { background: false });
    return () => {
      csvAbortRef.current?.abort();
      aiAbortRef.current?.abort();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, [loadCsvData]);

  // 60-second automatic background refresh timer
  useEffect(() => {
    if (!autoRefreshEnabled) {
      return;
    }
    const timerId = window.setInterval(() => {
      const targetUrl = csvUrlRef.current.trim();
      if (!targetUrl) return;
      void loadCsvData(targetUrl, {
        background: true,
        triggerLabel: '背景自動更新中...',
      });
    }, AUTO_REFRESH_INTERVAL_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [autoRefreshEnabled, loadCsvData]);

  const handleLoadSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void loadCsvData(csvUrl, { background: false });
  };

  const handleImmediateRefresh = () => {
    const targetUrl = csvUrl.trim();
    if (!targetUrl) return;
    void loadCsvData(targetUrl, {
      background: records.length > 0 && loadedUrl === targetUrl,
      triggerLabel: '正在重新整理資料...',
    });
  };

  const handleCategoryChange = (nextCategory: string) => {
    setSelectedCategory(nextCategory);
    clearAiState();
  };

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    clearAiState();
  };

  const handleEndDateChange = (nextEnd: string) => {
    setEndDate(nextEnd);
    clearAiState();
  };

  const handleResetFilters = () => {
    setSelectedCategory(ALL_CATEGORIES);
    setStartDate('');
    setEndDate('');
    clearAiState();
  };

  const handleManualAiClick = () => {
    if (analytics.count < MIN_RECORDS_FOR_AI || !analytics.summaryPayload) {
      aiAbortRef.current?.abort();
      setAiInsight(null);
      setAiError(null);
      setAiLoading(false);
      setAiInsufficientNotice(true);
      return;
    }
    void requestAiInsight(analytics.summaryPayload);
  };

  const handleResetDefaultUrl = () => {
    setCsvUrl(DEFAULT_CSV_URL);
    void loadCsvData(DEFAULT_CSV_URL, { background: false });
  };

  const isBusy = csvLoading || backgroundRefreshing;

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 overflow-x-hidden">
      {/* Top Bar: Clean 3-zone contract */}
      <header className="bg-white border-b border-slate-200/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            日常消費記帳分析看板
          </a>

          <nav
            aria-label="看板區塊導覽"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#overview"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              統計摘要
            </a>
            <a
              href="#budget"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              預算進度
            </a>
            <a
              href="#ai-insight"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              AI 解讀
            </a>
            <a
              href="#charts"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              消費圖表
            </a>
            <a
              href="#records"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              消費明細
            </a>
          </nav>

          <button
            type="button"
            onClick={handleImmediateRefresh}
            disabled={isBusy || !csvUrl.trim()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 text-xs sm:text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 ${isBusy ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>立即重新整理</span>
          </button>
        </div>
      </header>

      {/* Top Sync Status Bar: Last Updated Time, Loaded Count, 60s Auto-Refresh Switch */}
      <div className="bg-slate-50/90 border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>最後更新時間：{lastUpdated || '尚未載入'}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="tabular-nums">
              目前載入筆數：<strong className="font-semibold text-slate-900">{formatNumber(records.length, 0)}</strong> 筆
              {hasActiveFilters && records.length > 0
                ? `（篩選後 ${formatNumber(filteredRecords.length, 0)} 筆）`
                : ''}
            </span>
            {(backgroundRefreshing || refreshStatusNotice) && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5 font-medium text-teal-700"
                >
                  {isBusy && <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />}
                  <span>{refreshStatusNotice || '背景更新中...'}</span>
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label
              htmlFor="auto-refresh-toggle"
              className="inline-flex items-center gap-2 min-h-[36px] cursor-pointer select-none whitespace-nowrap"
            >
              <button
                id="auto-refresh-toggle"
                type="button"
                role="switch"
                aria-checked={autoRefreshEnabled}
                onClick={() => setAutoRefreshEnabled((prev) => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 cursor-pointer ${
                  autoRefreshEnabled ? 'bg-teal-700' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                    autoRefreshEnabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
              <span className="text-xs font-medium text-slate-700">
                每 60 秒自動更新（{autoRefreshEnabled ? '開啟' : '關閉'}）
              </span>
            </label>
          </div>
        </div>
      </div>

      <main id="top" className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5 sm:space-y-6">
        {/* Data Source & Linked Filters Panel */}
        <section
          aria-label="CSV 資料來源與互動篩選"
          className="bg-white border border-slate-200/90 rounded-xl p-4 sm:p-6 min-w-0"
        >
          <form onSubmit={handleLoadSubmit} className="space-y-4">
            {/* Row 1: CSV URL + Load Button */}
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="csv-url-input" className="text-sm font-medium text-slate-700">
                    CSV 網址
                  </label>
                  {csvUrl !== DEFAULT_CSV_URL && (
                    <button
                      type="button"
                      onClick={handleResetDefaultUrl}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      恢復預設試算表網址
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="csv-url-input"
                    type="text"
                    value={csvUrl}
                    onChange={(e) => setCsvUrl(e.target.value)}
                    placeholder="貼上公開 CSV 網址（例如 Google 試算表 ?output=csv）"
                    spellCheck={false}
                    autoComplete="off"
                    className="w-full min-h-[44px] pl-3.5 pr-10 py-2.5 text-sm font-mono text-slate-900 bg-slate-50/60 border border-slate-300 rounded-lg focus:bg-white focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 transition-colors"
                  />
                  {csvUrl && (
                    <button
                      type="button"
                      onClick={() => setCsvUrl('')}
                      aria-label="清除網址"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-md cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={isBusy || !csvUrl.trim()}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {csvLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>{csvLoading ? '載入中...' : '載入資料'}</span>
              </button>
            </div>

            {/* Row 2: Linked Category + Start Date + End Date + Reset Filters */}
            <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div className="min-w-0">
                <label
                  htmlFor="category-filter"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  依分類篩選
                </label>
                <select
                  id="category-filter"
                  value={selectedCategory}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  disabled={csvLoading || records.length === 0}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-slate-100 disabled:text-slate-400 transition-colors cursor-pointer"
                >
                  <option value={ALL_CATEGORIES}>
                    全部（{formatNumber(dateFilteredCount, 0)} 筆）
                  </option>
                  {categories.map(([cat, count]) => (
                    <option key={cat} value={cat}>
                      {cat}（{formatNumber(count, 0)} 筆）
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="start-date-filter"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  開始日期
                </label>
                <input
                  id="start-date-filter"
                  type="date"
                  value={startDate}
                  min={dateBounds.min || undefined}
                  max={endDate || dateBounds.max || undefined}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  disabled={csvLoading || records.length === 0}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-slate-100 disabled:text-slate-400 transition-colors"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="end-date-filter"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  結束日期
                </label>
                <input
                  id="end-date-filter"
                  type="date"
                  value={endDate}
                  min={startDate || dateBounds.min || undefined}
                  max={dateBounds.max || undefined}
                  onChange={(e) => handleEndDateChange(e.target.value)}
                  disabled={csvLoading || records.length === 0}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/15 disabled:bg-slate-100 disabled:text-slate-400 transition-colors"
                />
              </div>

              <div className="min-w-0">
                <button
                  type="button"
                  onClick={handleResetFilters}
                  disabled={csvLoading || !hasActiveFilters}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 active:bg-slate-200 disabled:bg-slate-50 disabled:text-slate-400 disabled:border-slate-200/70 disabled:cursor-not-allowed border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FilterX className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>重置篩選</span>
                </button>
              </div>
            </div>

            {isInvalidDateOrder && (
              <div
                role="alert"
                className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-3 py-2.5"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                <span>開始日期晚於結束日期，請調整日期區間或點擊「重置篩選」。</span>
              </div>
            )}

            {/* Clean unboxed metadata strip */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>支援欄位：date、category、item、value、unit</span>
              {skippedRows > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-700 tabular-nums">
                    已略過 {skippedRows} 筆格式不完整列
                  </span>
                </>
              )}
            </div>
          </form>

          {csvError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 text-sm text-rose-700 bg-rose-50/70 border border-rose-200/80 rounded-lg p-3.5"
            >
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">{csvError}</p>
            </div>
          )}
        </section>

        {/* Empty State when no CSV records are loaded */}
        {!csvLoading && records.length === 0 ? (
          <section className="bg-white border border-slate-200/90 rounded-xl p-8 sm:p-12 text-center">
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              {csvError ? '無法載入遠端 CSV 資料' : '尚未載入任何消費資料'}
            </h2>
            <p className="mt-2 text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              {csvError
                ? '請確認上方錯誤訊息與試算表公開發布狀態，或更換其他包含 date、category、item、value、unit 欄位的 CSV 網址後重試。'
                : '請於上方輸入包含 date、category、item、value、unit 欄位的公開 CSV 網址並點擊「載入資料」，即可檢視統計指標、趨勢與佔比圖表。'}
            </p>
            <button
              type="button"
              onClick={() => void loadCsvData(csvUrl || DEFAULT_CSV_URL, { background: false })}
              className="mt-5 inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              重新載入 CSV 資料
            </button>
          </section>
        ) : !csvLoading && filteredRecords.length === 0 ? (
          <section className="bg-white border border-slate-200/90 rounded-xl p-8 sm:p-12 text-center">
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              目前篩選條件下沒有符合的消費資料
            </h2>
            <p className="mt-2 text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
              已載入 {formatNumber(records.length, 0)} 筆資料，但在分類「{selectedCategory}」
              {dateFilterLabel ? `與日期「${dateFilterLabel}」` : ''}範圍內查無紀錄。
            </p>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-5 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FilterX className="w-4 h-4" aria-hidden="true" />
              <span>重置篩選</span>
            </button>
          </section>
        ) : (
          <>
            {/* 4 KPI Summary Cards */}
            <KpiCards
              analytics={analytics}
              selectedCategory={selectedCategory}
              loading={csvLoading}
            />

            {/* Budget Target & Usage Progress Bar */}
            <BudgetProgressCard
              analytics={analytics}
              selectedCategory={selectedCategory}
              dateFilterLabel={dateFilterLabel}
              budgetInput={budgetInput}
              onBudgetInputChange={setBudgetInput}
              loading={csvLoading}
            />

            {/* Server-side Gemini AI Interpretation */}
            <AiInsightPanel
              analytics={analytics}
              selectedCategory={selectedCategory}
              dateFilterLabel={dateFilterLabel}
              insight={aiInsight}
              loading={aiLoading}
              error={aiError}
              insufficientNotice={aiInsufficientNotice}
              onGenerate={handleManualAiClick}
            />

            {/* 3 Responsive Charts: Line, Bar, Pie */}
            <ExpenseCharts
              analytics={analytics}
              selectedCategory={selectedCategory}
              loading={csvLoading}
            />

            {/* Synchronized Expense Records Table */}
            <ExpenseTable records={filteredRecords} selectedCategory={selectedCategory} />
          </>
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-4 sm:px-6 py-6 border-t border-slate-200/70 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <span>日常消費記帳分析看板</span>
        <span>每次載入皆即時抓取最新 CSV，AI 解讀於伺服器端依據統計摘要產生</span>
      </footer>
    </div>
  );
}
