/**
 * Scraper: altindex.com/trending-stocks
 *
 * Strategy: Playwright (stealth) + API interception
 *
 * Why Playwright instead of curl/Cheerio:
 *   - Site blocks all data-center IPs at CDN level
 *   - Page data is JS-rendered via internal API calls
 *   - Residential proxy required (see PROXY_URL below)
 *
 * To run:
 *   npm install crawlee playwright-extra playwright-extra-plugin-stealth
 *   npx playwright install chromium
 *   PROXY_URL=http://user:pass@proxy-host:port node altindex-trending-stocks.js
 *
 * Without a residential proxy this will get 403 from any cloud/VPS IP.
 */

import { chromium } from 'playwright';
import { writeFileSync } from 'fs';

// ─── Config ──────────────────────────────────────────────────────────────────

const TARGET_URL  = 'https://altindex.com/trending-stocks';
const PROXY_URL   = process.env.PROXY_URL || null;  // e.g. http://user:pass@host:port
const TIMEOUT_MS  = 30_000;

// ─── Main ────────────────────────────────────────────────────────────────────

async function scrapeTrendingStocks() {
    const launchOptions = {
        headless: true,
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-blink-features=AutomationControlled',
        ],
    };

    if (PROXY_URL) {
        launchOptions.proxy = { server: PROXY_URL };
    }

    const browser = await chromium.launch(launchOptions);
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        viewport: { width: 1440, height: 900 },
        locale: 'en-US',
        extraHTTPHeaders: {
            'Accept-Language': 'en-US,en;q=0.9',
        },
    });

    // Intercept API responses before they're processed by the page
    const capturedApiData = [];

    context.on('response', async (response) => {
        const url = response.url();
        // altindex likely calls an internal /api/ or /trending endpoint
        if (
            (url.includes('/api/') || url.includes('/trending') || url.includes('/stocks')) &&
            response.headers()['content-type']?.includes('application/json')
        ) {
            try {
                const body = await response.json();
                capturedApiData.push({ url, body });
                console.log(`[API] Captured: ${url}`);
            } catch (_) {
                // non-JSON or already consumed — ignore
            }
        }
    });

    const page = await context.newPage();

    // Remove automation markers
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
    });

    console.log(`Navigating to ${TARGET_URL} …`);

    try {
        await page.goto(TARGET_URL, {
            waitUntil: 'networkidle',
            timeout: TIMEOUT_MS,
        });
    } catch (err) {
        if (!err.message.includes('net::')) throw err;
        // networkidle timeout is fine — content may already be loaded
    }

    // Give lazy-loaded data a moment to settle
    await page.waitForTimeout(2000);

    // ── Strategy A: use captured API data ──────────────────────────────────
    if (capturedApiData.length > 0) {
        console.log(`\nStrategy A: extracted from ${capturedApiData.length} API call(s)`);
        const stocks = extractFromApi(capturedApiData);
        return finalize(stocks, capturedApiData);
    }

    // ── Strategy B: DOM extraction fallback ───────────────────────────────
    console.log('\nNo API calls captured — falling back to DOM extraction');
    const stocks = await extractFromDom(page);
    return finalize(stocks, []);
}

// ─── API extraction ──────────────────────────────────────────────────────────

function extractFromApi(apiCaptures) {
    for (const { url, body } of apiCaptures) {
        // Try common response shapes
        const candidates = [
            body?.data,
            body?.stocks,
            body?.trending,
            body?.results,
            body?.items,
            Array.isArray(body) ? body : null,
        ].filter(Boolean);

        for (const arr of candidates) {
            if (Array.isArray(arr) && arr.length > 0 && arr[0]?.ticker || arr[0]?.symbol) {
                console.log(`  → Found ${arr.length} stocks in ${url}`);
                return arr.map(normalizeStock);
            }
        }
    }
    // If shape doesn't match, dump raw for inspection
    return apiCaptures.flatMap(c => [c]);
}

function normalizeStock(raw) {
    return {
        ticker:      raw.ticker   ?? raw.symbol  ?? raw.code   ?? null,
        name:        raw.name     ?? raw.company  ?? raw.title  ?? null,
        score:       raw.score    ?? raw.rank     ?? raw.index  ?? null,
        price:       raw.price    ?? raw.close    ?? null,
        change_pct:  raw.change   ?? raw.changePercent ?? raw.pct_change ?? null,
        volume:      raw.volume   ?? null,
        sentiment:   raw.sentiment ?? raw.sentiment_score ?? null,
        category:    raw.category  ?? raw.sector   ?? null,
        source_url:  `https://altindex.com/stocks/${raw.ticker ?? raw.symbol ?? ''}`,
    };
}

// ─── DOM extraction fallback ─────────────────────────────────────────────────

async function extractFromDom(page) {
    return page.evaluate(() => {
        const stocks = [];

        // Generic row selectors — adjust after inspecting the live DOM
        const rows = document.querySelectorAll(
            'table tbody tr, [class*="stock-row"], [class*="StockRow"], [class*="trending-item"]'
        );

        rows.forEach((row) => {
            const cells = [...row.querySelectorAll('td, [class*="cell"]')];
            if (cells.length < 2) return;

            stocks.push({
                ticker:   cells[0]?.innerText?.trim() || null,
                name:     cells[1]?.innerText?.trim() || null,
                score:    cells[2]?.innerText?.trim() || null,
                price:    cells[3]?.innerText?.trim() || null,
                change_pct: cells[4]?.innerText?.trim() || null,
                raw_html: row.innerHTML.slice(0, 300),  // for debugging
            });
        });

        // Also try __NEXT_DATA__ (Next.js SSR)
        const nextDataEl = document.getElementById('__NEXT_DATA__');
        if (nextDataEl && stocks.length === 0) {
            try {
                const nextData = JSON.parse(nextDataEl.textContent);
                return { _source: '__NEXT_DATA__', _raw: nextData };
            } catch (_) {}
        }

        return stocks;
    });
}

// ─── Finalize ────────────────────────────────────────────────────────────────

function finalize(stocks, apiCaptures) {
    const result = {
        scraped_at: new Date().toISOString(),
        source: TARGET_URL,
        count: Array.isArray(stocks) ? stocks.length : 1,
        stocks,
        _api_endpoints_captured: apiCaptures.map(c => c.url),
    };

    console.log(`\nResult: ${result.count} stock(s) extracted`);
    console.log(JSON.stringify(result, null, 2).slice(0, 1000) + (JSON.stringify(result).length > 1000 ? '\n…' : ''));

    writeFileSync('/tmp/trending-stocks.json', JSON.stringify(result, null, 2));
    console.log('\nFull output saved to /tmp/trending-stocks.json');

    return result;
}

// ─── Run ─────────────────────────────────────────────────────────────────────

scrapeTrendingStocks().catch(console.error);
