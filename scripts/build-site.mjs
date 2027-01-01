#!/usr/bin/env node
/**
 * naturalonly.app — static page build.
 *
 * Reads the live catalog from Supabase (anon key, the same read the app does)
 * and writes plain HTML into _site/, next to copies of the hand-written pages
 * (index, privacy, terms, confirmed). .github/workflows/pages.yml uploads _site/
 * to GitHub Pages; nothing generated is committed.
 *
 *   SUPABASE_ANON_KEY=… node scripts/build-site.mjs           build into _site/
 *   node scripts/build-site.mjs --out /tmp/x                   build elsewhere
 *
 * THE "100%" CLAIM
 *   products.fiber is the garment's MAIN fiber, not proof it is 100% of it: a
 *   55/45 linen-cotton row is filed under linen, and natural fiber plus a little
 *   elastane passes the catalog's fiber rule. purity() reads attrs.material_raw
 *   (the brand's own fabric text) and only a 'single' reading of the page's fiber
 *   goes on a "100% X" page. A bare one-fiber text with no percentage
 *   ("organic cotton") counts only when the description names no other fiber
 *   and no stretch — the same reasoning-from-absence the fiber policy uses.
 *
 * A page with fewer than MIN_STYLES qualifying styles is still built, but
 * noindex and left out of the sitemap.
 *
 * /app/ is the paid-ads landing page (adsPage): noindex, not in the sitemap.
 * /go/<name>/ are App Store campaign redirects (GO_LINKS): noindex, not in the sitemap.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SITE = 'https://naturalonly.app';
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://nmrjhcmqsmasquktihvd.supabase.co';
const APP_STORE = 'https://apps.apple.com/app/naturalonly/id6788215014';
const MIN_STYLES = 12;
const MAX_CARDS = 72;          // per fiber page; brand pages cap each section
const MIN_LIVE_ROWS = 5000;    // fewer means a broken read, not a small catalog: fail, don't deploy
const STATIC_FILES = ['index.html', 'privacy.html', 'terms.html', 'confirmed.html', 'CNAME', 'site.css', 'app-store-badge.svg'];
const STATIC_DIRS = ['img'];

// ── OpenAI Ads pixel ─────────────────────────────────────────────────────────
// One copy, put in every generated page and, at copy time, into index.html
// (its <head> carries a marker comment instead). The two conversions are the
// SDK's standard events (Ads Manager has no custom type); each one's data.type
// must be its SDK category or the SDK drops it:
//   lead_created      { type: 'customer_action' }  a tap on any App Store link
//                     (the OpenAI SDK's standard name: renaming it would make it a
//                     custom event Ads Manager can't optimise on. Not the GTM
//                     dataLayer, whose waitlist event is 'waitlist_signup'.)
//   checkout_started  { type: 'contents' }         a tap on any affiliate product link (rel="sponsored")
// and one custom event, which the SDK takes but Ads Manager can't optimise on:
//   custom "search"   { type: 'custom' }           a tap on a search chip (data-search), /app only
// The SDK queues the call and flushes by beacon on pagehide, so a link that
// leaves the page still reports. It sends each call once (checked 2026-11-03 with
// its network stubbed: a tap, and a tap whose send was cut off by the page hiding).
export const PIXEL_ID = 'N364gzhZ9B1oiGKviY5sY7';
export const PIXEL_HEAD = `<script>!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f)}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"${PIXEL_ID}",debug:false});</script>`;
export const PIXEL_EVENTS = `<script>
    // One tap, one event: only the primary button's click and the middle button's
    // auxclick count (a browser that fires both for one press, or a double tap,
    // must not send two), and each event name at most once a second.
    var oaiqLast = {};
    ['click', 'auxclick'].forEach(function (type) {
      document.addEventListener(type, function (e) {
        if (e.button !== (type === 'click' ? 0 : 1)) return;
        var a = e.target.closest && e.target.closest('a[href]'); if (!a || !window.oaiq) return;
        var name = a.hostname === 'apps.apple.com' ? 'lead_created' : a.relList.contains('sponsored') ? 'checkout_started'
          : a.hasAttribute('data-search') ? 'search' : null;
        if (!name || e.timeStamp - (oaiqLast[name] || -1e9) < 1000) return;
        oaiqLast[name] = e.timeStamp;
        if (name === 'search') oaiq('measure', 'custom', { type: 'custom' }, { custom_event_name: 'search' });
        else oaiq('measure', name, { type: name === 'lead_created' ? 'customer_action' : 'contents' });
      }, true);
    });
  </script>`;
const PIXEL_MARKER = '<!-- OpenAI Ads pixel: inserted here by scripts/build-site.mjs -->';

// ── Google Tag Manager ───────────────────────────────────────────────────────
// Container GTM-WC8438HQ (2026-11-19) on EVERY page the build writes: generated
// pages, /app/, and the hand-written ones (index, privacy, terms, confirmed),
// added at write time (writeHtml) so no page can miss it. Google's two
// snippets: the script as high in <head> as possible, the noscript iframe
// right after <body>. index.html's Android waitlist pushes a 'waitlist_signup'
// dataLayer event when the insert succeeds (named apart from the OpenAI pixel's
// lead_created, an App Store tap, 2026-11-19); what GTM does with it is set up
// in the container, not here.
//
// The Google tag (gtag.js) for Google Ads AW-18579872680 (Cody, 2026-11-20) goes
// right after GTM's script on every page: the container loads only gtm.js and an
// Ads remarketing pixel, so window.gtag was undefined. It defines gtag, and
// index.html's waitlist calls gtag('event', 'conversion', …) beside the
// dataLayer push. The conversion is sent here, on the page; a GTM conversion tag
// on waitlist_signup as well would count every signup twice.
export const GTM_ID = 'GTM-WC8438HQ';
export const GOOGLE_ADS_ID = 'AW-18579872680';
export const WAITLIST_CONVERSION = `${GOOGLE_ADS_ID}/KcC1CM3ynbwdEKi3yZtF`;
export const GTAG_HEAD = `<!-- Google tag (gtag.js) --><script async src="https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ADS_ID}"></script><script>window.dataLayer = window.dataLayer || [];function gtag(){dataLayer.push(arguments);}gtag('js', new Date());gtag('config', '${GOOGLE_ADS_ID}');</script>`;
export const GTM_HEAD = `<!-- Google Tag Manager --><script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_ID}');</script><!-- End Google Tag Manager -->`;
export const GTM_BODY = `<!-- Google Tag Manager (noscript) --><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript><!-- End Google Tag Manager (noscript) -->`;

// ── Waitlist attribution ─────────────────────────────────────────────────────
// Where a waitlist signup came from (v4.32 columns on public.waitlist, run
// 2026-11-23). Every page keeps the visit's landing fields in sessionStorage,
// so a visitor who lands on /app/?utm_… and signs up on / is still credited:
// the first page of the visit stores them, and a later page whose URL carries
// any campaign field (a new ad click) replaces them. source is ?source=, else
// the landing page's path. index.html's signup sends naturalonlyAttribution()
// with the email. Values are cut to 200 characters; storage that throws
// (private mode, blocked) leaves the fields null.
export const ATTRIBUTION_FIELDS = ['source', 'utm_source', 'utm_medium', 'utm_campaign', 'gclid', 'fbclid'];
export const ATTRIBUTION_KEY = 'naturalonly_attribution';
export const ATTRIBUTION_HEAD = `<script>(function(w){var F=${JSON.stringify(ATTRIBUTION_FIELDS)},K='${ATTRIBUTION_KEY}',a={};try{var p=new URLSearchParams(w.location.search),c=false;F.forEach(function(k){var v=p.get(k);if(v){a[k]=v.slice(0,200);if(k!=='source')c=true;}});if(!a.source)a.source=w.location.pathname.slice(0,200);var s=w.sessionStorage,old=s.getItem(K);if(old&&!c)a=JSON.parse(old);else s.setItem(K,JSON.stringify(a));}catch(e){}w.naturalonlyAttribution=function(){var o={};F.forEach(function(k){o[k]=typeof a[k]==='string'?a[k]:null;});return o;};})(window);</script>`;

/** A page with both GTM snippets, the Google tag and the attribution script, once
 *  each. Throws on a page without <head> and <body> tags, or one that already
 *  carries any of them. Pure; tested. */
export function withGtm(html) {
  const head = /<head(?:\s[^>]*)?>/i, body = /<body(?:\s[^>]*)?>/i;
  if (!head.test(html) || !body.test(html)) throw new Error('page has no <head> or <body> tag for Google Tag Manager');
  if (html.includes(GTM_ID)) throw new Error(`page already carries ${GTM_ID}`);
  // the script URL, not the bare id: index.html's conversion call names the id too
  if (html.includes(`gtag/js?id=${GOOGLE_ADS_ID}`)) throw new Error(`page already carries the Google tag for ${GOOGLE_ADS_ID}`);
  if (html.includes(`'${ATTRIBUTION_KEY}'`)) throw new Error('page already carries the attribution script');
  return html.replace(head, m => `${m}\n  ${GTM_HEAD}\n  ${GTAG_HEAD}\n  ${ATTRIBUTION_HEAD}`).replace(body, m => `${m}\n  ${GTM_BODY}`);
}

/** Every HTML file the build writes goes through here. */
function writeHtml(file, html) {
  fs.writeFileSync(file, withGtm(html));
}

/** The one HTML written without Tag Manager: a /go redirect, gone before tags would load. */
function writeRedirect(file, html) {
  if (!html.includes('location.replace(')) throw new Error(`${file} is not a redirect page`);
  fs.writeFileSync(file, html);
}

// ── purity ───────────────────────────────────────────────────────────────────

/** Natural fiber families, as material text names them. Order is display order. */
const FAMILIES = [
  ['cotton', /\b(cotton|pima|supima)\b/],
  ['linen', /\b(linen|flax)\b/],
  ['wool', /\b(wool|merino|lambswool)\b/],
  ['cashmere', /\bcashmere\b/],
  ['hemp', /\bhemp\b/],
  ['silk', /\bsilk\b/],
  ['alpaca', /\balpaca\b/],
  ['yak', /\byak\b/],
  ['mohair', /\bmohair\b/],
  ['camel', /\bcamel hair\b/],
  ['ramie', /\bramie\b/],
];
/** Anything that makes a garment not one natural fiber: synthetics, regenerated cellulose, non-textile parts. */
const NOT_NATURAL = /\b(elastane|spandex|lycra|elasterell|polyester|poly|nylon|polyamide|acrylic|polypropylene|polyurethane|pu|viscose|rayon|modal|lyocell|tencel|bamboo|cupro|acetate|metallic|lurex|leather|suede|rubber|feathers?|(goose|duck) down)\b|\bdown[- ](fill|filled|insulat)/;

function familiesIn(text) {
  return FAMILIES.filter(([, re]) => re.test(text)).map(([f]) => f);
}

/** Drop what the text says the garment is NOT: "no spandex", "lycra-free", "free of polyester", "without nylon". */
function withoutNegations(text) {
  return text.replace(/\b(no|without|free (of|from))\s+[a-z®-]+/g, ' ').replace(/\b[a-z]+-free\b/g, ' ');
}

/** 100% one fiber by its percentages: every figure is 100, or they add up to 100 (80% cotton + 20% recycled cotton). */
function percentSaysWhole(text) {
  const pcts = [...text.matchAll(/(\d{1,3}(?:\.\d+)?)\s?%/g)].map(x => Number(x[1]));
  if (!pcts.length) return null;
  return pcts.every(p => p === 100) || Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) < 0.01;
}

/**
 * What a row's fabric text says it is made of. Pure; tested.
 *   { kind: 'single', fiber }   100% one natural fiber
 *   { kind: 'blend', fibers }   natural fibers only, more than one
 *   { kind: 'synthetic' }       names elastane, polyester, viscose, …
 *   { kind: 'unknown' }         no text, no fiber, or percentages that do not add up to one fiber
 */
export function purity(materialRaw, description = '') {
  const m = withoutNegations(String(materialRaw ?? '').toLowerCase());
  const d = withoutNegations(String(description ?? '').toLowerCase());
  if (!m.trim()) return fromDescription(d);
  if (NOT_NATURAL.test(m)) return { kind: 'synthetic' };
  const fams = familiesIn(m);
  if (!fams.length) return { kind: 'unknown' };
  if (fams.length > 1) return { kind: 'blend', fibers: fams };
  const whole = percentSaysWhole(m);
  if (whole !== null) return whole ? { kind: 'single', fiber: fams[0] } : { kind: 'unknown' };
  // No percentage: one fiber named, so it reads as 100% only if nothing else says otherwise.
  if (NOT_NATURAL.test(d) || /\bstretch\b/.test(d)) return { kind: 'unknown' };
  const other = familiesIn(d).filter(f => f !== fams[0]);
  return other.length ? { kind: 'unknown' } : { kind: 'single', fiber: fams[0] };
}

/**
 * No fabric field (Frank & Eileen, Hill House, Boden): the description counts
 * only when it states the percentages itself — "100% linen" — names one fiber,
 * and nothing synthetic or stretchy. Never a blend or a bare-name reading.
 */
function fromDescription(d) {
  if (NOT_NATURAL.test(d) || /\bstretch\b/.test(d)) return { kind: 'unknown' };
  const fams = familiesIn(d);
  if (fams.length !== 1 || !/100\s?%/.test(d) || percentSaysWhole(d) !== true) return { kind: 'unknown' };
  return { kind: 'single', fiber: fams[0] };
}

// ── affiliate link (lib/affiliate.ts in natural-only, same order) ───────────

export function appendAffiliateParam(url, param) {
  const clean = String(param ?? '').trim().replace(/^[?&]+/, '');
  if (!clean) return url;
  const query = url.split('#')[0].split('?')[1] ?? '';
  if (query.split('&').includes(clean)) return url;
  return url.includes('?') ? `${url}&${clean}` : `${url}?${clean}`;
}

export function resolveAffiliateUrl(productUrl, brand) {
  const url = String(productUrl ?? '').trim();
  if (!url) return null;
  const template = String(brand?.affiliate_url_template ?? '').trim();
  if (template.includes('{url}')) return template.split('{url}').join(encodeURIComponent(url));
  if (brand?.affiliate_param) return appendAffiliateParam(url, brand.affiliate_param);
  return url;
}

// ── pages ────────────────────────────────────────────────────────────────────

const TEE = /\b(t-?shirts?|tees?|tee shirts?)\b/i;
const JEANS = /\b(jeans?|denim)\b/i;

/** Category → the plural a shopper searches. Uncategorized rows get no page. */
const CATEGORY_NOUNS = [
  ['shirt', 'shirts'], ['sweater', 'sweaters'], ['pants', 'pants'], ['dress', 'dresses'], ['underwear', 'underwear'],
  ['jacket', 'jackets'], ['tank', 'tank tops'], ['shorts', 'shorts'], ['sleepwear', 'pajamas'], ['socks', 'socks'],
  ['hoodie', 'hoodies'], ['set', 'sets'], ['sweatpants', 'sweatpants'], ['skirt', 'skirts'], ['leggings', 'leggings'],
  ['accessories', 'accessories'],
];
/** Every fiber × category page there could be: each category, plus t-shirts and jeans cut out of shirts and pants. Display order. */
const CATEGORY_PAGES = [
  ...CATEGORY_NOUNS.flatMap(([cat, noun]) => [
    { noun, test: r => r.category === cat },
    ...(cat === 'shirt' ? [{ noun: 't-shirts', test: r => r.category === 'shirt' && TEE.test(r.name) }] : []),
    ...(cat === 'pants' ? [{ noun: 'jeans', test: r => r.category === 'pants' && JEANS.test(r.name) }] : []),
  ]),
];
/** The first pages (the spec's list, by search demand): always built, so their URLs never 404; noindex under MIN_STYLES like any other. */
const CURATED = new Set(['cotton t-shirts', 'linen pants', 'cotton underwear', 'cotton jeans', 'cashmere sweaters', 'wool socks',
  'cotton pajamas', 'cotton leggings', 'linen shirts', 'cotton sweatpants', 'linen dresses', 'cotton hoodies', 'silk pajamas',
  'hemp t-shirts', 'cotton dresses']);
/** The page's "why" copy, where the usual version of the thing is a blend. */
const WHY = {
  'cotton jeans': 'Most jeans today are cut from stretch denim — cotton with 1–2% elastane. These are rigid, 100% cotton denim.',
  'wool socks': 'Nearly every wool sock adds nylon for durability and elastane for fit. These are knit from wool alone.',
  'cotton leggings': 'Leggings almost always rely on elastane for stretch. These get their stretch from the knit, not from synthetics.',
};
/** Gender splits: a page gets a "for men" and a "for women" URL when each side has MIN_STYLES. Unisex rows count on both. */
const GENDERS = [['W', 'women'], ['M', 'men']];

/**
 * A gendered page's order: styles for that gender only first, then unisex
 * ones, each keeping toStyles' order. Many-colour unisex styles (Rough Linen's
 * robes) otherwise led /100-percent-linen-pajamas-for-men/. Pure; tested.
 */
export function ownGenderFirst(styles, g) {
  const own = s => s.g.length === 1 && s.g[0] === g;
  return [...styles.filter(own), ...styles.filter(s => !own(s))];
}

/**
 * Which fiber × category (× gender) pages to build, each with its styles:
 * every combination with MIN_STYLES single-fiber styles, the curated ones
 * whatever their count, and the gender pair where both sides reach MIN_STYLES.
 */
function planFiberPages(rows, brands) {
  const byFiber = new Map();
  for (const r of rows) {
    if (r.purity.kind !== 'single') continue;
    if (!byFiber.has(r.purity.fiber)) byFiber.set(r.purity.fiber, []);
    byFiber.get(r.purity.fiber).push(r);
  }
  const plans = [];
  for (const [fiber] of FAMILIES) {
    for (const c of CATEGORY_PAGES) {
      const key = `${fiber} ${c.noun}`;
      const qualifying = (byFiber.get(fiber) || []).filter(c.test);
      const styles = toStyles(qualifying, brands);
      if (styles.length < MIN_STYLES && !CURATED.has(key)) continue;
      const base = { fiber, noun: c.noun, slug: `100-percent-${fiber}-${slugify(c.noun)}`, label: `100% ${key}`, why: WHY[key], styles };
      plans.push(base);
      if (styles.length < MIN_STYLES) continue;
      const sides = GENDERS.map(([g, word]) => ({ word, styles: ownGenderFirst(toStyles(qualifying.filter(r => (r.gender || []).includes(g)), brands), g) }));
      if (sides.every(x => x.styles.length >= MIN_STYLES)) {
        for (const x of sides) plans.push({ ...base, gender: x.word, slug: `${base.slug}-for-${x.word}`, label: `${base.label} for ${x.word}`, styles: x.styles });
      }
    }
  }
  return plans;
}

/** A page's "More 100% natural" links: its gender siblings, its fiber's other pages, the same thing in other fibers. */
function relatedForFiber(plan, plans) {
  const bases = plans.filter(p => !p.gender && p.styles.length >= MIN_STYLES && p.slug !== plan.slug);
  const bySize = (a, b) => b.styles.length - a.styles.length;
  return [
    ...plans.filter(p => p.fiber === plan.fiber && p.noun === plan.noun && p.slug !== plan.slug),
    ...bases.filter(p => p.fiber === plan.fiber && p.noun !== plan.noun).sort(bySize).slice(0, 10),
    ...bases.filter(p => p.noun === plan.noun && p.fiber !== plan.fiber).sort(bySize).slice(0, 6),
  ];
}

// Brand pages: every brand with MIN_STYLES single-fiber styles, and every
// data/brands.json entry with any natural-fiber style (noindex under MIN_STYLES
// single-fiber ones). A brand with nothing to list gets no page.

export function slugify(name) {
  return String(name).toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

// ── read ─────────────────────────────────────────────────────────────────────

async function rest(query, key) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Supabase ${query.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** PostgREST's answer when Postgres cancelled the query: statement timeout (57014). */
const isTimeout = e => /"code":"57014"|statement timeout/.test(e.message);

/**
 * Every row of a query, keyset-paged by id. A page that hits the statement
 * timeout is asked again at half the size, down to `minPage`, then five more
 * tries there; the smaller size holds for the rest of the read. The same
 * pattern as natural-only's pipeline-run.mjs selectAll. `page(size, afterId)`
 * returns that page's rows. Tested.
 */
export async function readAll(page, { startPage = 1000, minPage = 25, waitMs = 1000, log = console.log } = {}) {
  const out = []; let last = null, size = startPage;
  for (;;) {
    let rows;
    for (let floorTries = 0; ; ) {
      try { rows = await page(size, last); break; }
      catch (e) {
        if (!isTimeout(e)) throw e;
        if (size > minPage) size = Math.max(minPage, Math.floor(size / 2));
        else if (++floorTries > 5) throw e;
        log(`  statement timeout after ${out.length} rows — retrying at ${size} per page`);
        await new Promise(r => setTimeout(r, waitMs * (floorTries + 1)));
      }
    }
    out.push(...rows);
    if (rows.length < size) return out;
    last = rows.at(-1).id;
  }
}

const CATALOG_COLS = 'id,brand,name,price,fiber,category,gender,color,image_url,affiliate_url,availability,listing_key,published_at,description,material:attrs->>material_raw';

/**
 * One page of the live catalog. Apparel only (products.department, v4.44): home
 * textiles (app 1.0.10) never reach the fiber pages, the brand pages or the
 * piece and brand counts. Pure; tested.
 */
export function catalogPageQuery(size, after) {
  return `products?select=${CATALOG_COLS}&is_active=eq.true&department=eq.apparel${after ? `&id=gt.${after}` : ''}&order=id&limit=${size}`;
}

/**
 * One page of every live row, all departments (apparel, home, kitchen): id,
 * brand and department only, for the site-wide counts (readLiveCounts). Pure; tested.
 */
export function liveCountPageQuery(size, after) {
  return `products?select=id,brand,department&is_active=eq.true${after ? `&id=gt.${after}` : ''}&order=id&limit=${size}`;
}

async function readLiveCounts(key) {
  const rows = await readAll((size, after) => rest(liveCountPageQuery(size, after), key));
  if (rows.length < MIN_LIVE_ROWS) throw new Error(`only ${rows.length} live rows counted (expected ≥ ${MIN_LIVE_ROWS}) — refusing to build`);
  return { pieces: rows.length, brands: new Set(rows.map(r => r.brand)).size, kitchen: rows.filter(r => r.department === 'kitchen').length };
}

async function readCatalog(key) {
  const rows = await readAll((size, after) => rest(catalogPageQuery(size, after), key));
  if (rows.length < MIN_LIVE_ROWS) throw new Error(`only ${rows.length} live rows read (expected ≥ ${MIN_LIVE_ROWS}) — refusing to build`);
  const brands = await rest('brands?select=name,url,affiliate_url_template,affiliate_param', key);
  return { rows, brands: new Map(brands.map(b => [b.name, b])) };
}

// ── styles ───────────────────────────────────────────────────────────────────

/** The product's own name, without the colour the scraper appends ("Linen Shirt - Chile"). */
export function baseName(name) {
  return String(name).split(' - ')[0].trim();
}

/**
 * A 480px image where the host resizes: a Quince original is 1.3 MB, its
 * ?w=480&fm=webp 11 KB. Pact (plain S3) and others are left as stored.
 */
export function sizedImage(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.host === 'cdn.shopify.com' || u.host === 'content.gapinc.com') u.searchParams.set('width', '480');
    else if (u.host === 'images.quince.com') { u.searchParams.set('w', '480'); u.searchParams.set('fm', 'webp'); }
    return u.toString();
  } catch { return null; }
}

/**
 * Colourway rows -> one style per brand + listing_key, from available rows only.
 * A style with no available row, or no image, is not shown.
 */
function toStyles(rows, brands) {
  const groups = new Map();
  for (const r of rows) {
    if (r.availability === 'sold_out' || !r.image_url || !r.affiliate_url) continue;
    const k = `${r.brand}|${r.listing_key}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const styles = [];
  for (const rs of groups.values()) {
    rs.sort((a, b) => a.price - b.price || (a.id < b.id ? -1 : 1));
    const rep = rs[0];
    const prices = rs.map(r => Number(r.price));
    const genders = new Set(rs.flatMap(r => r.gender || []));
    styles.push({
      brand: rep.brand,
      name: baseName(rep.name),
      purity: rep.purity,
      material: rep.material,
      min: Math.min(...prices), max: Math.max(...prices),
      colors: new Set(rs.map(r => r.color).filter(Boolean)).size,
      g: [genders.has('W') && 'W', genders.has('M') && 'M', (genders.has('b') || genders.has('g')) && 'K'].filter(Boolean),
      image: sizedImage(rep.image_url),
      href: resolveAffiliateUrl(rep.affiliate_url, brands.get(rep.brand)),
      published: rs.reduce((t, r) => (r.published_at > t ? r.published_at : t), ''),
    });
  }
  // Most colourways first (a proxy for a brand's core styles), then newest.
  return styles.sort((a, b) => b.colors - a.colors || (b.published > a.published ? 1 : -1) || a.name.localeCompare(b.name));
}

// ── html ─────────────────────────────────────────────────────────────────────

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

function fiberLabel(p) {
  if (p.kind === 'single') return `100% ${p.fiber}`;
  if (p.kind === 'blend') return p.fibers.join(' / ');
  return '';
}

function card(s, { showBrand = true, showFabric = false } = {}) {
  const price = s.min === s.max ? money(s.min) : `${money(s.min)}–${money(s.max)}`;
  const fabric = showFabric && s.material ? s.material : fiberLabel(s.purity);
  // Brands reuse one name across fits ("100% European Linen Pants", women's and men's).
  const who = s.g.length === 1 ? { W: "Women's", M: "Men's", K: "Kids'" }[s.g[0]] : '';
  return `<li class="card" data-g="${s.g.join(' ')}"><a href="${esc(s.href)}" rel="sponsored nofollow noopener" target="_blank">
  <div class="card-img"><img src="${esc(s.image)}" alt="${esc(`${s.brand} ${s.name}`)}" loading="lazy" decoding="async" width="480" height="600"></div>
  <div class="card-body">${showBrand ? `<div class="card-brand">${esc(s.brand)}</div>` : ''}<div class="card-name">${esc(s.name)}</div>
  <div class="card-meta">${price}${s.colors > 1 ? ` · ${s.colors} colors` : ''}</div><div class="card-fiber">${esc([who, fabric].filter(Boolean).join(' · '))}</div></div>
</a></li>`;
}

function chips(styles) {
  const n = g => styles.filter(s => s.g.includes(g)).length;
  const opts = [['', 'All', styles.length], ['W', 'Women', n('W')], ['M', 'Men', n('M')], ['K', 'Kids', n('K')]].filter(o => o[2] > 0);
  if (opts.length <= 2) return '';
  return `<div class="chips" role="group" aria-label="Filter">${opts.map(([g, label], i) =>
    `<button type="button" class="chip" data-f="${g}" aria-pressed="${i === 0}">${label}</button>`).join('')}</div>`;
}

const DISCLOSURE = 'naturalonly may earn a commission when you buy through links on this page, at no extra cost to you.';

function layout({ slug, title, description, h1, lead, body, indexable, related, updated }) {
  const url = `${SITE}/${slug}/`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  ${indexable ? `<link rel="canonical" href="${url}">` : '<meta name="robots" content="noindex, follow">'}
  <meta name="apple-itunes-app" content="app-id=6788215014">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${url}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/site.css">
  ${PIXEL_HEAD}
</head>
<body>
  <nav class="top">
    <a class="nav-wordmark" href="/"><span class="natural">natural</span><span class="only">only</span></a>
    <a href="${APP_STORE}" class="nav-cta">Get the app</a>
  </nav>
  <header class="page-head">
    <h1 class="page-title">${esc(h1)}</h1>
    ${lead}
    <p class="disclosure">${DISCLOSURE}</p>
  </header>
  <main>
${body}
    <aside class="app-band">
      <h2 class="section-title">Search every natural-fiber piece</h2>
      <p class="section-sub">The naturalonly app searches the whole catalog — every fiber, every brand — and checks each listing before it goes live.</p>
      <a href="${APP_STORE}" class="btn-primary">Download free on iOS</a>
    </aside>
    <nav class="related" aria-label="More pages">
      <p class="section-label">More 100% natural</p>
      <ul>${related.filter(r => r.slug !== slug).map(r => `<li><a href="/${r.slug}/">${esc(r.label)}</a></li>`).join('')}</ul>
    </nav>
  </main>
  <footer>
    <div class="footer-wordmark"><span class="natural">natural</span><span class="only">only</span></div>
    <div class="footer-links">
      <a href="mailto:hello@naturalonly.app">Contact</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
    </div>
    <p class="footer-note">${DISCLOSURE} Prices and availability come from each brand's site and can change. Updated ${esc(updated)}.</p>
    <p class="footer-copy">© 2026 CalShep Co LLC · naturalonly</p>
  </footer>
  <script>
    document.querySelectorAll('.chips').forEach(function (group) {
      var grid = group.nextElementSibling;
      group.addEventListener('click', function (e) {
        var b = e.target.closest('.chip'); if (!b) return;
        group.querySelectorAll('.chip').forEach(function (c) { c.setAttribute('aria-pressed', c === b); });
        var f = b.getAttribute('data-f');
        grid.querySelectorAll('.card').forEach(function (li) {
          li.hidden = !!f && li.getAttribute('data-g').split(' ').indexOf(f) < 0;
        });
      });
    });
  </script>
  ${PIXEL_EVENTS}
</body>
</html>
`;
}

/** One fiber page. A gendered page (spec.gender) has no Women / Men chips: its URL already chose. Pure; tested. */
export function fiberPage(spec, related, updated) {
  const styles = spec.styles;
  const shown = styles.slice(0, MAX_CARDS);
  const brandCount = new Set(styles.map(s => s.brand)).size;
  const indexable = styles.length >= MIN_STYLES;
  const title = `${cap(spec.label)} — ${plural(styles.length, 'style')}, no blends | naturalonly`;
  const description = `${plural(styles.length, 'style')} of ${spec.label} from ${plural(brandCount, 'brand')}, checked against each brand's fabric content. No blends, no elastane. Updated nightly.`;
  const lead = `<p class="page-lead">Every piece below is ${esc(`100% ${spec.fiber}`)} by the brand's own fabric listing — no blends, no elastane. ${plural(styles.length, 'style')} from ${plural(brandCount, 'brand')}, in stock as of ${esc(updated)}.</p>`;
  const why = spec.why || `Plenty of ${spec.fiber} ${spec.noun} are really ${spec.fiber} blends, or add elastane for stretch. naturalonly reads the fabric content of every listing and keeps only the ones that are ${spec.fiber} through and through.`;
  const body = `    <section class="grid-section">
      ${spec.gender ? '' : chips(shown)}
      <ul class="grid">
${shown.map(s => card(s)).join('\n')}
      </ul>
      ${styles.length > shown.length ? `<p class="more">Showing ${shown.length} of ${styles.length.toLocaleString('en-US')}. <a href="${APP_STORE}">See them all in the app</a>.</p>` : ''}
    </section>
    <section class="why"><h2>Why some ${esc(`${spec.fiber} ${spec.noun}`)} aren't here</h2><p>${esc(why)}</p></section>`;
  return { slug: spec.slug, label: spec.label, fiber: spec.fiber, noun: spec.noun, gender: spec.gender, styles: styles.length, brands: brandCount, indexable,
    html: layout({ slug: spec.slug, title, description, h1: cap(spec.label), lead, body, indexable, related, updated }) };
}

/** A brand page's opener, by the share of its styles in naturalonly that are 100% one fiber. Pure; tested. */
export function brandOpener(qualifying, total) {
  const share = total ? qualifying / total : 0;
  return share >= 0.9 ? 'Almost all of it.' : share >= 0.6 ? 'Mostly.' : 'Not everything.';
}

function brandPage(name, rows, brands, blurbs, related, updated) {
  const mine = rows.filter(r => r.brand === name);
  const all = toStyles(mine, brands);
  const singles = all.filter(s => s.purity.kind === 'single');
  const blends = all.filter(s => s.purity.kind === 'blend');
  const leftOut = all.length - singles.length - blends.length;   // elastane, or fabric text that does not resolve
  const byFiber = new Map();
  for (const s of singles) {
    if (!byFiber.has(s.purity.fiber)) byFiber.set(s.purity.fiber, []);
    byFiber.get(s.purity.fiber).push(s);
  }
  const fibers = [...byFiber.keys()].sort((a, b) => byFiber.get(b).length - byFiber.get(a).length);
  const main = fibers[0] || 'cotton';
  const mainN = byFiber.get(main)?.length || 0;
  const listed = singles.length + blends.length;
  const slug = `brands/${slugify(name)}`;
  const indexable = singles.length >= MIN_STYLES;

  const parts = [`${mainN.toLocaleString('en-US')} ${mainN === 1 ? 'is' : 'are'} 100% ${main}`];
  const otherSingles = singles.length - mainN;
  if (otherSingles) parts.push(`${otherSingles.toLocaleString('en-US')} ${otherSingles === 1 ? 'is' : 'are'} 100% another natural fiber (${fibers.slice(1).join(', ')})`);
  if (blends.length) parts.push(`${blends.length.toLocaleString('en-US')} ${blends.length === 1 ? 'is a blend' : 'are blends'} of natural fibers`);
  const answer = mainN === all.length && all.length
    ? `Every one of the ${plural(all.length, `${name} style`)} we list is 100% ${main}. That isn't ${name}'s whole catalog: naturalonly lists natural-fiber clothing only.`
    : `${brandOpener(singles.length, all.length)} Of the ${plural(all.length, `${name} style`)} in stock in naturalonly, ${parts.join(', ').replace(/, ([^,]*)$/, ', and $1')}.${leftOut ? ` ${leftOut.toLocaleString('en-US')} more are blends or list a fabric we couldn't verify, so they're left off this page.` : ''} naturalonly lists natural-fiber clothing only — anything with polyester, nylon or acrylic never appears here.`;
  const { blurb, catalog_note: note } = blurbs[name] || {};
  const lead = `<p class="page-lead"><strong>${esc(answer.split('.')[0])}.</strong>${esc(answer.slice(answer.indexOf('.') + 1))}</p>${blurb ? `\n    <p class="brand-blurb">${esc(blurb)}</p>` : ''}${note ? `\n    <p class="brand-blurb">${esc(note)}</p>` : ''}`;

  const sections = [];
  for (const f of fibers) {
    const list = byFiber.get(f);
    const shown = list.slice(0, f === main ? 48 : 24);
    sections.push(`    <section class="grid-section">
      <h2 class="grid-title">100% ${esc(f)} <span>${list.length.toLocaleString('en-US')}</span></h2>
      ${chips(shown)}
      <ul class="grid">
${shown.map(s => card(s, { showBrand: false })).join('\n')}
      </ul>
      ${list.length > shown.length ? `<p class="more">Showing ${shown.length} of ${list.length.toLocaleString('en-US')}. <a href="${APP_STORE}">See them all in the app</a>.</p>` : ''}
    </section>`);
  }
  if (blends.length) {
    const shown = blends.slice(0, 24);
    sections.push(`    <section class="grid-section">
      <h2 class="grid-title">Natural-fiber blends <span>${blends.length.toLocaleString('en-US')}</span></h2>
      <ul class="grid">
${shown.map(s => card(s, { showBrand: false, showFabric: true })).join('\n')}
      </ul>
    </section>`);
  }
  const title = `Is ${name} 100% ${main}? ${plural(listed, 'natural-fiber style')} | naturalonly`;
  const description = `Which ${name} clothing is 100% ${main}? ${plural(mainN, 'style')} checked against ${name}'s own fabric content, plus every other natural-fiber piece. Updated nightly.`;
  return { slug, label: name, name, styles: listed, brands: 1, indexable,
    html: layout({ slug, title, description, h1: `Is ${name} 100% ${main}?`, lead, body: sections.join('\n'), indexable, related, updated }) };
}

// ── /app: the paid-ads landing page ──────────────────────────────────────────
// Phone-first: everything a tap needs sits above the fold, the fiber grid below.
// noindex (ad traffic only). The App Store badge fires lead_created through the
// shared pixel handler; a search chip fires the custom "search" event and links
// to go.naturalonly.app/app?q=…, a universal link (app 1.0.7): iOS opens the
// app's search when it is installed, and otherwise the go. page sends the
// visitor to the App Store. The chips cannot link to naturalonly.app itself:
// iOS keeps a tap on a same-domain universal link in Safari.
// utm_* params on the landing URL ride along on the App Store and app links.

export const ADS_SLUG = 'app';
export const ADS_SEARCHES = ['linen dress', "men's wool sweater", 'linen sheets', 'cast iron skillet'];
const ADS_HEADLINE = '100% natural fibers. No polyester, no nylon, no acrylic.';
const ADS_SUB = 'Clothing and home textiles in 100% natural fibers, plus cookware and kitchen tools with no nonstick coatings and no plastic touching food.';
const ELASTANE_NOTE = 'A small amount of elastane (up to 10%) is allowed for stretch. The 100% pages on this site list single-fiber pieces only.';
export const APP_LINK_HOST = 'https://go.naturalonly.app';

/** The app's search for a query: the go. host's /app?q= (the app routes it to Discover; repo ~/go.naturalonly.app). */
export function appSearchLink(query) {
  return `${APP_LINK_HOST}/app?q=${encodeURIComponent(query)}`;
}

/**
 * The site's one count, every live row in every department (readLiveCounts):
 * pieces rounded down to the thousand ("44,000+"), brands down to the ten
 * ("80+"), so each claim stays true until the next build. Small numbers exact.
 */
export function countFigures(pieces, brands) {
  return {
    pieces: pieces >= 1000 ? `${(Math.floor(pieces / 1000) * 1000).toLocaleString('en-US')}+` : pieces.toLocaleString('en-US'),
    brands: brands >= 10 ? `${Math.floor(brands / 10) * 10}+` : String(brands),
  };
}

/** "44,000+ pieces from 80+ brands. Search anything." (countFigures). */
export function countLine(pieces, brands) {
  const f = countFigures(pieces, brands);
  return `${f.pieces} ${pieces === 1 ? 'piece' : 'pieces'} from ${f.brands} ${brands === 1 ? 'brand' : 'brands'}. Search anything.`;
}

/**
 * The live kitchen count, rounded down to the 25 ("475+"), so the claim stays
 * true until the next build. Under 25, exact. Pure; tested.
 */
export function kitchenFigure(n) {
  return n >= 25 ? `${(Math.floor(n / 25) * 25).toLocaleString('en-US')}+` : String(n);
}

/**
 * index.html's counts: {{LIVE_PRODUCTS}} and {{LIVE_BRANDS}} become the same
 * figures as /app (countFigures), {{LIVE_KITCHEN}} the kitchen figure
 * (kitchenFigure). Throws when the page carries neither of the first two, when
 * it carries {{LIVE_KITCHEN}} with no kitchen count, or when a token is left over. Pure; tested.
 */
export const COUNT_TOKENS = { pieces: '{{LIVE_PRODUCTS}}', brands: '{{LIVE_BRANDS}}', kitchen: '{{LIVE_KITCHEN}}' };
export function fillCounts(html, pieces, brands, kitchen) {
  if (!html.includes(COUNT_TOKENS.pieces) || !html.includes(COUNT_TOKENS.brands)) throw new Error('index.html must carry {{LIVE_PRODUCTS}} and {{LIVE_BRANDS}}');
  if (html.includes(COUNT_TOKENS.kitchen) && !Number.isFinite(kitchen)) throw new Error('index.html carries {{LIVE_KITCHEN}} but no kitchen count was read');
  const f = countFigures(pieces, brands);
  let out = html.split(COUNT_TOKENS.pieces).join(f.pieces).split(COUNT_TOKENS.brands).join(f.brands);
  if (Number.isFinite(kitchen)) out = out.split(COUNT_TOKENS.kitchen).join(kitchenFigure(kitchen));
  if (/\{\{LIVE_[A-Z]+\}\}/.test(out)) throw new Error('index.html has an unknown {{LIVE_…}} token');
  return out;
}

/** The /app page. Pure; tested. */
export function adsPage({ pieces, brands, grid, updated }) {
  const title = 'naturalonly — clothing, home & kitchen in natural fibers';
  const description = `${countLine(pieces, brands)} Every listing checked for polyester, nylon and acrylic.`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="noindex, follow">
  <meta name="apple-itunes-app" content="app-id=6788215014">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${SITE}/${ADS_SLUG}/">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${SITE}/img/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="The naturalonly app: search results and the Deals tab">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:image" content="${SITE}/img/og.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=DM+Sans:wght@300;400;500&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/site.css">
  ${PIXEL_HEAD}
</head>
<body>
  <nav class="top">
    <a class="nav-wordmark" href="/"><span class="natural">natural</span><span class="only">only</span></a>
  </nav>
  <header class="ads-hero">
    <h1 class="ads-headline">${esc(ADS_HEADLINE)}</h1>
    <p class="ads-count">${esc(`${ADS_SUB} ${countLine(pieces, brands)}`)}</p>
    <a class="ads-badge" href="${APP_STORE}"><img src="/app-store-badge.svg" alt="Download on the App Store" width="180" height="60"></a>
    <p class="ads-try">Try a search</p>
    <div class="ads-searches">
${ADS_SEARCHES.map(q => `      <a class="ads-search" href="${esc(appSearchLink(q))}" data-search>${esc(q)}</a>`).join('\n')}
    </div>
  </header>
  <main>
    <section class="ads-fibers">
      <p class="section-label">Browse by fiber</p>
      <h2 class="section-title">100% one fiber, nothing else</h2>
      <p class="section-sub">Every piece on these pages is a single natural fiber by the brand's own fabric listing. Updated nightly.</p>
${grid}
    </section>
  </main>
  <footer>
    <div class="footer-wordmark"><span class="natural">natural</span><span class="only">only</span></div>
    <div class="footer-links">
      <a href="mailto:hello@naturalonly.app">Contact</a>
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
    </div>
    <p class="footer-note">${esc(ELASTANE_NOTE)}</p>
    <p class="footer-note">${DISCLOSURE} Updated ${esc(updated)}.</p>
    <p class="footer-copy">© 2026 CalShep Co LLC · naturalonly</p>
  </footer>
  ${PIXEL_EVENTS}
  <script>
    (function () {
      var utm = new URLSearchParams();
      new URLSearchParams(location.search).forEach(function (v, k) { if (/^utm_/i.test(k)) utm.append(k, v); });
      function withUtm(href) { var q = utm.toString(); return q ? href + (href.indexOf('?') < 0 ? '?' : '&') + q : href; }
      document.querySelectorAll('a[href^="https://apps.apple.com/"], a[data-search]').forEach(function (a) {
        a.setAttribute('href', withUtm(a.getAttribute('href')));
      });
    })();
  </script>
</body>
</html>
`;
  return { slug: ADS_SLUG, html };
}

// ── /go/<name>: ad-link redirects (1/1/2027) ─────────────────────────────────
// Each name is a short link for one ad or channel that sends the visitor
// straight to the App Store with that campaign's token (pt = provider, ct =
// campaign), so App Store Connect credits the install. To add one, add a line.
// The page is location.replace in the head (Back skips it) and a button link,
// noindex, with no tags or pixel: it is gone before they would load. No meta
// refresh: Meta's link crawler follows one (not JS) and then classed the ad's
// destination as an App Store URL (1/1). It reads the Open Graph tags instead.

export const GO_SLUG = 'go';
const GO_PROVIDER = '129096176';
const GO_STORE = 'https://apps.apple.com/us/app/naturalonly/id6788215014';
const campaignUrl = ct => `${GO_STORE}?pt=${GO_PROVIDER}&ct=${encodeURIComponent(ct)}&mt=8`;
export const GO_LINKS = {
  meta: campaignUrl('meta-cotton-jan'),
  family: campaignUrl('family'),
  ig: campaignUrl('ig-bio'),
  promoters: campaignUrl('promoters'),
};
export const GO_OG_TITLE = 'naturalonly – free on iOS';
export const GO_OG_DESCRIPTION = 'A search engine for clothing, home and kitchen made from natural fibers.';

export function goPage(name, to) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`/go/${name}: names are lower-case letters, digits and hyphens`);
  const u = new URL(to);
  if (u.protocol !== 'https:' || u.host !== 'apps.apple.com') throw new Error(`/go/${name}: only App Store links, got ${to}`);
  const href = esc(to);
  const slug = `${GO_SLUG}/${name}`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>${esc(GO_OG_TITLE)}</title>
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="naturalonly">
  <meta property="og:title" content="${esc(GO_OG_TITLE)}">
  <meta property="og:description" content="${esc(GO_OG_DESCRIPTION)}">
  <meta property="og:url" content="${SITE}/${slug}/">
  <meta property="og:image" content="${SITE}/img/og.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <script>location.replace(${JSON.stringify(to).replace(/</g, '\\u003c')});</script>
  <style>
    html, body { height: 100%; margin: 0; }
    body { display: flex; align-items: center; justify-content: center; padding: 0 16px; background: #F7F4EF; font-family: -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif; }
    a { background: #6B3F2A; color: #F7F4EF; border-radius: 12px; padding: 16px 40px; font-size: 16px; font-weight: 500; text-decoration: none; text-align: center; }
  </style>
</head>
<body>
  <a href="${href}">Get naturalonly on the App Store</a>
</body>
</html>
`;
  return { slug, html };
}

// ── apple-app-site-association: app 1.0.7 universal links ───────────────────
// Lets naturalonly.app/app?q=… open the app's search when it is installed
// (the app claims applinks:naturalonly.app; its app/+native-intent.tsx routes
// the link to Discover). Only /app WITH a non-empty q is claimed: the plain
// /app landing page, and every other page, stay on the web. iOS fetches this
// through Apple's CDN at install, so a change reaches phones only slowly.

export const APPLE_TEAM_ID = '9QFXN8AZX2';
export const APP_BUNDLE_ID = 'app.naturalonly';
export const AASA_PATH = '.well-known/apple-app-site-association';

export function appleAppSiteAssociation() {
  // '?*' is one or more characters, so ?q= with nothing after it is not claimed.
  const q = { q: '?*' };
  return {
    applinks: {
      details: [{
        appIDs: [`${APPLE_TEAM_ID}.${APP_BUNDLE_ID}`],
        components: [
          { '/': '/app', '?': q, comment: 'the /app search chips' },
          { '/': '/app/', '?': q, comment: 'the same, with the trailing slash Pages adds' },
        ],
      }],
    },
  };
}

// ── main ─────────────────────────────────────────────────────────────────────

const BROWSE_MARKER = '<!-- Browse links: written here by scripts/build-site.mjs -->';
const BRANDS_MARKER = '<!-- Brand links: written here by scripts/build-site.mjs -->';

const browseLink = (p, text) => `<a class="browse-link" href="/${p.slug}/" title="${esc(p.label)}">${esc(text)}</a>`;
const chipLink = (p, text) => `<a href="/${p.slug}/" title="${esc(p.label)}">${esc(text)}</a>`;
const fiberGroups = pages => {
  const fiberPages = pages.filter(p => p.fiber && p.indexable);
  return FAMILIES.map(([f]) => [f, fiberPages.filter(p => p.fiber === f)]).filter(([, ps]) => ps.length);
};
const fiberLinkText = p => p.gender ? `${p.noun} for ${p.gender}` : p.noun;

/** The fiber grid: indexed fiber pages grouped by fiber, as /app shows it. */
export function fiberGridHtml(pages) {
  return fiberGroups(pages).map(([f, ps]) => `      <div class="browse-group">
        <p class="browse-fiber">100% ${esc(f)}</p>
        <div class="browse-grid">
${ps.map(p => `          ${browseLink(p, fiberLinkText(p))}`).join('\n')}
        </div>
      </div>`).join('\n');
}

/** The homepage #browse lists (1.0.11 layout, 12/18): one <details> per fiber, the first (cotton) open. */
export function browseFibersHtml(pages) {
  return fiberGroups(pages).map(([f, ps], i) => `    <details${i === 0 ? ' open' : ''}><summary>100% ${esc(f)}</summary><div class="links">
${ps.map(p => `      ${chipLink(p, fiberLinkText(p))}`).join('\n')}
    </div></details>`).join('\n');
}

/** The homepage #brands chips: every brand page, in page order (alphabetical). */
export function browseBrandsHtml(pages) {
  return `    <div class="links" style="padding:14px 0 0">
${pages.filter(p => p.name).map(p => `      ${chipLink(p, p.name)}`).join('\n')}
    </div>`;
}

// /app is noindex (ad traffic only) and left out of the sitemap: a noindex URL
// in the sitemap is what Search Console flags as "Excluded by noindex" (11/27).
export function sitemap(pages, updatedIso) {
  const urls = ['/', '/privacy', '/terms', ...pages.filter(p => p.indexable).map(p => `/${p.slug}/`)];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${SITE}${u}</loc><lastmod>${updatedIso}</lastmod></url>`).join('\n')}
</urlset>
`;
}

async function main() {
  const args = process.argv.slice(2);
  const out = path.resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : path.join(ROOT, '_site'));
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) throw new Error('SUPABASE_ANON_KEY is not set');

  const { rows, brands } = await readCatalog(key);
  const live = await readLiveCounts(key);   // every department: /app and index.html
  for (const r of rows) r.purity = purity(r.material, r.description);
  const blurbFile = path.join(ROOT, 'data', 'brands.json');
  const blurbs = fs.existsSync(blurbFile) ? JSON.parse(fs.readFileSync(blurbFile, 'utf8')) : {};
  // Brands: every one with MIN_STYLES single-fiber styles, plus each brands.json
  // entry with anything natural to list. A page that would list nothing is not
  // built: "Is X 100% cotton?" over zero styles answers nothing.
  const byBrand = new Map();
  for (const r of rows) {
    if (!byBrand.has(r.brand)) byBrand.set(r.brand, []);
    byBrand.get(r.brand).push(r);
  }
  const brandFacts = new Map();
  for (const [name, rs] of byBrand) {
    const styles = toStyles(rs, brands);
    const singles = styles.filter(x => x.purity.kind === 'single');
    brandFacts.set(name, { singles: singles.length, listed: singles.length + styles.filter(x => x.purity.kind === 'blend').length,
      fibers: new Set(singles.map(x => x.purity.fiber)) });
  }
  for (const name of Object.keys(blurbs)) {
    if (!brandFacts.get(name)?.listed) console.log(`  skipped brand page: ${name} (no live natural-fiber styles)`);
  }
  const brandNames = [...brandFacts.keys()]
    .filter(name => brandFacts.get(name).singles >= MIN_STYLES || (name in blurbs && brandFacts.get(name).listed > 0))
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

  const now = new Date();
  const updated = now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Chicago' });
  const plans = planFiberPages(rows, brands);
  const link = p => ({ slug: p.slug, label: p.label });
  const fiberBases = plans.filter(p => !p.gender && p.styles.length >= MIN_STYLES).sort((a, b) => b.styles.length - a.styles.length);
  const pages = [
    ...plans.map(plan => fiberPage(plan, relatedForFiber(plan, plans).map(link), updated)),
    ...brandNames.map(name => brandPage(name, byBrand.get(name), brands, blurbs,
      fiberBases.filter(p => brandFacts.get(name).fibers.has(p.fiber)).slice(0, 12).map(link), updated)),
  ];
  const goPages = Object.entries(GO_LINKS).map(([name, to]) => goPage(name, to));
  const slugs = [ADS_SLUG, GO_SLUG, ...pages.map(p => p.slug)];
  const clash = slugs.find((x, i) => slugs.indexOf(x) !== i);
  if (clash) throw new Error(`two pages share the URL /${clash}/`);

  // index.html's #browse and #brands lists are written at their markers, from the
  // pages built: fiber pages grouped by fiber, brands alphabetical. Any other
  // generated-page link in index.html must still be a page this build makes.
  const built = new Set(pages.map(p => `/${p.slug}/`));
  const source = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  for (const m of [BROWSE_MARKER, BRANDS_MARKER]) {
    if (source.split(m).length !== 2) throw new Error(`index.html must carry the marker ${m} exactly once`);
  }
  const linked = [...source.matchAll(/href="(\/(?:100-percent-[a-z-]+|brands\/[a-z0-9-]+)\/)"/g)].map(m => m[1]);
  const dangling = linked.filter(l => !built.has(l));
  if (dangling.length) throw new Error(`index.html links pages this build does not make: ${dangling.join(', ')}`);

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  for (const f of STATIC_FILES) {
    if (!fs.existsSync(path.join(ROOT, f))) continue;
    if (f.endsWith('.html')) { if (f !== 'index.html') writeHtml(path.join(out, f), fs.readFileSync(path.join(ROOT, f), 'utf8')); }
    else fs.copyFileSync(path.join(ROOT, f), path.join(out, f));
  }
  // the home page's app screenshots (img/screens/*.webp)
  for (const d of STATIC_DIRS) if (fs.existsSync(path.join(ROOT, d))) fs.cpSync(path.join(ROOT, d), path.join(out, d), { recursive: true });
  // index.html gets the same pixel as the generated pages, from this one copy.
  if (!source.includes(PIXEL_MARKER) || !source.includes('</body>')) throw new Error('index.html is missing the pixel marker comment or </body>');
  writeHtml(path.join(out, 'index.html'), fillCounts(source, live.pieces, live.brands, live.kitchen).replace(BROWSE_MARKER, () => browseFibersHtml(pages)).replace(BRANDS_MARKER, () => browseBrandsHtml(pages))
    .replace(PIXEL_MARKER, PIXEL_HEAD).replace('</body>', `  ${PIXEL_EVENTS}\n</body>`));
  for (const p of pages) {
    fs.mkdirSync(path.join(out, p.slug), { recursive: true });
    writeHtml(path.join(out, p.slug, 'index.html'), p.html);
  }
  const ads = adsPage({ pieces: live.pieces, brands: live.brands, grid: fiberGridHtml(pages), updated });
  fs.mkdirSync(path.join(out, ads.slug), { recursive: true });
  writeHtml(path.join(out, ads.slug, 'index.html'), ads.html);
  // /go/<name>: writeRedirect, no Tag Manager (writeHtml would add it); not in the sitemap.
  for (const g of goPages) {
    fs.mkdirSync(path.join(out, g.slug), { recursive: true });
    writeRedirect(path.join(out, g.slug, 'index.html'), g.html);
  }
  fs.writeFileSync(path.join(out, 'sitemap.xml'), sitemap(pages, now.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })));
  // No extension, as Apple requires; Pages serves it over HTTPS without a redirect.
  fs.mkdirSync(path.join(out, path.dirname(AASA_PATH)), { recursive: true });
  fs.writeFileSync(path.join(out, AASA_PATH), JSON.stringify(appleAppSiteAssociation(), null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

  const tally = {};
  for (const r of rows) tally[r.purity.kind] = (tally[r.purity.kind] || 0) + 1;
  console.log(`\n  ${rows.length.toLocaleString('en-US')} live rows · purity ${JSON.stringify(tally)}\n`);
  for (const p of pages) console.log(`  ${p.indexable ? 'index  ' : 'NOINDEX'}  ${String(p.styles).padStart(5)} styles  ${String(p.brands).padStart(3)} brands  /${p.slug}/`);
  const n = pages.filter(p => p.indexable).length;
  console.log(`\n  wrote ${pages.length} pages to ${out}: ${n} indexed, ${pages.length - n} noindex · ${plans.length} fiber, ${brandNames.length} brand · /app/ (noindex): ${countLine(live.pieces, live.brands)} (${live.pieces} rows, ${live.brands} brands, all departments)\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(`\n  error: ${e.message}\n`); process.exit(1); });
}
