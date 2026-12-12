'use strict';
/**
 * Web tools for the model: search the web, and read a page.
 *
 * General web search needs a search API key. Keyless web search was tried and does not hold up:
 * DuckDuckGo, Brave, Startpage and Mojeek block automated requests, and Bing
 * answers them with brand home pages instead of real results. The Brave Search
 * API is used because it is a plain documented HTTP API with a free tier.
 *
 * Two things do work without a key, because they are feeds and an API made for programs:
 * news (the news feeds of Bing and Google) and Wikipedia. Those cover "what happened" and
 * "what is", which is most of what people ask that a local model cannot know.
 *
 * What leaves the PC: the search words (to the search API, the two news feeds or Wikipedia) and
 * ordinary page requests (to the sites being read). Pictures and files never do.
 */
const { fetchPage, DocumentError } = require('./document');

const PAGE_CHARS = 6000;

/**
 * @returns {Promise<{title:string, url:string, snippet:string}[]>}
 */
// The search services a key can be for. Each says how to ask and where the results are in the answer.
const SERVICES = {
  brave: {
    name: 'Brave Search',
    request: (query, key) => [`${process.env.SPOTLIGHT_AI_SEARCH_URL || 'https://api.search.brave.com/res/v1/web/search'}?count=8&q=${encodeURIComponent(query)}`, { headers: { Accept: 'application/json', 'X-Subscription-Token': key } }],
    results: (data) => ((data.web && data.web.results) || []).map((r) => ({ title: r.title, url: r.url, snippet: r.description })),
  },
  tavily: {
    name: 'Tavily',
    request: (query, key) => [process.env.SPOTLIGHT_AI_SEARCH_URL || 'https://api.tavily.com/search', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, max_results: 8, search_depth: 'basic', topic: 'general' }),
    }],
    results: (data) => (data.results || []).map((r) => ({ title: r.title, url: r.url, snippet: r.content })),
  },
};
/** Tavily keys say what they are; anything else is taken as the chosen service. */
const serviceFor = (key, chosen) => (/^tvly-/i.test(String(key || '')) ? 'tavily' : SERVICES[chosen] ? chosen : 'brave');

async function searchWeb(query, key, signal, service = 'brave') {
  // SPOTLIGHT_AI_SEARCH_URL lets a developer point this at a stand-in service for testing.
  const use = SERVICES[service] || SERVICES.brave;
  const [url, options] = use.request(query, key);
  let res;
  try {
    res = await fetch(url, {
      ...options,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(`The search service could not be reached (${err.name === 'TimeoutError' ? 'it took too long' : err.message}).`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 422) throw new Error('The search service rejected the key. Check the web search key in /settings.');
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new Error('The search service says the request limit for this key is used up for now.');
  if (!res.ok) throw new Error(`The search service answered with error ${res.status}.`);
  const data = await res.json();
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim();
  return use.results(data || {})
    .filter((r) => r && /^https?:\/\//.test(r.url || ''))
    .slice(0, 8)
    .map((r) => ({ title: clean(r.title), url: r.url, snippet: clean(r.snippet).slice(0, 300) }));
}

/**
 * Shops answer programs with a short "are you a robot" page instead of the product. Handing that
 * to the model as the page wastes a step and invites it to fill the gap from memory.
 */
function isRobotCheck(title, text) {
  const all = `${title || ''}\n${text || ''}`;
  return all.length < 1500 && /robot or human|are you a (robot|human)|not a robot|verify (that )?you are (a )?human|confirm (that )?you.re (a )?human|captcha|unusual traffic|access (to this page has been )?denied|enable javascript( and cookies)? to (continue|view)|checking your browser|just a moment/i.test(all);
}

/** The readable text of a web page, cut to a size a small model can take. */
async function readPage(url, mcp, signal) {
  if (!/^https?:\/\//i.test(url)) throw new DocumentError('Only http and https addresses can be read.');
  const page = await fetchPage(url, mcp, signal);
  const text = page.text || '';
  if (isRobotCheck(page.title, text)) throw new DocumentError('The site answered with a check for robots instead of the page, so it cannot be read from here. Use what the search result\'s excerpt says, or read another result.');
  return {
    title: page.title || url,
    text: text.length > PAGE_CHARS ? `${text.slice(0, PAGE_CHARS)}\n… [the page continues; ${text.length - PAGE_CHARS} more characters not shown]` : text,
  };
}

// Words a model tends to add that make a poor shop search ("… price", "… vs … comparison").
const FILLER = /\b(prices?|pricing|cost|costs|buy|buying|purchase|cheap|cheapest|best|deals?|offers?|reviews?|comparison|compare|compared|where to|online|shops?|store|stores|current|latest|for sale)\b/gi;

/**
 * Small models pass things like "A vs B comparison" or "A price" as one search. A shop search
 * wants a bare product name, one per product, so this splits and cleans the phrase.
 * @returns {{products: string[], comparison: string|null}}
 */
function planSearches(input) {
  const raw = (Array.isArray(input) ? input : [input]).map((s) => String(s || '')).join(' vs ');
  const products = raw
    // "and" is deliberately not a separator: it is part of names such as Bang and Olufsen.
    .split(/\s+(?:vs\.?|versus|compared (?:to|with)|or)\s+|\s*[;|]\s*/i)
    .map((part) => part.replace(FILLER, ' ').replace(/[\s,:-]+$/g, '').replace(/^[\s,:-]+/g, '').replace(/\s+/g, ' ').trim())
    .filter((part) => part.length >= 2)
    .filter((part, i, all) => all.findIndex((p) => p.toLowerCase() === part.toLowerCase()) === i)
    .slice(0, 4)
    .map((part) => part.slice(0, 120));
  return { products, comparison: products.length > 1 ? products.slice(0, 2).join(' vs ') : null };
}

// ---------------------------------------------------------------- news and Wikipedia, no key needed

const AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'; // the same as for reading pages
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
  });
/** Text out of a feed field: entities decoded (twice, feeds wrap HTML in them), tags removed. */
const plain = (s) => decode(decode(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The items of an RSS feed as { field: raw text }. Small and forgiving on purpose: no XML library. */
function parseFeed(xml) {
  return [...String(xml || '').matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map((m) => {
    const item = {};
    for (const f of m[1].matchAll(/<([a-z][\w:]*)\b[^>]*>([\s\S]*?)<\/\1>/gi)) if (!(f[1].toLowerCase() in item)) item[f[1].toLowerCase()] = f[2];
    return item;
  });
}

const when = (text) => { const t = Date.parse(decode(text)); return Number.isFinite(t) ? t : 0; };

/** Bing's news feed: the link goes through Bing with the article's own address in "url". */
function fromBing(items) {
  return items.map((item) => {
    let url = '';
    try { url = new URL(decode(item.link)).searchParams.get('url') || ''; } catch { /* no usable link */ }
    return { title: plain(item.title), url: /^https?:\/\//i.test(url) ? url : '', source: plain(item['news:source']), date: when(item.pubdate), snippet: plain(item.description).slice(0, 300) };
  }).filter((r) => r.title);
}

/** Google's news feed: headlines end in " - Source", and its links only open in a browser, so they are left out. */
function fromGoogle(items) {
  return items.map((item) => {
    const source = plain(item.source);
    const title = plain(item.title);
    return { title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title, url: '', source, date: when(item.pubdate), snippet: '' };
  }).filter((r) => r.title);
}

const sameStory = (title) => title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '').slice(0, 48);

/** One list from both feeds: readable articles first, then further headlines, the same story once. */
function mergeNews(withLinks, headlines, limit = 10) {
  const seen = new Set();
  const out = [];
  const add = (r) => { const key = sameStory(r.title); if (key && !seen.has(key)) { seen.add(key); out.push(r); } };
  withLinks.slice(0, 6).forEach(add);
  for (const r of headlines) { if (out.length >= limit) break; add(r); }
  for (const r of withLinks.slice(6)) { if (out.length >= limit) break; add(r); }
  return out.slice(0, limit);
}

async function getText(url, signal, agent = AGENT) {
  const once = () => fetch(url, {
    headers: { 'User-Agent': agent, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
  });
  let res = await once();
  if (res.status === 429 || res.status === 503) { // busy: one more try after a moment
    await new Promise((resolve) => setTimeout(resolve, 1500));
    res = await once();
  }
  if (!res.ok) throw new Error(res.status === 429 ? 'it is asking for fewer requests; try again in a minute' : `error ${res.status}`);
  return res.text();
}

/**
 * Recent news on a topic from the Bing and Google news feeds.
 * @returns {Promise<{title:string, url:string, source:string, date:number, snippet:string}[]>} url is '' for a headline that cannot be read
 */
async function searchNews(query, signal) {
  const q = encodeURIComponent(query);
  // SPOTLIGHT_AI_NEWS_URL lets a developer point this at a stand-in feed for testing.
  const stand = process.env.SPOTLIGHT_AI_NEWS_URL;
  const [bing, google] = await Promise.allSettled([
    getText(stand ? `${stand}?feed=bing&q=${q}` : `https://www.bing.com/news/search?q=${q}&format=rss&count=12&setlang=en`, signal).then((xml) => fromBing(parseFeed(xml))),
    getText(stand ? `${stand}?feed=google&q=${q}` : `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, signal).then((xml) => fromGoogle(parseFeed(xml))),
  ]);
  if (signal && signal.aborted) throw new Error('stopped');
  if (bing.status === 'rejected' && google.status === 'rejected') throw new Error(`The news feeds could not be reached (${bing.reason.name === 'TimeoutError' ? 'they took too long' : bing.reason.message}).`);
  return mergeNews(bing.status === 'fulfilled' ? bing.value : [], google.status === 'fulfilled' ? google.value : []);
}

/**
 * Wikipedia articles on something, through Wikipedia's own search API.
 * @param {string} language a Wikipedia language code such as "en" or "de"
 */
async function searchWikipedia(query, language, signal) {
  const code = /^[a-z]{2,3}$/.test(language || '') ? language : 'en';
  const base = process.env.SPOTLIGHT_AI_WIKI_URL || `https://${code}.wikipedia.org/w/api.php`;
  let data;
  try {
    // Wikipedia asks programs to say what they are instead of posing as a browser.
    data = JSON.parse(await getText(`${base}?action=query&list=search&format=json&srlimit=5&srsearch=${encodeURIComponent(query)}`, signal, 'SpotlightAI/1.0 (Windows desktop assistant)'));
  } catch (err) {
    if (signal && signal.aborted) throw err;
    throw new Error(`Wikipedia could not be reached (${err.name === 'TimeoutError' ? 'it took too long' : err.message}).`);
  }
  return ((data.query && data.query.search) || []).slice(0, 5).map((r) => ({
    title: String(r.title || ''),
    url: `https://${code}.wikipedia.org/wiki/${encodeURIComponent(String(r.title || '').replace(/ /g, '_'))}`,
    snippet: plain(r.snippet).slice(0, 300),
  })).filter((r) => r.title);
}

/**
 * One search for the model, over whatever is available: the whole web when there is a search key,
 * otherwise Wikipedia and the news feeds. Asking for news always goes to the news feeds.
 * @param {{key?: string, kind?: string, language?: string}} options
 * @returns {Promise<{results: {title:string, url:string, source:string, date:number, snippet:string}[], covered: 'web'|'news'|'reference'}>}
 */
async function search(query, { key, kind, language, service } = {}, signal) {
  if (kind === 'news') return { results: await searchNews(query, signal), covered: 'news' };
  if (key) return { results: (await searchWeb(query, key, signal, service)).map((r) => ({ ...r, source: '', date: 0 })), covered: 'web' };
  const [wiki, news] = await Promise.allSettled([searchWikipedia(query, language, signal), searchNews(query, signal)]);
  if (signal && signal.aborted) throw new Error('stopped');
  if (wiki.status === 'rejected' && news.status === 'rejected') throw wiki.reason;
  const articles = wiki.status === 'fulfilled' ? wiki.value.slice(0, 3).map((r) => ({ ...r, source: 'Wikipedia', date: 0 })) : [];
  return { results: [...articles, ...(news.status === 'fulfilled' ? news.value.slice(0, 6) : [])], covered: 'reference' };
}

module.exports = { search, searchWeb, serviceFor, SERVICES, isRobotCheck, readPage, planSearches, searchNews, searchWikipedia, parseFeed, fromBing, fromGoogle, mergeNews };
