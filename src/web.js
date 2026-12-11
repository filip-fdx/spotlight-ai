'use strict';
/**
 * Web tools for the model: search the web, and read a page.
 *
 * Search needs a search API key. Keyless search was tried and does not hold up:
 * DuckDuckGo, Brave, Startpage and Mojeek block automated requests, and Bing
 * answers them with brand home pages instead of real results. The Brave Search
 * API is used because it is a plain documented HTTP API with a free tier.
 *
 * What leaves the PC: the search words (to the search API) and ordinary page
 * requests (to the sites being read). Pictures and files never do.
 */
const { fetchPage, DocumentError } = require('./document');

const PAGE_CHARS = 6000;

/**
 * @returns {Promise<{title:string, url:string, snippet:string}[]>}
 */
async function searchWeb(query, key, signal) {
  // SPOTLIGHT_AI_SEARCH_URL lets a developer point this at a stand-in service for testing.
  const base = process.env.SPOTLIGHT_AI_SEARCH_URL || 'https://api.search.brave.com/res/v1/web/search';
  const url = `${base}?count=8&q=${encodeURIComponent(query)}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(`The search service could not be reached (${err.name === 'TimeoutError' ? 'it took too long' : err.message}).`);
  }
  if (res.status === 401 || res.status === 403 || res.status === 422) throw new Error('The search service rejected the key. Check the web search key in /settings.');
  if (res.status === 429) throw new Error('The search service says the request limit for this key is used up for now.');
  if (!res.ok) throw new Error(`The search service answered with error ${res.status}.`);
  const data = await res.json();
  const clean = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, ' ').trim();
  return ((data.web && data.web.results) || [])
    .filter((r) => r && /^https?:\/\//.test(r.url || ''))
    .slice(0, 8)
    .map((r) => ({ title: clean(r.title), url: r.url, snippet: clean(r.description).slice(0, 300) }));
}

/** The readable text of a web page, cut to a size a small model can take. */
async function readPage(url, mcp, signal) {
  if (!/^https?:\/\//i.test(url)) throw new DocumentError('Only http and https addresses can be read.');
  const page = await fetchPage(url, mcp, signal);
  const text = page.text || '';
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

module.exports = { searchWeb, readPage, planSearches };
