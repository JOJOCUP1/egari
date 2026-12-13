/**
 * egari backend — Real scraper for myhome.ge & ss.ge
 * Run: node server.js
 * Port: 3000
 */

const http = require('http');
const https = require('https');
const url = require('url');
const querystring = require('querystring');

// ── CORS headers ──────────────────────────────────────────────
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

// ── HTTP fetch helper ─────────────────────────────────────────
function fetchUrl(targetUrl, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(targetUrl);
    const isHttps = parsedUrl.protocol === 'https:';
    const lib = isHttps ? https : http;

    const options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (isHttps ? 443 : 80),
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'ka-GE,ka;q=0.9,en-US;q=0.8,en;q=0.7',
        'Accept-Encoding': 'identity',
        'Connection': 'keep-alive',
        'Cache-Control': 'no-cache',
        ...extraHeaders
      },
      timeout: 15000
    };

    const req = lib.request(options, (response) => {
      // handle redirects
      if ([301,302,303,307,308].includes(response.statusCode) && response.headers.location) {
        const redirectUrl = response.headers.location.startsWith('http')
          ? response.headers.location
          : `${parsedUrl.protocol}//${parsedUrl.hostname}${response.headers.location}`;
        return fetchUrl(redirectUrl, extraHeaders).then(resolve).catch(reject);
      }

      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const buffer = Buffer.concat(chunks);
        resolve({ statusCode: response.statusCode, body: buffer.toString('utf8'), headers: response.headers });
      });
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Timeout')); });
    req.end();
  });
}

// ── HTML text extractor ───────────────────────────────────────
function extractText(html, pattern) {
  const match = html.match(pattern);
  return match ? match[1].replace(/<[^>]*>/g, '').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&#34;/g,'"').trim() : null;
}

function stripTags(str) {
  if (!str) return '';
  return str.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))
    .replace(/&nbsp;/g, ' ')
    .trim();
}

// ── MYHOME.GE Parser ─────────────────────────────────────────
function parseMyhome(html, pageUrl) {
  const result = { url: pageUrl, source: 'myhome.ge' };

  // Price — multiple selectors
  let price = null;
  const pricePatterns = [
    /class="[^"]*price[^"]*"[^>]*>\s*<[^>]*>\s*([\d\s,\.]+)\s*(?:<[^>]*>)?\s*(?:\$|USD|₾|GEL)/i,
    /"price[^"]*"[^>]*>([\d\s,\.]+)\s*(?:\$|₾)/i,
    /data-price="([^"]+)"/i,
    /<span[^>]*class="[^"]*currency[^"]*"[^>]*>[^<]*<\/span>\s*([\d\s,\.]+)/i,
    /\bprice\b[^>]*>\s*([\d\s,\.]+)\s*(?:\$|₾|USD)/i,
    /"product_price"\s*:\s*"?(\d+)"?/i,
    /(?:Price|ფასი)[^>]*?>\s*([\d\s\.,]+)\s*(?:\$|USD|₾)/i,
  ];
  for (const p of pricePatterns) {
    const m = html.match(p);
    if (m) { price = m[1].replace(/\s+/g,'').replace(/,/,'') + ' $'; break; }
  }
  if (!price) {
    // JSON-LD
    const jsonLd = html.match(/"price"\s*:\s*"?(\d+)"?/);
    if (jsonLd) price = jsonLd[1] + ' $';
  }
  result.price = price || 'ფასი მითითებული არ არის';

  // Title / address
  let address = null;
  const addrPatterns = [
    /<h1[^>]*>(.*?)<\/h1>/is,
    /class="[^"]*address[^"]*"[^>]*>(.*?)<\//is,
    /class="[^"]*location[^"]*"[^>]*>(.*?)<\//is,
    /"address"\s*:\s*"([^"]+)"/i,
    /<title>(.*?)<\/title>/is,
  ];
  for (const p of addrPatterns) {
    const m = html.match(p);
    if (m) { address = stripTags(m[1]); if (address.length > 5 && address.length < 200) break; }
  }
  result.address = decodeEntities(address) || 'მისამართი არ არის';

  // Area
  let area = null;
  const areaPatterns = [
    /(\d+(?:\.\d+)?)\s*(?:კვ\.?\s*მ|m²|sq\.?\s*m)/i,
    /"area"\s*:\s*"?(\d+(?:\.\d+)?)"/i,
    /(?:площадь|area|ფართი|ფართობი)[^>]*?(\d+(?:\.\d+)?)\s*(?:кв\.?м?|m²|კვ\.?\s*მ)/i,
  ];
  for (const p of areaPatterns) {
    const m = html.match(p);
    if (m) { area = m[1] + ' კვ.მ'; break; }
  }
  result.area = area || '';

  // Rooms
  let rooms = null;
  const roomPatterns = [
    /(\d+)\s*(?:-?\s*)?(?:ოთახი|room|bedroom|комнат)/i,
    /"rooms?"\s*:\s*"?(\d+)"?/i,
    /(?:ოთახი|rooms?)[^>]{0,50}?(\d+)/i,
  ];
  for (const p of roomPatterns) {
    const m = html.match(p);
    if (m) { rooms = m[1]; break; }
  }
  result.rooms = rooms || '';

  // Floor
  let floor = null;
  const floorPatterns = [
    /(\d+)\s*\/\s*(\d+)\s*(?:სართული|floor|этаж)/i,
    /(?:სართული|floor)[^>]*?(\d+)\s*\/\s*(\d+)/i,
    /"floor"\s*:\s*"?(\d+)"?[^,]*"floors?"\s*:\s*"?(\d+)"?/i,
  ];
  for (const p of floorPatterns) {
    const m = html.match(p);
    if (m) { floor = m[2] ? `${m[1]}/${m[2]}` : m[1]; break; }
  }
  result.floor = floor || '';

  // Phone
  let phone = null;
  const phonePatterns = [
    /(?:tel:|phone:|ტელ:?)[^>]*?([+\d\s\-\(\)]{9,18})/i,
    /"phone"\s*:\s*"([^"]+)"/i,
    /href="tel:([^"]+)"/i,
    /(\+?995\s?[5-9]\d{2}\s?\d{3}\s?\d{3})/,
    /(\+?995\s?\(?\d{2,3}\)?\s?\d{2,3}[-\s]\d{2,3}[-\s]\d{2,3})/,
  ];
  for (const p of phonePatterns) {
    const m = html.match(p);
    if (m) { phone = m[1].trim(); break; }
  }
  result.phone = phone || '';

  // Photo
  let photo = null;
  const photoPatterns = [
    /property:og:image"[^>]*content="([^"]+)"/i,
    /content="([^"]+)"[^>]*property:og:image/i,
    /<meta[^>]*og:image[^>]*content="([^"]+)"/i,
    /<meta[^>]*content="([^"]+)"[^>]*og:image/i,
  ];
  for (const p of photoPatterns) {
    const m = html.match(p);
    if (m && m[1].startsWith('http')) { photo = m[1]; break; }
  }
  result.photo = photo || '';

  return result;
}

// ── SS.GE Parser ──────────────────────────────────────────────
function parseSs(html, pageUrl) {
  const result = { url: pageUrl, source: 'ss.ge' };

  // Price
  let price = null;
  const priceP = [
    /"price"\s*:\s*"?(\d+(?:\.\d+)?)"?/i,
    /class="[^"]*price[^"]*"[^>]*>([\d\s,\.]+)\s*(?:\$|USD|₾|GEL)/i,
    /(?:\$|USD)\s*([\d\s,\.]+)/,
    /([\d\s,\.]+)\s*(?:\$|USD)/,
  ];
  for (const p of priceP) {
    const m = html.match(p);
    if (m) { const n = m[1].replace(/\s+/g,'').replace(/[,]/,''); if (!isNaN(n) && n > 0) { price = n + ' $'; break; } }
  }
  result.price = price || 'ფასი მითითებული არ არის';

  // Title/address
  let address = null;
  const addrP = [
    /<h1[^>]*>(.*?)<\/h1>/is,
    /class="[^"]*title[^"]*"[^>]*>(.*?)<\//is,
    /<title>(.*?)<\/title>/is,
    /"title"\s*:\s*"([^"]+)"/i,
  ];
  for (const p of addrP) {
    const m = html.match(p);
    if (m) { address = stripTags(m[1]); if (address.length > 4 && address.length < 200) break; }
  }
  result.address = decodeEntities(address) || 'მისამართი არ არის';

  // Area
  const areaM = html.match(/(\d+(?:\.\d+)?)\s*(?:კვ\.?\s*მ|m²)/i) ||
                 html.match(/"area"\s*:\s*"?(\d+(?:\.\d+)?)"/i);
  result.area = areaM ? areaM[1] + ' კვ.მ' : '';

  // Rooms
  const roomsM = html.match(/(\d+)\s*(?:ოთახი|room)/i) ||
                  html.match(/"rooms?"\s*:\s*"?(\d+)"?/i);
  result.rooms = roomsM ? roomsM[1] : '';

  // Floor
  const floorM = html.match(/(\d+)\s*\/\s*(\d+)\s*(?:სართ|floor)/i);
  result.floor = floorM ? `${floorM[1]}/${floorM[2]}` : '';

  // Phone
  const phoneM = html.match(/href="tel:([^"]+)"/) ||
                  html.match(/(\+?995\s?[5-9]\d{2}\s?\d{3}\s?\d{3})/);
  result.phone = phoneM ? phoneM[1].trim() : '';

  // Photo OG
  const photoM = html.match(/<meta[^>]*(?:og:image)[^>]*content="([^"]+)"/i) ||
                  html.match(/content="([^"]+)"[^>]*og:image/i);
  result.photo = (photoM && photoM[1].startsWith('http')) ? photoM[1] : '';

  return result;
}

// ── Scrape endpoint ───────────────────────────────────────────
async function scrapeListing(targetUrl) {
  if (!targetUrl) return { ok: false, error: 'URL არ არის მითითებული' };

  let site = null;
  if (targetUrl.includes('myhome.ge')) site = 'myhome';
  else if (targetUrl.includes('ss.ge')) site = 'ss';
  else return { ok: false, error: 'მხოლოდ myhome.ge და ss.ge მხარდაჭერილია' };

  try {
    const { statusCode, body } = await fetchUrl(targetUrl);
    if (statusCode !== 200) return { ok: false, error: `სერვერი დაბრუნდა: ${statusCode}` };

    const data = site === 'myhome' ? parseMyhome(body, targetUrl) : parseSs(body, targetUrl);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: `შეცდომა: ${err.message}` };
  }
}

// ── Simple in-memory "DB" (demo — replace with real DB in prod) ─
const DB = {
  users: [
    {
      id: 'demo-001',
      email: 'demo@egari.ge',
      password: 'demo1234',
      firstName: 'დემო',
      lastName: 'მომხმარებელი',
      plan: 'pro_trial',
      trialStart: Date.now() - (3 * 24 * 60 * 60 * 1000),
      exports: 7,
      createdAt: new Date().toLocaleDateString('ka-GE')
    }
  ],
  listings: [], // per-user in real app
  sessions: {}
};

function genToken() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ── HTTP Server ───────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  // Read body
  let body = '';
  await new Promise(resolve => {
    req.on('data', chunk => body += chunk);
    req.on('end', resolve);
  });

  let reqData = {};
  if (body) {
    try { reqData = JSON.parse(body); } catch {}
  }

  function json(data, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  }

  // ── Routes ──
  try {

    // Health
    if (pathname === '/api/health') {
      return json({ ok: true, version: '2.0.0', service: 'egari-backend' });
    }

    // Register
    if (pathname === '/api/auth/register' && req.method === 'POST') {
      const { email, password, firstName, lastName } = reqData;
      if (!email || !password) return json({ ok: false, error: 'Email და პაროლი სავალდებულოა' }, 400);
      if (DB.users.find(u => u.email === email)) return json({ ok: false, error: 'ეს Email უკვე რეგისტრირებულია' }, 409);
      const user = {
        id: 'u_' + Date.now(),
        email, password, firstName, lastName,
        plan: 'pro_trial',
        trialStart: Date.now(),
        exports: 0,
        createdAt: new Date().toLocaleDateString('ka-GE')
      };
      DB.users.push(user);
      const token = genToken();
      DB.sessions[token] = user.id;
      const { password: _, ...safe } = user;
      return json({ ok: true, token, user: safe });
    }

    // Login
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const { email, password } = reqData;
      const user = DB.users.find(u => u.email === email && u.password === password);
      if (!user) return json({ ok: false, error: 'Email ან პაროლი არასწორია' }, 401);
      const token = genToken();
      DB.sessions[token] = user.id;
      const { password: _, ...safe } = user;
      return json({ ok: true, token, user: safe });
    }

    // Scrape
    if (pathname === '/api/scrape' && req.method === 'POST') {
      const { url: targetUrl } = reqData;
      if (!targetUrl) return json({ ok: false, error: 'URL სავალდებულოა' }, 400);
      console.log(`[scrape] ${targetUrl}`);
      const result = await scrapeListing(targetUrl);
      return json(result);
    }

    // Get listings
    if (pathname === '/api/listings' && req.method === 'GET') {
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      const userId = DB.sessions[token];
      if (!userId) return json({ ok: false, error: 'Unauthorized' }, 401);
      const listings = DB.listings.filter(l => l.userId === userId);
      return json({ ok: true, listings });
    }

    // Save listing
    if (pathname === '/api/listings' && req.method === 'POST') {
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      const userId = DB.sessions[token];
      if (!userId) return json({ ok: false, error: 'Unauthorized' }, 401);
      if (DB.listings.find(l => l.userId === userId && l.url === reqData.url)) {
        return json({ ok: false, error: 'ეს განცხადება უკვე შენახულია' }, 409);
      }
      const listing = { ...reqData, id: 'l_' + Date.now(), userId, savedAt: new Date().toLocaleString('ka-GE') };
      DB.listings.push(listing);
      return json({ ok: true, listing });
    }

    // Delete listing
    if (pathname.startsWith('/api/listings/') && req.method === 'DELETE') {
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      const userId = DB.sessions[token];
      if (!userId) return json({ ok: false, error: 'Unauthorized' }, 401);
      const id = pathname.split('/').pop();
      const idx = DB.listings.findIndex(l => l.id === id && l.userId === userId);
      if (idx === -1) return json({ ok: false, error: 'ვერ მოიძებნა' }, 404);
      DB.listings.splice(idx, 1);
      return json({ ok: true });
    }

    // Plans (mock checkout)
    if (pathname === '/api/checkout' && req.method === 'POST') {
      const { plan, cardNumber, expiry, cvv } = reqData;
      if (!cardNumber || !expiry || !cvv) return json({ ok: false, error: 'ბარათის მონაცემები სავალდებულოა' }, 400);
      // In production: integrate Stripe/PayGe/BOG
      const token = (req.headers.authorization || '').replace('Bearer ', '');
      const userId = DB.sessions[token];
      if (userId) {
        const user = DB.users.find(u => u.id === userId);
        if (user) user.plan = plan;
      }
      return json({ ok: true, message: 'გადახდა წარმატებულია (დემო)' });
    }

    json({ ok: false, error: 'Not found' }, 404);

  } catch (err) {
    console.error(err);
    json({ ok: false, error: 'სერვერის შეცდომა' }, 500);
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🟢 egari backend running → http://localhost:${PORT}`);
  console.log(`   POST /api/auth/login`);
  console.log(`   POST /api/auth/register`);
  console.log(`   POST /api/scrape`);
  console.log(`   GET/POST/DELETE /api/listings\n`);
  console.log(`   Demo: demo@egari.ge / demo1234\n`);
});

module.exports = server;
