'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseFeed, fromBing, fromGoogle, mergeNews } = require('../src/web');

const BING = `<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search"><channel><title>x</title>
<item><title>Storm closes the harbour &amp; the bridge</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;url=https%3a%2f%2fexample.org%2fnews%2fstorm&amp;c=1</link><description>High winds closed the harbour on Friday &#8211; ferries are &lt;b&gt;cancelled&lt;/b&gt;.</description><pubDate>Sat, 12 Dec 2026 06:20:00 GMT</pubDate><News:Source>Example Daily</News:Source></item>
<item><title>No address here</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss</link><description>d</description><pubDate>not a date</pubDate><News:Source>Other</News:Source></item>
<item><title>Bad address</title><link>http://www.bing.com/news/apiclick.aspx?url=javascript%3aalert(1)</link><description>d</description><pubDate>Sat, 12 Dec 2026 06:20:00 GMT</pubDate></item>
</channel></rss>`;

const GOOGLE = `<rss><channel>
<item><title>Storm closes the harbour and the bridge - Wire Service</title><link>https://news.google.com/rss/articles/abc</link><pubDate>Sat, 12 Dec 2026 09:18:01 GMT</pubDate><description>&lt;a href="https://news.google.com/rss/articles/abc"&gt;Storm&lt;/a&gt;</description><source url="https://wire.example">Wire Service</source></item>
<item><title><![CDATA[Ferries cancelled after storm - Coast Radio]]></title><link>https://news.google.com/rss/articles/def</link><pubDate>Fri, 11 Dec 2026 20:00:00 GMT</pubDate><source url="https://coast.example">Coast Radio</source></item>
</channel></rss>`;

test('the Bing news feed: the real address, plain text, source and date', () => {
  const items = fromBing(parseFeed(BING));
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(items[0], {
    title: 'Storm closes the harbour & the bridge',
    url: 'https://example.org/news/storm',
    source: 'Example Daily',
    date: Date.parse('Sat, 12 Dec 2026 06:20:00 GMT'),
    snippet: 'High winds closed the harbour on Friday – ferries are cancelled .',
  });
  assert.strictEqual(items[1].url, ''); // no article address: kept as a headline
  assert.strictEqual(items[1].date, 0);
  assert.strictEqual(items[2].url, ''); // only http and https addresses are passed on
});

test('the Google news feed: headline without the source, no address', () => {
  const items = fromGoogle(parseFeed(GOOGLE));
  assert.deepStrictEqual(items.map((r) => [r.title, r.source, r.url]), [
    ['Storm closes the harbour and the bridge', 'Wire Service', ''],
    ['Ferries cancelled after storm', 'Coast Radio', ''],
  ]);
});

test('both feeds as one list: readable articles first, the same story once', () => {
  const merged = mergeNews(fromBing(parseFeed(BING)), fromGoogle(parseFeed(GOOGLE)));
  assert.deepStrictEqual(merged.map((r) => r.title), ['Storm closes the harbour & the bridge', 'No address here', 'Bad address', 'Storm closes the harbour and the bridge', 'Ferries cancelled after storm']);
  const many = Array.from({ length: 30 }, (_, i) => ({ title: `Story number ${i}`, url: '', source: '', date: 0, snippet: '' }));
  assert.strictEqual(mergeNews(many.slice(0, 15), many.slice(15)).length, 10);
  assert.strictEqual(mergeNews([many[0], many[0]], [many[0]]).length, 1);
});

test('a feed that is not a feed gives nothing', () => {
  assert.deepStrictEqual(parseFeed('<html><body>Sign in</body></html>'), []);
  assert.deepStrictEqual(fromBing(parseFeed('')), []);
});

test('search services: Brave and Tavily are asked in their own way and give the same kind of result', async () => {
  const http = require('node:http');
  const web = require('../src/web');
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, brave: req.headers['x-subscription-token'], bearer: req.headers.authorization, body });
      const key = req.headers['x-subscription-token'] || String(req.headers.authorization || '').replace('Bearer ', '');
      if (key === 'bad') { res.writeHead(401); return res.end('{}'); }
      if (key === 'spent') { res.writeHead(432); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(req.method === 'POST'
        ? JSON.stringify({ results: [{ title: 'Harbour shop', url: 'https://example.org/shop', content: 'Rope and <b>anchors</b> in stock.', score: 0.9 }, { title: 'No address', url: 'ftp://x' }] })
        : JSON.stringify({ web: { results: [{ title: 'Harbour <strong>guide</strong>', url: 'https://example.org/guide', description: 'Opening hours &amp; prices.' }] } }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.SPOTLIGHT_AI_SEARCH_URL = `http://127.0.0.1:${server.address().port}/search`;
  try {
    assert.deepStrictEqual(await web.searchWeb('harbour rope', 'k1', null, 'brave'), [{ title: 'Harbour guide', url: 'https://example.org/guide', snippet: 'Opening hours & prices.' }]);
    assert.strictEqual(seen[0].method, 'GET');
    assert.strictEqual(seen[0].brave, 'k1');
    assert.match(seen[0].url, /q=harbour%20rope/);

    assert.deepStrictEqual(await web.searchWeb('harbour rope', 'tvly-k2', null, 'tavily'), [{ title: 'Harbour shop', url: 'https://example.org/shop', snippet: 'Rope and anchors in stock.' }]);
    assert.strictEqual(seen[1].method, 'POST');
    assert.strictEqual(seen[1].bearer, 'Bearer tvly-k2');
    assert.strictEqual(seen[1].brave, undefined);
    assert.strictEqual(JSON.parse(seen[1].body).query, 'harbour rope');

    const all = await web.search('harbour rope', { key: 'tvly-k2', service: 'tavily' });
    assert.strictEqual(all.covered, 'web');
    assert.strictEqual(all.results[0].url, 'https://example.org/shop');

    await assert.rejects(web.searchWeb('x', 'bad', null, 'tavily'), /rejected the key/);
    await assert.rejects(web.searchWeb('x', 'spent', null, 'tavily'), /request limit/);
  } finally {
    delete process.env.SPOTLIGHT_AI_SEARCH_URL;
    server.close();
  }
  // a Tavily key says what it is, whatever the form says; other keys follow the choice
  assert.strictEqual(web.serviceFor('tvly-abc', 'brave'), 'tavily');
  assert.strictEqual(web.serviceFor('BSAabc', 'brave'), 'brave');
  assert.strictEqual(web.serviceFor('abc', 'tavily'), 'tavily');
  assert.strictEqual(web.serviceFor('abc', 'nonsense'), 'brave');
});

test('reading a page: a short "are you a robot" page is not passed off as the page', () => {
  const { isRobotCheck } = require('../src/web');
  assert.strictEqual(isRobotCheck('Robot or human?', 'Robot or human?\nActivate and hold the button to confirm that you’re human. Thank You!\nTerms of Use'), true);
  assert.strictEqual(isRobotCheck('Just a moment...', 'Checking your browser before accessing the shop.'), true);
  assert.strictEqual(isRobotCheck('Harbour rope, 10 m', 'Harbour rope, 10 m. In stock. 12.50. Free delivery over 50.'), false);
  // a long article that mentions the word is a real page
  assert.strictEqual(isRobotCheck('How CAPTCHA works', 'A captcha is a test. '.repeat(120)), false);
});
