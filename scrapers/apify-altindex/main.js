import { Actor } from 'apify';
import { PlaywrightCrawler } from 'crawlee';

await Actor.init();

const proxyConfiguration = await Actor.createProxyConfiguration({
    groups: ['RESIDENTIAL'],   // bypasses the altindex CDN IP block
    countryCode: 'US',
});

// Intercept the JSON API that the page calls internally
let capturedStocks = [];

const crawler = new PlaywrightCrawler({
    proxyConfiguration,
    headless: true,
    launchContext: {
        launchOptions: {
            args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
        },
    },

    preNavigationHooks: [
        async ({ page }) => {
            // Remove webdriver marker
            await page.addInitScript(() => {
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            });

            // Intercept every JSON response looking for stock data
            page.on('response', async (response) => {
                const url = response.url();
                const ct  = response.headers()['content-type'] ?? '';
                if (!ct.includes('application/json')) return;

                try {
                    const body = await response.json();
                    const candidates = [
                        body?.data, body?.stocks, body?.trending,
                        body?.results, body?.items,
                        Array.isArray(body) ? body : null,
                    ].filter(Array.isArray);

                    for (const arr of candidates) {
                        if (arr.length > 0 && (arr[0]?.ticker || arr[0]?.symbol)) {
                            console.log(`API hit: ${url} → ${arr.length} stocks`);
                            capturedStocks = arr.map(normalizeStock);
                        }
                    }
                } catch (_) {}
            });
        },
    ],

    async requestHandler({ page, request }) {
        console.log(`Loading ${request.url}`);

        // Wait for the stock list to appear in the DOM
        try {
            await page.waitForSelector(
                'table tbody tr, [class*="stock"], [class*="Stock"], [class*="trending"]',
                { timeout: 15_000 }
            );
        } catch (_) {
            console.log('Selector timeout — trying DOM extraction anyway');
        }

        await page.waitForTimeout(3000); // let lazy data settle

        // If API interception already filled capturedStocks, we're done
        if (capturedStocks.length > 0) {
            console.log(`Saving ${capturedStocks.length} stocks from API`);
            await Actor.pushData(capturedStocks);
            return;
        }

        // Fallback: DOM scraping
        console.log('No API data — extracting from DOM');
        const domStocks = await page.evaluate(() => {
            const results = [];

            // Table rows
            document.querySelectorAll('table tbody tr').forEach((row) => {
                const cells = [...row.querySelectorAll('td')].map(c => c.innerText.trim());
                if (cells.length >= 2) {
                    results.push({
                        ticker:     cells[0] || null,
                        name:       cells[1] || null,
                        score:      cells[2] || null,
                        price:      cells[3] || null,
                        change_pct: cells[4] || null,
                    });
                }
            });

            // Next.js SSR data as last resort
            if (results.length === 0) {
                const el = document.getElementById('__NEXT_DATA__');
                if (el) {
                    try {
                        const nd = JSON.parse(el.textContent);
                        const page = nd?.props?.pageProps;
                        const stocks = page?.stocks ?? page?.trendingStocks ?? page?.data;
                        if (Array.isArray(stocks)) return stocks;
                    } catch (_) {}
                }
            }

            return results;
        });

        if (domStocks.length > 0) {
            await Actor.pushData(domStocks.map(normalizeStock));
        } else {
            console.log('WARNING: no stocks extracted — inspect the saved screenshot');
            await page.screenshot({ path: 'debug-screenshot.png', fullPage: true });
        }
    },

    maxRequestsPerCrawl: 1,
});

await crawler.run(['https://altindex.com/trending-stocks']);

console.log('Done. Check the Dataset tab in the Apify console for results.');

await Actor.exit();

// ─── helpers ─────────────────────────────────────────────────────────────────

function normalizeStock(raw) {
    return {
        ticker:     raw.ticker      ?? raw.symbol       ?? raw.code        ?? null,
        name:       raw.name        ?? raw.company       ?? raw.title       ?? null,
        score:      raw.score       ?? raw.rank          ?? raw.index       ?? null,
        price:      raw.price       ?? raw.close         ?? null,
        change_pct: raw.change      ?? raw.changePercent ?? raw.pct_change  ?? null,
        volume:     raw.volume      ?? null,
        sentiment:  raw.sentiment   ?? raw.sentiment_score                  ?? null,
        sector:     raw.sector      ?? raw.category      ?? null,
        link:       `https://altindex.com/stocks/${raw.ticker ?? raw.symbol ?? ''}`,
        scraped_at: new Date().toISOString(),
    };
}
