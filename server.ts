import 'dotenv/config';
import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import type { AiInsightResult, ExpenseSummaryPayload } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_REDIRECTS = 10;
const MAX_CSV_BYTES = 5 * 1024 * 1024; // 5 MB
const FETCH_TIMEOUT_MS = 15000;

class CsvProxyError extends Error {
  statusCode: number;
  upstreamStatus?: number;

  constructor(message: string, statusCode = 400, upstreamStatus?: number) {
    super(message);
    this.name = 'CsvProxyError';
    this.statusCode = statusCode;
    this.upstreamStatus = upstreamStatus;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('MISSING_GEMINI_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isPrivateOrBlockedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrBlockedIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrBlockedIPv4(mapped);
    }
    return true;
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (/^fe[89ab]/.test(normalized)) return true;
  if (normalized.startsWith('ff')) return true;
  return false;
}

function isBlockedIp(ip: string): boolean {
  const ipType = net.isIP(ip);
  if (ipType === 4) return isPrivateOrBlockedIPv4(ip);
  if (ipType === 6) return isPrivateOrBlockedIPv6(ip);
  return true;
}

function isTrustedGoogleSheetsHost(hostname: string): boolean {
  return (
    hostname === 'docs.google.com' ||
    hostname === 'googleusercontent.com' ||
    hostname.endsWith('.googleusercontent.com')
  );
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new CsvProxyError('CSV 網址格式不正確，請確認是否為有效的 http:// 或 https:// 網址。', 400);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CsvProxyError('僅支援 http:// 或 https:// 協定的公開 CSV 網址。', 400);
  }

  if (parsed.username || parsed.password) {
    throw new CsvProxyError('不支援包含帳號密碼驗證資訊的網址。', 400);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new CsvProxyError('不允許讀取內部網路或本機位址。', 400);
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new CsvProxyError('不允許讀取私有或保留 IP 位址。', 400);
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    if (isTrustedGoogleSheetsHost(hostname)) {
      return parsed;
    }
    throw new CsvProxyError(`無法解析網域名稱「${hostname}」，請確認網址是否正確。`, 502);
  }

  if (!resolved.length || resolved.some((entry) => isBlockedIp(entry.address))) {
    throw new CsvProxyError('目標網址解析至受限制的內部網路位址，已拒絕連線。', 400);
  }

  return parsed;
}

function appendCacheBuster(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const timestamp = Date.now();
  const separator = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${separator}t=${timestamp}`;
}

async function fetchCsvWithSafeRedirects(initialUrl: string): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validatedUrl = await assertSafeExternalUrl(currentUrl);
    let response: Response;
    try {
      response = await fetch(validatedUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/csv, text/plain;q=0.9, */*;q=0.5',
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
          'User-Agent': 'Mozilla/5.0 (compatible; ExpenseAnalyticsDashboard/1.0)',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch (error) {
      const err = error as { name?: string; message?: string };
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new CsvProxyError('連線逾時（超過 15 秒），遠端 CSV 伺服器未回應。', 504, 504);
      }
      throw new CsvProxyError(
        `無法連線至遠端 CSV 伺服器：${err?.message || '網路錯誤'}`,
        502,
        502,
      );
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new CsvProxyError(
          `遠端伺服器回傳轉址（HTTP ${response.status}），但未提供目標網址。`,
          502,
          response.status,
        );
      }
      if (hop === MAX_REDIRECTS) {
        throw new CsvProxyError(
          `網址轉址次數超過上限（HTTP ${response.status}），無法完成 CSV 讀取。`,
          502,
          response.status,
        );
      }
      currentUrl = new URL(location, validatedUrl).toString();
      continue;
    }

    if (!response.ok) {
      throw new CsvProxyError(
        `讀取遠端 CSV 失敗（HTTP ${response.status} ${response.statusText || ''}），請確認試算表是否已發布到網路且權限公開。`.trim(),
        response.status >= 400 && response.status < 600 ? response.status : 502,
        response.status,
      );
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_CSV_BYTES) {
      throw new CsvProxyError('CSV 檔案超過 5 MB 上限，請縮小資料範圍後重試。', 413, 413);
    }

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_CSV_BYTES) {
      throw new CsvProxyError('CSV 檔案超過 5 MB 上限，請縮小資料範圍後重試。', 413, 413);
    }

    const text = new TextDecoder('utf-8').decode(arrayBuffer);
    const trimmedLower = text.trimStart().slice(0, 200).toLowerCase();
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (
      contentType.includes('text/html') &&
      (trimmedLower.startsWith('<!doctype html') || trimmedLower.startsWith('<html'))
    ) {
      throw new CsvProxyError(
        '網址回傳的是網頁（HTML）而非 CSV 資料（HTTP 422）。若為 Google 試算表，請確認已選擇「檔案 → 共用 → 發布到網路」並輸出為逗號分隔值（.csv）。',
        422,
        response.status,
      );
    }

    return { text, finalUrl: validatedUrl.toString() };
  }

  throw new CsvProxyError('無法讀取該 CSV 網址。', 502);
}

function validateSummaryPayload(body: unknown): ExpenseSummaryPayload {
  if (!body || typeof body !== 'object') {
    throw new Error('統計摘要格式不正確。');
  }
  const obj = body as Record<string, unknown>;

  const selectedCategory = typeof obj.selectedCategory === 'string' ? obj.selectedCategory.trim().slice(0, 80) : '';
  const unit = typeof obj.unit === 'string' ? obj.unit.trim().slice(0, 30) : '';
  const count = typeof obj.count === 'number' && Number.isFinite(obj.count) && obj.count >= 0 ? obj.count : -1;
  const total = typeof obj.total === 'number' && Number.isFinite(obj.total) ? obj.total : NaN;
  const average = typeof obj.average === 'number' && Number.isFinite(obj.average) ? obj.average : NaN;

  if (!selectedCategory || count <= 0 || Number.isNaN(total) || Number.isNaN(average)) {
    throw new Error('目前篩選結果沒有可分析的有效統計資料。');
  }

  if (count < 3) {
    throw new Error('資料筆數不足（少於 3 筆），無法進行可靠解讀');
  }

  const parseExtreme = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') {
      throw new Error('缺少最大值或最小值摘要資料。');
    }
    const r = raw as Record<string, unknown>;
    if (
      typeof r.value !== 'number' ||
      !Number.isFinite(r.value) ||
      typeof r.item !== 'string' ||
      typeof r.category !== 'string' ||
      typeof r.date !== 'string'
    ) {
      throw new Error('最大值或最小值摘要欄位不完整。');
    }
    return {
      value: r.value,
      item: r.item.slice(0, 100),
      category: r.category.slice(0, 80),
      date: r.date.slice(0, 40),
    };
  };

  const max = parseExtreme(obj.max);
  const min = parseExtreme(obj.min);

  const dateRangeRaw = obj.dateRange as Record<string, unknown> | undefined;
  const dateRange = {
    start: typeof dateRangeRaw?.start === 'string' ? dateRangeRaw.start.slice(0, 40) : '',
    end: typeof dateRangeRaw?.end === 'string' ? dateRangeRaw.end.slice(0, 40) : '',
    uniqueDates:
      typeof dateRangeRaw?.uniqueDates === 'number' && Number.isFinite(dateRangeRaw.uniqueDates)
        ? dateRangeRaw.uniqueDates
        : 0,
  };

  const rawCategories = Array.isArray(obj.categoryBreakdown) ? obj.categoryBreakdown.slice(0, 30) : [];
  const categoryBreakdown = rawCategories
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      category: String(entry.category ?? '').slice(0, 80),
      total: Number(entry.total ?? 0),
      count: Number(entry.count ?? 0),
      sharePercent: Number(entry.sharePercent ?? 0),
    }))
    .filter((entry) => entry.category && Number.isFinite(entry.total));

  const rawTopItems = Array.isArray(obj.topItems) ? obj.topItems.slice(0, 15) : [];
  const topItems = rawTopItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      item: String(entry.item ?? '').slice(0, 100),
      total: Number(entry.total ?? 0),
      count: Number(entry.count ?? 0),
      sharePercent: Number(entry.sharePercent ?? 0),
    }))
    .filter((entry) => entry.item && Number.isFinite(entry.total));

  return {
    selectedCategory,
    unit: unit || '元',
    hasMixedUnits: Boolean(obj.hasMixedUnits),
    count,
    total,
    average,
    max,
    min,
    dateRange,
    categoryBreakdown,
    topItems,
  };
}

async function generateInsightWithRetry(summary: ExpenseSummaryPayload): Promise<AiInsightResult> {
  const ai = getGeminiClient();
  const systemInstruction = [
    '你是一位謹慎且客觀的個人財務數據分析師。',
    '請嚴格根據使用者提供的「統計摘要 JSON」以繁體中文輸出 JSON 物件，固定包含 summary 與 reminder 兩個欄位：',
    '1. summary（重點摘要）：必須為 3 到 5 句完整句子組成的流暢段落，必須引用摘要中的實際數字、單位、筆數、百分比、分類或項目名稱，嚴禁推論或編造資料中未出現的任何資訊（不要使用條列符號或 Markdown）。',
    '2. reminder（支出觀察提醒）：嚴格為 1 句繁體中文客觀觀察提醒，僅可根據摘要中的金額集中度、高低落差或主要分類／項目提出提醒，嚴禁猜測消費動機或編造資料外事實。',
  ].join('\n');

  const userPrompt = `以下為目前畫面上篩選後的日常消費統計摘要（JSON 格式），請嚴格依據這些實際數據輸出 JSON：\n${JSON.stringify(summary, null, 2)}`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userPrompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description:
                  '重點摘要：3 到 5 句繁體中文，必引用實際統計數字與單位，嚴禁推論資料中沒有的事。',
              },
              reminder: {
                type: 'string',
                description: '支出觀察提醒：僅 1 句繁體中文，依據實際統計摘要提出客觀觀察提醒。',
              },
            },
            required: ['summary', 'reminder'],
          },
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('Gemini 未回傳分析內容，請稍後再試。');
      }

      const parsed = JSON.parse(rawText) as { summary?: unknown; reminder?: unknown };
      const summaryText = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
      const reminderText = typeof parsed.reminder === 'string' ? parsed.reminder.trim() : '';

      if (!summaryText || !reminderText) {
        throw new Error('Gemini 回傳的解讀格式不完整，請重新點擊「AI 解讀」。');
      }

      return { summary: summaryText, reminder: reminderText };
    } catch (error) {
      lastError = error;
      const errObj = error as { status?: number; message?: string };
      const status = errObj?.status;
      const isRetryable = status === 429 || (typeof status === 'number' && status >= 500);
      if (!isRetryable || attempt === 2) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }

  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Server-side CSV proxy with cache-buster preservation and safe redirect/SSRF protection
  app.get('/api/fetch-csv', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: '請先輸入 CSV 網址。', statusCode: 400 });
      return;
    }

    try {
      const bustUrl = appendCacheBuster(rawUrl);
      const { text } = await fetchCsvWithSafeRedirects(bustUrl);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.status(200).send(text);
    } catch (error) {
      if (error instanceof CsvProxyError) {
        res.status(error.statusCode).json({
          error: error.message,
          statusCode: error.upstreamStatus ?? error.statusCode,
        });
        return;
      }
      const message = error instanceof Error ? error.message : '讀取 CSV 網址時發生未知錯誤。';
      res.status(502).json({ error: message, statusCode: 502 });
    }
  });

  // Server-side Gemini AI interpretation using only computed summary statistics
  app.post('/api/ai-insight', async (req, res) => {
    let summary: ExpenseSummaryPayload;
    try {
      summary = validateSummaryPayload(req.body);
    } catch (error) {
      const message = error instanceof Error ? error.message : '統計摘要資料無效。';
      res.status(400).json({ error: message });
      return;
    }

    try {
      const result = await generateInsightWithRetry(summary);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (error) {
      const errObj = error as { status?: number; message?: string };
      if (errObj?.message === 'MISSING_GEMINI_API_KEY') {
        res.status(500).json({
          error: '伺服器尚未設定 GEMINI_API_KEY，請於 Settings > Secrets 面板確認金鑰設定。',
        });
        return;
      }
      if (errObj?.status === 403 || errObj?.status === 400) {
        res.status(errObj.status).json({
          error: 'Gemini API 驗證失敗，請確認 Settings > Secrets 中的 GEMINI_API_KEY 是否有效。',
        });
        return;
      }
      if (errObj?.status === 429) {
        res.status(429).json({
          error: '目前 AI 呼叫頻率已達上限，請稍候片刻再點擊「AI 解讀」。',
        });
        return;
      }
      res.status(502).json({
        error: errObj?.message || '呼叫 Gemini AI 解讀時發生錯誤，請稍後再試。',
      });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
