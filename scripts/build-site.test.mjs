/**
 * build-site's pure parts: the purity reading, the name and link helpers, the /app
 * page and the pixel's tap handler. No network.
 *
 *   node scripts/build-site.test.mjs
 */
import assert from 'node:assert/strict';
import { purity, baseName, slugify, resolveAffiliateUrl, sizedImage, readAll, catalogPageQuery, liveCountPageQuery,
  adsPage, countLine, countFigures, fillCounts, kitchenFigure, fiberPage, ownGenderFirst, appSearchLink, fiberGridHtml, browseFibersHtml, browseBrandsHtml, sitemap, ADS_SEARCHES, PIXEL_EVENTS, PIXEL_HEAD, brandOpener,
  appleAppSiteAssociation, AASA_PATH, GTM_ID, GTM_HEAD, GTM_BODY, withGtm, GOOGLE_ADS_ID, GTAG_HEAD, WAITLIST_CONVERSION,
  ATTRIBUTION_HEAD, ATTRIBUTION_FIELDS, GO_LINKS, GO_SLUG, goPage, GO_OG_TITLE, GO_OG_DESCRIPTION } from './build-site.mjs';
import { readFileSync } from 'node:fs';

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
const asyncTests = [];
const atest = (name, fn) => asyncTests.push([name, fn]);   // run, awaited, after the sync tests
console.log('\nbuild-site\n');

test('100% of one fiber is single, whatever the wording', () => {
  assert.deepEqual(purity('100% European flax linen'), { kind: 'single', fiber: 'linen' });
  assert.deepEqual(purity('100% Regenerative Organic Cotton'), { kind: 'single', fiber: 'cotton' });
  assert.deepEqual(purity('100% Merino Wool'), { kind: 'single', fiber: 'wool' });
  assert.deepEqual(purity('Shell: 100% cotton. Lining: 100% cotton.'), { kind: 'single', fiber: 'cotton' });
  assert.deepEqual(purity('100% Grade-A Mongolian cashmere'), { kind: 'single', fiber: 'cashmere' });
});

test('natural blends are blends, filed fiber notwithstanding', () => {
  assert.deepEqual(purity('70% organic cotton, 30% linen'), { kind: 'blend', fibers: ['cotton', 'linen'] });
  assert.deepEqual(purity('55% Hemp, 45% Organic Cotton'), { kind: 'blend', fibers: ['cotton', 'hemp'] });
  assert.equal(purity('52% linen, 24% spun silk, 24% organic cotton').kind, 'blend');
});

test('elastane, synthetics and regenerated fibers are never single', () => {
  for (const m of ['98% organic cotton, 2% spandex', '95% cotton 5% elastane', '80% wool 20% nylon',
    '100% cotton; trim: polyester', '95% viscose', 'Cotton / bamboo', '100% wool, leather patch']) {
    assert.equal(purity(m).kind, 'synthetic', m);
  }
});

test('percentages that are not 100 of one fiber do not resolve', () => {
  assert.equal(purity('95% cotton').kind, 'unknown');
  assert.equal(purity('').kind, 'unknown');
  assert.equal(purity(null).kind, 'unknown');
  assert.equal(purity('see label').kind, 'unknown');
});

test('a bare single fiber counts only when the description agrees', () => {
  assert.deepEqual(purity('organic cotton', 'Soft organic cotton tee.'), { kind: 'single', fiber: 'cotton' });
  assert.equal(purity('cotton', 'A cotton tee with linen trim.').kind, 'unknown');
  assert.equal(purity('cotton', 'Comfortable stretch for all-day wear.').kind, 'unknown');
  assert.equal(purity('cotton', 'Blended with spandex.').kind, 'unknown');
});

test('words that contain fiber words do not count as fibers', () => {
  assert.deepEqual(purity('100% cotton', 'Silky hand. Camel colourway. Woolly look.'), { kind: 'single', fiber: 'cotton' });
  assert.equal(purity('100% cotton, camel').kind, 'single');
});

test('one fiber split across percentages that add to 100 is single', () => {
  assert.deepEqual(purity('80% organic cotton, 20% recycled cotton'), { kind: 'single', fiber: 'cotton' });
  assert.deepEqual(purity('70% recycled cashmere and 30% cashmere'), { kind: 'single', fiber: 'cashmere' });
  assert.equal(purity('95% merino sweatpants keep you comfortable').kind, 'unknown');
});

test('negations and "button down" are not synthetics', () => {
  assert.deepEqual(purity('100% biodegradable: no polyester, no latex, no polyamide, no synthetics'), { kind: 'unknown' });
  assert.deepEqual(purity('100% hemp', '100% elastic-free & lycra-free. No spandex. 100% cotton-free.'), { kind: 'single', fiber: 'hemp' });
  assert.deepEqual(purity('100% cotton knit button down shirt'), { kind: 'single', fiber: 'cotton' });
  assert.equal(purity('cotton', 'The hat can be pulled down over the ears.').kind, 'single');
  assert.equal(purity('100% cotton shell, goose down fill').kind, 'synthetic');
});

test('with no fabric field, only a stated "100% X" in the description counts', () => {
  assert.deepEqual(purity('', 'Our classic shirt in 100% Italian linen.'), { kind: 'single', fiber: 'linen' });
  assert.equal(purity('', 'A linen shirt, our best seller.').kind, 'unknown');
  assert.equal(purity('', '100% linen, with cotton trim.').kind, 'unknown');
  assert.equal(purity('', '100% cotton. Now 30% off.').kind, 'unknown');
  assert.equal(purity(null, '98% cotton, 2% elastane').kind, 'unknown');
});

test('base name drops the colour suffix', () => {
  assert.equal(baseName('100% European Linen Long Sleeve Shirt - Chile'), '100% European Linen Long Sleeve Shirt');
  assert.equal(baseName('Olive Hooded Shacket - color:green'), 'Olive Hooded Shacket');
  assert.equal(baseName('Waffle Knit Henley - Dark Port Heather - Dark Port Heather'), 'Waffle Knit Henley');
});

test('images are asked for at 480px where the host resizes', () => {
  assert.equal(sizedImage('https://cdn.shopify.com/s/files/a.jpg?v=1'), 'https://cdn.shopify.com/s/files/a.jpg?v=1&width=480');
  assert.equal(sizedImage('https://content.gapinc.com/b/cn1.png?width=1500'), 'https://content.gapinc.com/b/cn1.png?width=480');
  assert.equal(sizedImage('https://images.quince.com/x/y/W-PNT.jpg'), 'https://images.quince.com/x/y/W-PNT.jpg?w=480&fm=webp');
  assert.equal(sizedImage('https://static.wearpact.com/img/a.jpg'), 'https://static.wearpact.com/img/a.jpg');
  assert.equal(sizedImage(null), null);
});

test('brand page opener by the share of styles that are 100% one fiber: ≥90%, 60–89%, under 60%', () => {
  assert.equal(brandOpener(90, 100), 'Almost all of it.');
  assert.equal(brandOpener(99, 100), 'Almost all of it.');
  assert.equal(brandOpener(89, 100), 'Mostly.');
  assert.equal(brandOpener(60, 100), 'Mostly.');
  assert.equal(brandOpener(59, 100), 'Not everything.');
  assert.equal(brandOpener(0, 100), 'Not everything.');
  assert.equal(brandOpener(0, 0), 'Not everything.');
});

test('slugs and affiliate links', () => {
  assert.equal(slugify('Old Navy'), 'old-navy');
  assert.equal(slugify("Burt's Bees Baby"), 'burts-bees-baby');
  assert.equal(slugify('Toad&Co'), 'toad-and-co');
  const u = 'https://x.com/products/a?variant=1';
  assert.equal(resolveAffiliateUrl(u, { affiliate_url_template: 'https://t.io/a?u={url}' }), `https://t.io/a?u=${encodeURIComponent(u)}`);
  assert.equal(resolveAffiliateUrl(u, { affiliate_param: 'ref=no' }), `${u}&ref=no`);
  assert.equal(resolveAffiliateUrl(`${u}&ref=no`, { affiliate_param: 'ref=no' }), `${u}&ref=no`);
  assert.equal(resolveAffiliateUrl(u, null), u);
});

// readAll: a fake table of ids 1..n; `timeouts` lists the page sizes that time out.
const TIMEOUT = 'Supabase products: 500 {"code":"57014","details":null,"hint":null,"message":"canceling statement due to statement timeout"}';
function fakeTable(n, timeoutAbove = Infinity, calls = []) {
  const ids = Array.from({ length: n }, (_, i) => ({ id: i + 1 }));
  return async (size, after) => {
    calls.push([size, after]);
    if (size > timeoutAbove) throw new Error(TIMEOUT);
    return ids.filter(r => after == null || r.id > after).slice(0, size);
  };
}
const quiet = { waitMs: 0, log: () => {} };

async function testAsync(name, fn) {
  try { await fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}

await testAsync('readAll pages by id and reads every row once', async () => {
  const calls = [];
  const rows = await readAll(fakeTable(2500, Infinity, calls), quiet);
  assert.equal(rows.length, 2500);
  assert.equal(new Set(rows.map(r => r.id)).size, 2500);
  assert.deepEqual(calls, [[1000, null], [1000, 1000], [1000, 2000]]);
});

await testAsync('readAll halves the page on a statement timeout and keeps the smaller size', async () => {
  const calls = [];
  const rows = await readAll(fakeTable(700, 300, calls), quiet);
  assert.equal(rows.length, 700);
  assert.deepEqual(calls.map(c => c[0]), [1000, 500, 250, 250, 250]);
});

await testAsync('readAll gives up after five tries at the smallest page', async () => {
  const calls = [];
  await assert.rejects(readAll(fakeTable(100, 0, calls), quiet), /57014/);
  assert.deepEqual(calls.map(c => c[0]), [1000, 500, 250, 125, 62, 31, 25, 25, 25, 25, 25, 25]);
});

await testAsync('readAll does not retry other errors', async () => {
  let n = 0;
  await assert.rejects(readAll(async () => { n++; throw new Error('Supabase products: 401 {"message":"Invalid API key"}'); }, quiet), /401/);
  assert.equal(n, 1);
});

// ── gendered fiber pages ─────────────────────────────────────────────────────

const style = (name, g, colors = 1) => ({ brand: 'B', name, purity: { kind: 'single', fiber: 'linen' }, material: '100% linen',
  min: 50, max: 50, colors, g, image: 'https://cdn.example/x.jpg', href: 'https://brand.example/p', published: '2026-12-01' });

test('a gendered page lists that gender\'s own styles first, then unisex, each in its existing order', () => {
  const styles = [style('Robe A', ['W', 'M'], 13), style('Robe B', ['W', 'M'], 11), style('Set 1', ['M'], 2), style('Set 2', ['M'], 1)];
  assert.deepEqual(ownGenderFirst(styles, 'M').map(s => s.name), ['Set 1', 'Set 2', 'Robe A', 'Robe B']);
  assert.deepEqual(ownGenderFirst(styles, 'W').map(s => s.name), ['Robe A', 'Robe B', 'Set 1', 'Set 2'], 'nothing W-only: order unchanged');
  const src = readFileSync(new URL('./build-site.mjs', import.meta.url), 'utf8');
  assert.match(src, /styles: ownGenderFirst\(toStyles\(qualifying\.filter\(r => \(r\.gender \|\| \[\]\)\.includes\(g\)\), brands\), g\)/, 'planFiberPages orders each side');
});

test('a gendered page has no chips; the plain page keeps All / Women / Men', () => {
  const styles = [style('Set 1', ['M']), style('Robe A', ['W', 'M']), style('Dress', ['W'])];
  const spec = { slug: '100-percent-linen-pajamas', label: '100% linen pajamas', fiber: 'linen', noun: 'pajamas', styles };
  const plain = fiberPage(spec, [], 'December 27, 2026').html;
  assert.match(plain, /<div class="chips" role="group"/);
  assert.match(plain, /data-f="" aria-pressed="true">All</);
  const men = fiberPage({ ...spec, slug: `${spec.slug}-for-men`, label: `${spec.label} for men`, gender: 'men' }, [], 'December 27, 2026').html;
  assert.doesNotMatch(men, /class="chips"|class="chip"/);
  assert.ok(men.indexOf('Set 1') < men.indexOf('Robe A'));
});

// ── /app ─────────────────────────────────────────────────────────────────────

const PAGES = [
  { slug: '100-percent-linen-dresses', label: '100% linen dresses', fiber: 'linen', noun: 'dresses', indexable: true },
  { slug: '100-percent-wool-sweaters-men', label: "100% wool men's sweaters", fiber: 'wool', noun: 'sweaters', gender: 'men', indexable: true },
  { slug: '100-percent-silk-socks', label: '100% silk socks', fiber: 'silk', noun: 'socks', indexable: false },
  { slug: 'brands/flax', label: 'FLAX', name: 'FLAX', indexable: true },
];
const ADS = adsPage({ pieces: 44_263, brands: 81, grid: fiberGridHtml(PAGES), updated: 'November 14, 2026' }).html;

test('count line: pieces rounded down to the thousand, brands down to the ten, never up', () => {
  assert.equal(countLine(44_263, 81), '44,000+ pieces from 80+ brands. Search anything.');
  assert.equal(countLine(27_999, 79), '27,000+ pieces from 70+ brands. Search anything.');
  assert.equal(countLine(28_000, 10), '28,000+ pieces from 10+ brands. Search anything.');
  assert.equal(countLine(28_000, 1), '28,000+ pieces from 1 brand. Search anything.');
  assert.equal(countLine(640, 3), '640 pieces from 3 brands. Search anything.');
  assert.deepEqual(countFigures(44_263, 81), { pieces: '44,000+', brands: '80+' });
});

test('one count for the whole site: every live row, all departments (not the apparel-only catalog read)', () => {
  assert.equal(liveCountPageQuery(1000), 'products?select=id,brand,department&is_active=eq.true&order=id&limit=1000');
  assert.equal(liveCountPageQuery(500, 'abc'), 'products?select=id,brand,department&is_active=eq.true&id=gt.abc&order=id&limit=500');
  assert.doesNotMatch(liveCountPageQuery(1000), /department=eq/, 'department is read, not filtered on');
  assert.match(catalogPageQuery(1000), /department=eq\.apparel/, 'the fiber and brand pages stay apparel only');
});

test('index.html: every count is a token, filled with the /app figures', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\d{1,3},\d{3}\+|\b\d+\+? brands\b|<b>\d+<\/b><span>brands/, 'no hand-written count left');
  assert.equal(src.split('{{LIVE_PRODUCTS}}').length - 1, 4);
  assert.equal(src.split('{{LIVE_BRANDS}}').length - 1, 5);
  const out = fillCounts(src, 44_263, 81, 475);
  assert.ok(out.includes('<p>475+ kitchen products from Lodge, Smithey, Field Company and Teakhaus'));
  assert.doesNotMatch(out, /\{\{LIVE_/);
  assert.ok(out.includes('100% natural fibers, and kitchen gear with no nonstick coatings. 44,000+ products from 80+ brands, every label read for you.'));
  assert.ok(out.includes('Search 80+ brands and 44,000+ products in natural fibers'));
  assert.ok(out.includes('<b>44,000+</b><span>products, each one checked'));
  assert.ok(out.includes('<div class="eyebrow">80+ brands</div>'));
  assert.ok(out.includes('<b>80+</b><span>brands, from Gap to Coyuchi'));
  assert.ok(out.includes('44,000+ products from 80+ brands are listed today'));
  assert.throws(() => fillCounts('<p>no tokens</p>', 1, 1), /must carry/);
  assert.throws(() => fillCounts('{{LIVE_PRODUCTS}} {{LIVE_BRANDS}} {{LIVE_TYPO}}', 1, 1), /unknown/);
});

test('{{LIVE_KITCHEN}}: the live kitchen count rounded down to the 25, with a +; exact under 25', () => {
  assert.equal(kitchenFigure(475), '475+');
  assert.equal(kitchenFigure(499), '475+');
  assert.equal(kitchenFigure(500), '500+');
  assert.equal(kitchenFigure(1_210), '1,200+');
  assert.equal(kitchenFigure(25), '25+');
  assert.equal(kitchenFigure(24), '24');
  assert.equal(kitchenFigure(0), '0');
  const page = '{{LIVE_PRODUCTS}} {{LIVE_BRANDS}} {{LIVE_KITCHEN}}';
  assert.equal(fillCounts(page, 45_592, 81, 475), '45,000+ 80+ 475+');
  assert.throws(() => fillCounts(page, 45_592, 81), /no kitchen count/);
  assert.equal(fillCounts('{{LIVE_PRODUCTS}} {{LIVE_BRANDS}}', 45_592, 81), '45,000+ 80+', 'a page without the token needs no kitchen count');
});

test('index.html: the Kitchen section after Home textiles, its searches, and the kitchen rule card', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(src.split('{{LIVE_KITCHEN}}').length - 1, 1);
  const home = src.indexOf('<section id="home"'), kitchen = src.indexOf('<section id="kitchen">'), deals = src.indexOf('<section id="deals">');
  assert.ok(home > 0 && home < kitchen && kitchen < deals, 'Home textiles, then Kitchen, then Deals');
  const sec = src.slice(kitchen, deals);
  assert.match(sec, /<h2>Kitchen, without the coating<\/h2>/);
  assert.ok(sec.includes('{{LIVE_KITCHEN}} kitchen products from Lodge, Smithey, Field Company and Teakhaus, with more brands arriving weekly.'));
  const links = [...sec.matchAll(/<a (?:class="[^"]*" )?href="([^"]+)" data-search>([^<]+)<\/a>/g)].map(m => [m[2], m[1]]);
  assert.deepEqual(links, [['Skillets', appSearchLink('skillet')], ['Dutch ovens', appSearchLink('dutch oven')], ['Baking', appSearchLink('baking dish')],
    ['Cutting boards', appSearchLink('cutting board')], ['Utensils', appSearchLink('utensil')], ['Sets', appSearchLink('cookware set')],
    ['Search kitchen in the app →', appSearchLink('cookware')]]);
  assert.match(src, /<li><a href="#home">Home textiles<\/a><\/li>\n\s*<li><a href="#kitchen">Kitchen<\/a><\/li>/);
  const promise = src.slice(src.indexOf('<section id="promise"'), src.indexOf('<section id="browse">'));
  assert.match(promise, /<div class="card kitchen reveal"><h3>Kitchen<\/h3>/);
  for (const w of ['Cast iron', 'Carbon steel', 'Stainless steel', 'Enamel', 'Glass', 'Lead-free ceramic', 'Wood', 'Bamboo', 'Nonstick and PFAS coatings',
    'Plastic, silicone or melamine touching food (lids, handles, utensils)', 'Composite boards', 'Varnished or lacquered wood']) assert.ok(promise.includes(`<li>${w}</li>`), w);
});

test('index.html: the Kitchen section has its phone in the right column, alt text read (no aria-hidden), 620x1348 WebP like Home', () => {
  const src = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sec = src.slice(src.indexOf('<section id="kitchen">'), src.indexOf('<section id="deals">'));
  assert.match(sec, /<div class="wrap split">/);
  assert.doesNotMatch(sec, /split rev|aria-hidden/);
  assert.match(sec, /<div class="visual">\n\s*<div class="phone" data-depth="16"><img src="img\/screens\/kitchen\.webp" alt="The naturalonly app: kitchen results" width="620" height="1348" loading="lazy"><\/div>\n\s*<\/div>\n\s*<\/div>\n<\/section>/);
  assert.ok(sec.indexOf('class="visual"') > sec.indexOf('Search kitchen in the app'), 'the phone comes after the text: the right column');
  const size = (f) => { const b = readFileSync(new URL(`../img/screens/${f}`, import.meta.url));
    assert.equal(b.toString('ascii', 0, 4) + b.toString('ascii', 8, 12), 'RIFFWEBP', `${f} is WebP`);
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    throw new Error(`${f}: ${kind}`); };
  assert.deepEqual(size('kitchen.webp'), [620, 1348]);
  assert.deepEqual(size('kitchen.webp'), size('home.webp'), 'same size as the Home textiles phone');
});

test('terms.html: the scope names clothing, home textiles and kitchenware, and kitchenware is not called a fiber', () => {
  const terms = readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
  assert.ok(terms.includes('a curated search engine for clothing and home textiles made from 100% natural fibers, and kitchenware made from natural materials.'));
  assert.doesNotMatch(terms, /natural fiber (clothing|kitchenware)/);
});

test('app search links are the go. host\'s /app?q=, query encoded (a different host: same-domain universal links stay in Safari)', () => {
  assert.equal(appSearchLink("men's wool sweater"), "https://go.naturalonly.app/app?q=men's%20wool%20sweater");
  assert.equal(appSearchLink('linen dress'), 'https://go.naturalonly.app/app?q=linen%20dress');
});

test('/app above the fold: headline, sub line with the live count, badge to the App Store, four search chips', () => {
  assert.ok(ADS.includes('<h1 class="ads-headline">100% natural fibers. No polyester, no nylon, no acrylic.</h1>'));
  assert.ok(ADS.includes('<p class="ads-count">Clothing and home textiles in 100% natural fibers, plus cookware and kitchen tools with no nonstick coatings and no plastic touching food. 44,000+ pieces from 80+ brands. Search anything.</p>'));
  assert.ok(ADS.includes('<meta property="og:description" content="44,000+ pieces from 80+ brands. Search anything. Every listing checked for polyester, nylon and acrylic.">'));
  assert.match(ADS, /<a class="ads-badge" href="https:\/\/apps\.apple\.com\/app\/naturalonly\/id6788215014"><img src="\/app-store-badge\.svg" alt="Download on the App Store"/);
  const chips = [...ADS.matchAll(/<a class="ads-search" href="([^"]+)" data-search>([^<]+)<\/a>/g)];
  assert.deepEqual(chips.map(m => m[2].replace(/&#39;/g, "'")), ADS_SEARCHES);
  assert.deepEqual(ADS_SEARCHES, ['linen dress', "men's wool sweater", 'linen sheets', 'cast iron skillet']);
  for (const m of chips) assert.ok(m[1].startsWith('https://go.naturalonly.app/app?q='), m[1]);
  assert.ok(ADS.indexOf('ads-search') < ADS.indexOf('browse-group'), 'the chips come before the fiber grid');
});

// ── homepage lists (1.0.11 layout) ───────────────────────────────────────────

test('homepage #browse: one <details> per fiber in fiber order, the first open, indexed pages only', () => {
  const pages = [
    ...PAGES,
    { slug: '100-percent-cotton-shirts', label: '100% cotton shirts', fiber: 'cotton', noun: 'shirts', indexable: true },
    { slug: '100-percent-cotton-shirts-for-women', label: "100% cotton women's shirts", fiber: 'cotton', noun: 'shirts', gender: 'women', indexable: true },
  ];
  const html = browseFibersHtml(pages);
  const summaries = [...html.matchAll(/<details( open)?><summary>([^<]+)<\/summary><div class="links">/g)].map(m => [m[2], !!m[1]]);
  assert.deepEqual(summaries, [['100% cotton', true], ['100% linen', false], ['100% wool', false]], 'silk socks is noindex: no silk group');
  assert.equal(html.split('</div></details>').length - 1, 3);
  const links = [...html.matchAll(/<a href="([^"]+)" title="[^"]*">([^<]+)<\/a>/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(links, [
    ['/100-percent-cotton-shirts/', 'shirts'], ['/100-percent-cotton-shirts-for-women/', 'shirts for women'],
    ['/100-percent-linen-dresses/', 'dresses'], ['/100-percent-wool-sweaters-men/', 'sweaters for men'],
  ]);
  assert.ok(!html.includes('/brands/'));
});

test('homepage #brands: brand pages only, as one .links row', () => {
  const html = browseBrandsHtml([...PAGES, { slug: 'brands/gap', label: 'Gap', name: 'Gap', indexable: true }]);
  assert.match(html, /^\s*<div class="links"[^>]*>/);
  assert.deepEqual([...html.matchAll(/<a href="([^"]+)" title="[^"]*">([^<]+)<\/a>/g)].map(m => [m[1], m[2]]),
    [['/brands/flax/', 'FLAX'], ['/brands/gap/', 'Gap']]);
});

test('index.html carries each list marker once and no hand-written fiber or brand links', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const m of ['<!-- Browse links: written here by scripts/build-site.mjs -->', '<!-- Brand links: written here by scripts/build-site.mjs -->']) {
    assert.equal(html.split(m).length, 2, m);
  }
  assert.ok(html.indexOf('Browse links') > html.indexOf('<section id="browse">') && html.indexOf('Browse links') < html.indexOf('<section id="brands"'));
  assert.ok(html.indexOf('Brand links') > html.indexOf('<section id="brands"') && html.indexOf('Brand links') < html.indexOf('<section id="pricing"'));
  assert.doesNotMatch(html, /href="\/(100-percent-|brands\/)/);
});

test('home page link preview: og and twitter tags, a 1200×630 og.png, the Smart App Banner', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const meta = (attr, key) => {
    const all = [...head.matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]*)">`, 'g'))];
    assert.equal(all.length, 1, `${key} once`);
    return all[0][1];
  };
  assert.equal(meta('property', 'og:title'), 'naturalonly — clothing, home &amp; kitchen in natural fibers');
  assert.equal(meta('name', 'twitter:title'), 'naturalonly — clothing, home &amp; kitchen in natural fibers');
  assert.match(head, /<title>naturalonly — clothing, home &amp; kitchen in natural fibers<\/title>/);
  assert.match(meta('name', 'description'), /, and kitchen gear with no nonstick coatings\. /);
  assert.match(meta('property', 'og:description'), /^Search \{\{LIVE_BRANDS\}\} brands and \{\{LIVE_PRODUCTS\}\} products in natural fibers: cotton, linen, wool, silk, hemp and alpaca, and kitchen in cast iron, steel and wood\. Deals included\. Free on the App Store\.$/);
  assert.equal(meta('property', 'og:url'), 'https://naturalonly.app/');
  assert.equal(meta('property', 'og:type'), 'website');
  assert.equal(meta('property', 'og:image'), 'https://naturalonly.app/img/og.png');
  assert.equal(meta('property', 'og:image:width'), '1200');
  assert.equal(meta('property', 'og:image:height'), '630');
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
  assert.equal(meta('name', 'twitter:image'), 'https://naturalonly.app/img/og.png');
  assert.equal(meta('name', 'apple-itunes-app'), 'app-id=6788215014');
  // the file itself: a PNG whose IHDR says 1200 × 630, small enough for iMessage and X (< 5 MB)
  const png = readFileSync(new URL('../img/og.png', import.meta.url));
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  assert.ok(png.length < 5_000_000, `${png.length} bytes`);
});

test('/app link preview: the clothing, home & kitchen title, og:image 1200×630, og:url with the slash, the large card', () => {
  const head = ADS.slice(0, ADS.indexOf('</head>'));
  const meta = (attr, key) => {
    const all = [...head.matchAll(new RegExp(`<meta ${attr}="${key}" content="([^"]*)">`, 'g'))];
    assert.equal(all.length, 1, `${key} once`);
    return all[0][1];
  };
  const T = 'naturalonly — clothing, home &amp; kitchen in natural fibers';
  assert.match(head, new RegExp(`<title>${T}</title>`));
  assert.equal(meta('property', 'og:title'), T);
  assert.equal(meta('name', 'twitter:title'), T);
  assert.equal(meta('property', 'og:image'), 'https://naturalonly.app/img/og.png');
  assert.equal(meta('property', 'og:image:width'), '1200');
  assert.equal(meta('property', 'og:image:height'), '630');
  assert.equal(meta('property', 'og:url'), 'https://naturalonly.app/app/');
  assert.equal(meta('property', 'og:type'), 'website');
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
  assert.equal(meta('name', 'twitter:image'), 'https://naturalonly.app/img/og.png');
  assert.ok(!ADS.includes('one search'), 'the old title is gone');
});

test('/app is noindex with no canonical, and not in the sitemap', () => {
  assert.ok(ADS.includes('<meta name="robots" content="noindex, follow">'));
  assert.ok(!ADS.includes('rel="canonical"'));
  const xml = sitemap(PAGES, '2026-11-14');
  assert.ok(!xml.includes('/app/'), 'a noindex page in the sitemap is flagged by Search Console');
  assert.ok(xml.includes('<loc>https://naturalonly.app/</loc>'));
  assert.ok(!xml.includes('100-percent-silk-socks'), 'noindex fiber pages stay out');
});

test('/app below the fold: the fiber grid (indexed fiber pages only, no brands); footer elastane note and disclosure', () => {
  assert.ok(ADS.includes('href="/100-percent-linen-dresses/"') && ADS.includes('>sweaters for men<'));
  assert.ok(!ADS.includes('100-percent-silk-socks') && !ADS.includes('/brands/flax/'));
  const footer = ADS.slice(ADS.indexOf('<footer>'), ADS.indexOf('</footer>'));
  assert.ok(footer.includes('A small amount of elastane (up to 10%) is allowed for stretch.'));
  assert.ok(footer.includes('naturalonly may earn a commission when you buy through links on this page'));
  assert.ok(ADS.includes(PIXEL_HEAD) && ADS.includes(PIXEL_EVENTS));
});

test('/app carries utm_* params to the App Store and app links; a chip is a plain link (no scheme, no timer)', () => {
  assert.match(ADS, /if \(\/\^utm_\/i\.test\(k\)\) utm\.append\(k, v\)/);
  assert.ok(ADS.includes(`a[href^="https://apps.apple.com/"], a[data-search]`));
  assert.doesNotMatch(ADS, /naturalonly:\/\/|preventDefault|setTimeout/);
  // the go. host's AASA claims the chip URLs (same file as this site's)
  for (const q of ADS_SEARCHES) assert.ok(claimed(appleAppSiteAssociation(), new URL(appSearchLink(q)).pathname + new URL(appSearchLink(q)).search), q);
});

// The pixel's tap handler, run against a stub document: one tap, one event.
function pixelHarness() {
  const handlers = [], sent = [];
  const document = { addEventListener: (type, fn) => handlers.push({ type, fn }) };
  const window = { oaiq: (...a) => sent.push(a) };
  new Function('document', 'window', 'oaiq', PIXEL_EVENTS.replace(/<\/?script>/g, ''))(document, window, window.oaiq);
  const link = (href, { sponsored = false, search = false } = {}) => {
    const u = new URL(href);
    return { hostname: u.hostname, relList: { contains: r => sponsored && r === 'sponsored' }, hasAttribute: n => search && n === 'data-search' };
  };
  const tap = (a, t, type = 'click', button = type === 'click' ? 0 : 1) =>
    handlers.filter(h => h.type === type).forEach(h => h.fn({ button, timeStamp: t, target: { closest: () => a } }));
  return { sent, link, tap };
}

test('pixel: badge tap is lead_created, chip tap is the custom "search" event, product tap is checkout_started', () => {
  const { sent, link, tap } = pixelHarness();
  tap(link('https://apps.apple.com/app/naturalonly/id6788215014?utm_source=chatgpt'), 5000);
  tap(link(appSearchLink('linen dress'), { search: true }), 5010);
  tap(link('https://flax.com/products/a', { sponsored: true }), 5020);
  tap(link('https://naturalonly.app/100-percent-linen-dresses/'), 5030);
  assert.deepEqual(sent, [
    ['measure', 'lead_created', { type: 'customer_action' }],
    ['measure', 'custom', { type: 'custom' }, { custom_event_name: 'search' }],
    ['measure', 'checkout_started', { type: 'contents' }],
  ]);
});

test('pixel: a double tap or a second chip within a second sends one search; a right click sends none', () => {
  const { sent, link, tap } = pixelHarness();
  const chip = link(appSearchLink('cotton pajamas'), { search: true });
  tap(chip, 5000); tap(chip, 5400); tap(link(appSearchLink('linen dress'), { search: true }), 5900);
  tap(chip, 5100, 'auxclick', 2);
  tap(chip, 6500);
  assert.equal(sent.length, 2);
});

// apple-app-site-association (app 1.0.7). A small model of Apple's component
// matching: '/' is the exact path, '?' maps a param to a pattern where '?' is
// one character and '*' any run, and every listed param must match.
function claimed(aasa, url) {
  const u = new URL(url, 'https://naturalonly.app');
  const glob = (p) => new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\?/g, '.').replace(/\*/g, '.*') + '$');
  return aasa.applinks.details.some((d) => d.components.some((c) =>
    glob(c['/']).test(u.pathname) &&
    Object.entries(c['?'] || {}).every(([k, p]) => u.searchParams.has(k) && glob(p).test(u.searchParams.get(k)))));
}

test('GTM: both snippets, once each, at the top of <head> and right after <body>', () => {
  assert.equal(GTM_ID, 'GTM-WC8438HQ');
  const page = '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="UTF-8">\n</head>\n<body class="x">\n  <header class="page-head"></header>\n</body>\n</html>';
  const out = withGtm(page);
  assert.equal(out.split(GTM_ID).length - 1, 2, 'the script and the noscript iframe');
  assert.ok(out.includes(`<head>\n  ${GTM_HEAD}\n  ${GTAG_HEAD}\n  ${ATTRIBUTION_HEAD}\n  <meta charset`), 'first thing in <head>, the Google tag and attribution right after');
  assert.equal(GOOGLE_ADS_ID, 'AW-18579872680');
  assert.equal(out.split('gtag/js?id=AW-18579872680').length - 1, 1, 'gtag.js once');
  assert.match(GTAG_HEAD, /function gtag\(\)\{dataLayer\.push\(arguments\);\}gtag\('js', new Date\(\)\);gtag\('config', 'AW-18579872680'\);/);
  assert.throws(() => withGtm(page.replace('</head>', `${GTAG_HEAD}</head>`)), /already carries the Google tag for AW-/);
  assert.ok(out.includes(`<body class="x">\n  ${GTM_BODY}\n  <header`), 'first thing in <body>, not in <header>');
  assert.match(GTM_HEAD, /googletagmanager\.com\/gtm\.js\?id='\+i\+dl/);
  assert.match(GTM_HEAD, /\(window,document,'script','dataLayer','GTM-WC8438HQ'\)/);
  assert.match(GTM_BODY, /<noscript><iframe src="https:\/\/www\.googletagmanager\.com\/ns\.html\?id=GTM-WC8438HQ"/);
  assert.throws(() => withGtm('<html><body></body></html>'), /no <head> or <body>/);
  assert.throws(() => withGtm(out), /already carries/);
});

test('GTM: every HTML file the build writes goes through writeHtml', () => {
  const src = readFileSync(new URL('./build-site.mjs', import.meta.url), 'utf8');
  const main = src.slice(src.indexOf('fs.rmSync(out'));
  assert.equal((main.match(/writeHtml\(/g) || []).length, 4, 'static pages, index, generated pages, /app');
  assert.doesNotMatch(main, /writeFileSync\([^)]*'index\.html'/, 'no HTML written around it');
  // the one exception: /go redirects, through writeRedirect only
  assert.equal((main.match(/writeRedirect\(/g) || []).length, 1, 'writeRedirect is used once, for the /go pages');
  assert.match(main, /for \(const g of goPages\) \{[\s\S]*?writeRedirect\(path\.join\(out, g\.slug, 'index\.html'\), g\.html\);/);
  assert.match(main, /if \(f\.endsWith\('\.html'\)\)/);
  for (const f of ['index.html', 'privacy.html', 'terms.html', 'confirmed.html']) {
    const html = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!html.includes(GTM_ID), `${f} must not carry its own copy`);
    assert.ok(!html.includes('gtag/js'), `${f} must not carry its own Google tag`);
    withGtm(html);   // throws if the page has no <head>/<body>
  }
});

atest('GTM: the Android waitlist pushes waitlist_signup only when the insert succeeds', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const s = html.slice(html.indexOf('function handleSignup'));
  const script = s.slice(0, s.indexOf('</script>'));
  const run = async (res) => {
    const gtagCalls = []; const window = { gtag: (...a) => gtagCalls.push(a) }; let shown = 0;
    const bodies = [];
    const fetch = (url, opts) => { bodies.push(JSON.parse(opts.body)); return res instanceof Error ? Promise.reject(res) : Promise.resolve(res); };
    window.naturalonlyAttribution = () => ({ source: '/app/', utm_source: 'google', utm_medium: 'cpc', utm_campaign: null, gclid: 'G1', fbclid: null, email: 'not@this.one' });
    const input = { value: 'a@b.co', style: {} };
    const document = { getElementById: () => input };
    const fn = new Function('window', 'document', 'fetch', 'showSuccess', 'SUPABASE_URL', 'SUPABASE_ANON_KEY',
      `${script}; return handleSignup;`)(window, document, fetch, () => { shown++; }, 'https://x', 'key');
    fn();
    await new Promise(r => setTimeout(r, 0));
    return { pushed: window.dataLayer || [], shown, gtagCalls, bodies };
  };
  return Promise.all([run({ ok: true }), run({ ok: false, status: 409 }), run(new Error('offline'))]).then(([ok, dup, off]) => {
    assert.deepEqual(ok.pushed, [{ event: 'waitlist_signup' }]); assert.equal(ok.shown, 1);
    assert.deepEqual(ok.bodies, [{ source: '/app/', utm_source: 'google', utm_medium: 'cpc', utm_campaign: null, gclid: 'G1', fbclid: null, email: 'a@b.co' }],
      'the attribution fields go with the email, and the typed email wins');
    assert.deepEqual(ok.gtagCalls, [['event', 'conversion', { send_to: WAITLIST_CONVERSION }]], 'one Google Ads conversion');
    assert.deepEqual(dup.pushed, []); assert.equal(dup.shown, 1); assert.deepEqual(dup.gtagCalls, []);
    assert.deepEqual(off.pushed, []); assert.equal(off.shown, 1); assert.deepEqual(off.gtagCalls, []);
  });
});

// a visit: each page runs ATTRIBUTION_HEAD against one shared sessionStorage
function attributionVisit(pages, { storageThrows = false } = {}) {
  const store = {};
  const sessionStorage = storageThrows ? { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }
    : { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const code = ATTRIBUTION_HEAD.replace(/^<script>|<\/script>$/g, '');
  return pages.map((url) => {
    const u = new URL(url, 'https://naturalonly.app');
    const window = { location: { search: u.search, pathname: u.pathname }, sessionStorage };
    new Function('window', 'URLSearchParams', code)(window, URLSearchParams);
    return window.naturalonlyAttribution();
  });
}

test('attribution: the landing fields last the whole visit; a new ad click replaces them', () => {
  const nulls = Object.fromEntries(ATTRIBUTION_FIELDS.map((k) => [k, null]));
  const [land, home, ad2] = attributionVisit(['/app/?utm_source=google&utm_medium=cpc&utm_campaign=launch&gclid=G1&q=x', '/', '/?fbclid=F2']);
  assert.deepEqual(land, { ...nulls, source: '/app/', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'launch', gclid: 'G1' });
  assert.deepEqual(home, land, 'signing up on / later in the visit keeps the /app/ landing');
  assert.deepEqual(ad2, { ...nulls, source: '/', fbclid: 'F2' });
  const [organic, later] = attributionVisit(['/cotton/', '/?source=newsletter']);
  assert.deepEqual(organic, { ...nulls, source: '/cotton/' });
  assert.deepEqual(later, organic, 'source alone is not a new click');
  assert.deepEqual(attributionVisit(['/?source=qr'])[0], { ...nulls, source: 'qr' });
  assert.equal(attributionVisit([`/?utm_campaign=${'x'.repeat(300)}`])[0].utm_campaign.length, 200);
  assert.deepEqual(attributionVisit(['/app/?gclid=G'], { storageThrows: true })[0], { ...nulls, source: '/app/', gclid: 'G' }, 'blocked storage: this page still reports');
});

test('attribution: every written page carries the script once, after the Google tag', () => {
  const out = withGtm('<html><head></head><body></body></html>');
  assert.equal(out.split(ATTRIBUTION_HEAD).length, 2);
  assert.ok(out.indexOf(ATTRIBUTION_HEAD) > out.indexOf(GTAG_HEAD));
  assert.throws(() => withGtm(`<html><head>${ATTRIBUTION_HEAD}</head><body></body></html>`), /attribution/);
});

test('AASA: the app id is team 9QFXN8AZX2 + app.naturalonly', () => {
  assert.deepEqual(appleAppSiteAssociation().applinks.details.map((d) => d.appIDs), [['9QFXN8AZX2.app.naturalonly']]);
});

test('AASA claims /app only with a non-empty q', () => {
  const a = appleAppSiteAssociation();
  for (const url of ['/app?q=linen%20dress', '/app/?q=linen', "/app?utm_source=meta&q=men's%20wool%20sweater"]) assert.ok(claimed(a, url), url);
  for (const url of ['/app', '/app/', '/app?q=', '/app?utm_source=meta', '/', '/100-percent-linen-dresses/?q=linen', '/privacy', '/brands/kowtow/'])
    assert.ok(!claimed(a, url), url);
});

test('AASA is written at the path Apple fetches, no extension, as JSON', () => {
  assert.equal(AASA_PATH, '.well-known/apple-app-site-association');
  const src = readFileSync(new URL('./build-site.mjs', import.meta.url), 'utf8');
  assert.match(src, /fs\.writeFileSync\(path\.join\(out, AASA_PATH\), JSON\.stringify\(appleAppSiteAssociation\(\), null, 2\)/);
});

test('/go/meta, /go/family, /go/ig and /go/promoters: App Store campaign links with provider 129096176 and their own ct', () => {
  assert.equal(GO_LINKS.meta, 'https://apps.apple.com/us/app/naturalonly/id6788215014?pt=129096176&ct=meta-cotton-jan&mt=8');
  assert.equal(GO_LINKS.family, 'https://apps.apple.com/us/app/naturalonly/id6788215014?pt=129096176&ct=family&mt=8');
  assert.equal(GO_LINKS.ig, 'https://apps.apple.com/us/app/naturalonly/id6788215014?pt=129096176&ct=ig-bio&mt=8');
  assert.equal(GO_LINKS.promoters, 'https://apps.apple.com/us/app/naturalonly/id6788215014?pt=129096176&ct=promoters&mt=8');
  const cts = Object.values(GO_LINKS).map(u => new URL(u).searchParams.get('ct'));
  assert.equal(new Set(cts).size, cts.length, 'every /go link has its own campaign token');
});

test('/go page: JS redirect only (no meta refresh, which Meta\'s crawler follows), noindex, no tags or pixel', () => {
  for (const [name, to] of Object.entries(GO_LINKS)) {
    const { slug, html } = goPage(name, to);
    assert.equal(slug, `${GO_SLUG}/${name}`);
    const amp = to.replace(/&/g, '&amp;');
    assert.doesNotMatch(html, /http-equiv/i, 'no meta refresh');
    assert.ok(html.includes(`location.replace(${JSON.stringify(to)})`), 'JS redirect, replace (Back skips the page)');
    assert.ok(html.indexOf('location.replace') < html.indexOf('</head>'), 'redirect runs in the head');
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.ok(!html.includes(GTM_ID) && !html.includes('oaiq') && !html.includes('gtag'), 'no Tag Manager, Google tag or pixel');
    // the fallback: one centred button link in the site's colours
    assert.ok(html.includes(`<a href="${amp}">Get naturalonly on the App Store</a>`));
    assert.match(html, /body \{ display: flex; align-items: center; justify-content: center;/);
    assert.match(html, /a \{ background: #6B3F2A; color: #F7F4EF; border-radius: 12px;/);
  }
});

test('/go page: Open Graph tags for link crawlers, og:url the page\'s own URL, the home page\'s og image', () => {
  assert.equal(GO_OG_TITLE, 'naturalonly – free on iOS');
  assert.equal(GO_OG_DESCRIPTION, 'A search engine for clothing, home and kitchen made from natural fibers.');
  const home = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const homeImage = /<meta property="og:image" content="([^"]+)">/.exec(home)[1];
  for (const [name, to] of Object.entries(GO_LINKS)) {
    const { html } = goPage(name, to);
    assert.ok(html.includes(`<meta property="og:title" content="naturalonly – free on iOS">`));
    assert.ok(html.includes(`<meta property="og:description" content="${GO_OG_DESCRIPTION}">`));
    assert.ok(html.includes(`<meta property="og:url" content="https://naturalonly.app/go/${name}/">`));
    assert.ok(html.includes(`<meta property="og:image" content="${homeImage}">`));
    assert.ok(!/og:url" content="https:\/\/apps\.apple/.test(html), 'og:url is never the store');
  }
});

test('/go page: names are slug-safe and targets are App Store links only', () => {
  assert.throws(() => goPage('Meta', GO_LINKS.meta), /lower-case/);
  assert.throws(() => goPage('a/b', GO_LINKS.meta), /lower-case/);
  assert.throws(() => goPage('x', 'https://example.com/?ct=x'), /only App Store/);
  assert.throws(() => goPage('x', 'http://apps.apple.com/app/id1'), /only App Store/);
});

test('/go pages are built, written without Tag Manager, kept out of the sitemap, and /go is a reserved slug', () => {
  const src = readFileSync(new URL('./build-site.mjs', import.meta.url), 'utf8');
  assert.match(src, /const goPages = Object\.entries\(GO_LINKS\)\.map\(\(\[name, to\]\) => goPage\(name, to\)\);/);
  assert.match(src, /const slugs = \[ADS_SLUG, GO_SLUG, /);
  assert.match(src, /writeRedirect\(path\.join\(out, g\.slug, 'index\.html'\), g\.html\);/);
  assert.ok(!/sitemap\([^)]*goPages/.test(src));
});

for (const [name, fn] of asyncTests) {
  try { await fn(); passed++; console.log(`  ok   ${name}`); }
  catch (e) { failed++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
test('the catalog read is apparel only: home rows never reach a page or a count (v4.44 department)', () => {
  for (const [size, after] of [[1000, null], [500, 'abc-123']]) {
    const q = catalogPageQuery(size, after);
    assert.match(q, /^products\?select=/);
    assert.match(q, /&is_active=eq\.true&department=eq\.apparel/);
    assert.ok(!/department=eq\.home|department=neq/.test(q), q);
    assert.match(q, new RegExp(`&limit=${size}$`));
    if (after) assert.match(q, /&id=gt\.abc-123&order=id/); else assert.ok(!q.includes('id=gt.'));
  }
  // readCatalog reads through it, never a hand-written products query
  const src = readFileSync(new URL('./build-site.mjs', import.meta.url), 'utf8');
  assert.match(src, /rest\(catalogPageQuery\(size, after\), key\)/);
  assert.equal((src.match(/rest\(`products\?/g) || []).length, 0, 'no other products read');
});

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
