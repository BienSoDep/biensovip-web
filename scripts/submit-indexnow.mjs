// Run after a production deploy: pings IndexNow (Bing, Yandex, Seznam, Naver…)
// with every URL in the live sitemap.xml and sitemap-blog.xml.
const HOST = 'biensovip.com';
const KEY = 'b8e4f9a2c7d14e6b9a3c5f1d8e2a7c4b';

const sitemaps = [`https://${HOST}/sitemap.xml`, `https://${HOST}/sitemap-blog.xml`];
const urlSet = new Set();

for (const smUrl of sitemaps) {
  const xml = await (await fetch(smUrl)).text();
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    urlSet.add(m[1]);
  }
}

const urlList = [...urlSet];
if (urlList.length === 0) throw new Error('No URLs found in live sitemaps');

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({
    host: HOST,
    key: KEY,
    keyLocation: `https://${HOST}/${KEY}.txt`,
    urlList,
  }),
});
console.log(`[indexnow] ${urlList.length} URLs -> HTTP ${res.status}`);
if (!res.ok && res.status !== 202) process.exit(1);
