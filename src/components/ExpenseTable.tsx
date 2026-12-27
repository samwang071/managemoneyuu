import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { ExpenseRecord } from '../types';
import { formatNumber } from '../utils/analytics';

interface ExpenseTableProps {
  records: ExpenseRecord[];
  selectedCategory: string;
}

export function ExpenseTable({ records, selectedCategory }: ExpenseTableProps) {
  const [expanded, setExpanded] = useState(false);

  if (records.length === 0) {
    return null;
  }

  const visibleRecords = expanded ? records : records.slice(0, 8);
  const canToggle = records.length > 8;

  return (
    <section
      id="records"
      aria-label="消費明細列表"
      className="bg-white border border-slate-200/90 rounded-xl overflow-hidden min-w-0"
    >
      <div className="px-4 py-4 sm:px-6 flex items-baseline justify-between gap-3 border-b border-slate-100">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 tracking-tight">
          目前篩選消費明細
        </h2>
        <p className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
          {selectedCategory} · {formatNumber(records.length, 0)} 筆
        </p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr className="bg-slate-50/80 border-b border-slate-200/80 text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4 sm:px-6 whitespace-nowrap">日期</th>
              <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">分類</th>
              <th className="py-2.5 px-3 sm:px-4 whitespace-nowrap">項目</th>
              <th className="py-2.5 px-4 sm:px-6 text-right whitespace-nowrap">金額</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRecords.map((record) => (
              <tr key={record.id} className="hover:bg-slate-50/70 transition-colors">
                <td className="py-2.5 px-4 sm:px-6 font-mono tabular-nums text-xs sm:text-sm text-slate-600 whitespace-nowrap">
                  {record.date}
                </td>
                <td className="py-2.5 px-3 sm:px-4 text-slate-700 whitespace-nowrap">
                  {record.category}
                </td>
                <td className="py-2.5 px-3 sm:px-4 text-slate-900 font-medium min-w-[120px]">
                  {record.item}
                </td>
                <td className="py-2.5 px-4 sm:px-6 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                  {formatNumber(record.value)} <span className="text-slate-500 text-xs">{record.unit}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canToggle && (
        <div className="px-4 py-3 sm:px-6 border-t border-slate-100 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
                <span>收合明細</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
                <span>顯示全部 {formatNumber(records.length, 0)} 筆明細</span>
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}
