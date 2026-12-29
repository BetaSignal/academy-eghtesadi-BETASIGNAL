import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.ARZHAAM_API_KEY || '';
const ROOT = new URL('./public/', import.meta.url).pathname;
const mime = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.svg':'image/svg+xml' };
let lastGood = null;
let cacheUntil = 0;
let inFlight = null;
const CACHE_MS = 110_000;

async function getRates() {
  if (lastGood && Date.now() < cacheUntil) return lastGood;
  if (inFlight) return inFlight;
  if (!API_KEY || API_KEY === 'put_your_api_key_here') {
    return { configured:false, error:'کلید API تنظیم نشده است. فایل .env.example را به .env تغییر نام دهید و کلید را وارد کنید.' };
  }
  const url = 'https://arzhaam.ir/api/rates/latest?assets=gold_18,gold_xau';
  inFlight = (async () => {
  try {
    const response = await fetch(url, { headers:{ 'X-App-Key':API_KEY }, signal:AbortSignal.timeout(12000) });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.message || body?.error || `API status ${response.status}`);
    const list = Array.isArray(body) ? body : (body.rates || body.data?.rates || []);
    const find = id => list.find(x => x.assetId === id || x.code === id || x.symbol === id);
    const gold = find('gold_18');
    const ounce = find('gold_xau');
    if (!gold?.price && !gold?.value) throw new Error('ساختار پاسخ API با انتظار برنامه مطابقت ندارد.');
    const result = {
      configured:true,
      source:'ارزهام (Arzhaam)',
      gold18: Number(gold.price ?? gold.value),
      ounce: ounce ? Number(ounce.price ?? ounce.value) : null,
      changePercent24h: Number(gold.changePercent24h ?? 0),
      direction: gold.direction || 'flat',
      updatedAt: gold.updatedAt || body.updatedAt || new Date().toISOString(),
      fetchedAt: new Date().toISOString(),
      stale: gold.source === 'stale' || body.meta?.source === 'stale'
    };
    if (!Number.isFinite(result.gold18) || result.gold18 <= 0) throw new Error('قیمت دریافتی معتبر نیست.');
    lastGood = result;
    cacheUntil = Date.now() + CACHE_MS;
    return result;
  } catch (e) {
    if (lastGood) return { ...lastGood, stale:true, warning:`اتصال فعلاً برقرار نشد؛ آخرین داده معتبر نمایش داده می‌شود. ${e.message}` };
    return { configured:true, error:`دریافت قیمت ناموفق بود: ${e.message}` };
  } finally { inFlight = null; }
  })();
  return inFlight;
}

const server = http.createServer(async (req,res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store' });
    res.end(JSON.stringify({ ok:true })); return;
  }
  if (url.pathname === '/api/rates') {
    const data = await getRates();
    res.writeHead(data.error ? 503 : 200, { 'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff' });
    res.end(JSON.stringify(data)); return;
  }
  let pathname = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const safe = normalize(pathname).replace(/^([/\\]|\.\.(?:[/\\]|$))+/, '');
  try {
    const file = await readFile(join(ROOT, safe));
    res.writeHead(200, { 'content-type':mime[extname(safe)] || 'application/octet-stream', 'x-content-type-options':'nosniff', 'referrer-policy':'strict-origin-when-cross-origin' }); res.end(file);
  } catch {
    res.writeHead(404, { 'content-type':'text/plain; charset=utf-8' }); res.end('Not found');
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`Gold dashboard listening on 0.0.0.0:${PORT}`));
