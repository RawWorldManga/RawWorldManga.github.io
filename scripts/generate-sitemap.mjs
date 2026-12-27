import { readFile, writeFile, mkdir } from 'node:fs/promises';

const SITE = 'https://rawworldmanga.github.io';
const ALIASES = {
  "kingdom-raw-engraw-891": "kingdom-eng-891",
  "one-piece-raw-jap-1196": "one-piece-jap-raw-1196",
  "one-piece-raw-eng-1196": "one-piece-eng-raw-1196",
  "one-piece-raw-jap-1197": "one-piece-jap-raw-1197",
  "kingdo-raw-raw-899": "kingdom-raw-899",
  "Kagurabachi-jp-raw-144": "Kagurabacjp-raw-144",
  "mokushiroku-no-yonkishi-raw-266": "four-knights-of-the-apocalypse-raw-266"
};
const safeSlug = s => typeof s === 'string' && /^[a-z0-9._-]+$/i.test(s) && s !== '.' && s !== '..';
const pretty = s => '/chapters/' + encodeURIComponent(s) + '/';
const canonicalSlugs = new Set();
const dynamicPages = new Map();
const STATIC_CHAPTERS = new Set([
  "kingdom-raw-jap-891",
  "kingdom-eng-891",
  "one-piece-jap-raw-1196",
  "one-piece-eng-raw-1196",
  "days-raw-279-jap",
  "Kagurabacjp-raw-jp-135",
  "Kagurabacjp-raw-eng-135",
  "days-raw-279",
  "days-raw-jap-280",
  "one-piece-jap-raw-1197"
]);
const manual = JSON.parse(await readFile('data/manual-chapters.json', 'utf8'));
const content = JSON.parse(await readFile('data/content.json', 'utf8'));
const urls = new Map();
const escapeXml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const dateOnly = value => {
  const n = Date.parse(value || '');
  return Number.isFinite(n) ? new Date(n).toISOString().slice(0, 10) : '';
};
const imageUrl = value => typeof value === 'string' ? value : value?.url || value?.src || value?.path || '';
const validImages = images => [...new Set(images.map(imageUrl).filter(x => /^https?:\/\//i.test(x) && !x.endsWith('/chapter-kingdom-raw-jap-894/.upload-1795021300573/0009-download_8_.png')))];
const add = (loc, lastmod = '', images = []) => {
  urls.set(loc, { lastmod: dateOnly(lastmod), images: validImages(images) });
};
for (const path of ['/', '/latest-chapters.html', '/blog.html', '/japan-blog.html', '/france-blog.html']) add(SITE + path);
for (const manga of content.mangas || []) {
  const slug = manga.slug || manga.id;
  if (slug) add(SITE + '/manga.html?slug=' + encodeURIComponent(slug), manga.updated_at || manga.created_at);
}
// Resolve duplicate records consistently with the reader: manual data first,
// taking the first record for each slug. Keep distinct language editions.
const chapters = new Map();
for (const c of [...(manual.chapters || []), ...(content.chapters || [])]) {
  if (c?.slug && !chapters.has(String(c.slug).toLowerCase())) chapters.set(String(c.slug).toLowerCase(), c);
}
for (const chapter of chapters.values()) {
  const normalized = ALIASES[chapter.slug] || chapter.slug;
  if (STATIC_CHAPTERS.has(normalized)) continue;
  const images = Array.isArray(chapter.pages) ? chapter.pages : chapter.images || [];
  // Do not advertise a placeholder as a complete chapter.
  if (!images.length) continue;
  if (!safeSlug(chapter.slug)) throw Error('Unsafe chapter slug: ' + chapter.slug);
  canonicalSlugs.add(chapter.slug);
  dynamicPages.set(chapter.slug, chapter);
  add(SITE + pretty(chapter.slug),
    chapter.updatedAt || chapter.updated_at || chapter.createdAt || chapter.created_at, images);
}
for (const slug of STATIC_CHAPTERS) {
  // Use the images actually present in the canonical static page, not stale
  // or conflicting image lists from an alternate dynamic URL.
  const html = await readFile('chapters/' + slug + '/index.html', 'utf8');
  const images = [...html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(m => m[1].replaceAll('&amp;', '&'));
  const schema = [...html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m => { try { return JSON.parse(m[1]); } catch { return {}; } }).find(x => x['@type'] === 'Article') || {};
  canonicalSlugs.add(slug);
  add(SITE + pretty(slug), schema.dateModified || schema.datePublished, images);
}

const routeMap = Object.create(null);
for (const slug of canonicalSlugs) routeMap[slug.toLowerCase()] = slug;
for (const [old, target] of Object.entries(ALIASES)) {
  if (canonicalSlugs.has(target)) routeMap[old.toLowerCase()] = target;
}
const routesSource = '(function(){"use strict";\n' +
  'const routes = ' + JSON.stringify(routeMap) + ';\n' +
  'const lookup = v => Object.prototype.hasOwnProperty.call(routes, String(v||"").trim().toLowerCase()) ? routes[String(v||"").trim().toLowerCase()] : "";\n' +
  'const readSlug = () => { const m=location.pathname.match(/^\\/(?:chapters|chapter)\\/([^/]+)(?:\\/index\\.html)?\\/?$/i);if(m){try{return decodeURIComponent(m[1]).trim()}catch(e){return m[1]}}const q=new URLSearchParams(location.search).get("slug");return q?q.trim():""};\n' +
  'const href = v => {const s=lookup(v);return s?"/chapters/"+encodeURIComponent(s)+"/":"/chapter.html?slug="+encodeURIComponent(String(v||"").trim())};\n' +
  'window.ChapterRoute=Object.freeze({readSlug,href,known:v=>Boolean(lookup(v)),canonicalSlug:v=>lookup(v)||String(v||"").trim()});\n})();\n';
await writeFile('chapter-routes.js', routesSource);
let template = await readFile('chapter.html', 'utf8');
const inline = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (inline.length !== 2) throw Error('Reader template inline scripts changed; refusing to generate incomplete pages.');
const headSource = inline[0][1], readerSource = inline[1][1];
await writeFile('chapter-head.js', headSource + '\n');
await writeFile('chapter-reader.js', readerSource + '\n');
template = template.replace(inline[0][0], '<script src="/chapter-head.js?v=20261227-clean"></script>')
  .replace(inline[1][0], '<script src="/chapter-reader.js?v=20261227-clean"></script>');
const setMeta = (html, ids, value) => html.replace(new RegExp('(<meta id="(?:' + ids + ')"[^>]*content=")[^"]*(")', 'g'), (_, a, b) => a + escapeXml(value) + b);
for (const [slug,c] of dynamicPages) {
  const title = String(c.title || ('Chapter ' + (c.number ?? ''))).trim();
  const fullTitle = title + ' | RawWorldManga';
  const japanese = /\bJAP\b|\bJPN\b|\bJAPANESE\b|日本語/i.test(title+' '+slug) || (/[^\x00-\x7F]/.test(title) && !/\bENG\b|\bENGLISH\b/i.test(title+' '+slug));
  const desc = 'Read ' + title + ' on RawWorldManga.';
  const url = SITE + pretty(slug);
  const first = imageUrl((c.pages || c.images || [])[0]);
  let page = template.replace('<html lang="en">', '<html lang="' + (japanese ? 'ja' : 'en') + '">')
    .replace('<title>Manga Chapter Raw | RawWorldManga</title>', '<title>' + escapeXml(fullTitle) + '</title>')
    .replace('<head>', '<head><link id="canonical" rel="canonical" href="' + escapeXml(url) + '"><meta id="ogurl" property="og:url" content="' + escapeXml(url) + '">')
    .replace('<span id="title" class="title">Chapter</span>', '<span id="title" class="title">' + escapeXml(title) + '</span>')
    .replace('<main id="reader" class="reader">Loading chapter…</main>', '<main id="reader" class="reader"><section class="chapter-heading"><h1>' + escapeXml(title) + '</h1><p>' + escapeXml(desc) + '</p></section><p>Loading chapter…</p></main>');
  page = setMeta(page, 'desc|ogdesc|twitterdesc', desc);
  page = setMeta(page, 'ogtitle|twittertitle', fullTitle);
  page = setMeta(page, 'ogimage|twitterimage', first);
  await mkdir('chapters/' + slug, { recursive: true });
  await writeFile('chapters/' + slug + '/index.html', page);
}
const redirectHtml = destination => '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Chapter moved | RawWorldManga</title><link rel="canonical" href="' + escapeXml(destination) + '"><meta http-equiv="refresh" content="0; url=' + escapeXml(destination) + '"><script>location.replace(' + JSON.stringify(destination) + '+location.hash);</script></head><body><p><a href="' + escapeXml(destination) + '">Open chapter</a></p></body></html>\n';
for (const slug of STATIC_CHAPTERS) {
  await mkdir('chapter/' + slug, { recursive: true });
  await writeFile('chapter/' + slug + '/index.html', redirectHtml(SITE + pretty(slug)));
}
for (const [old, target] of Object.entries(ALIASES)) {
  if (!safeSlug(old) || !canonicalSlugs.has(target)) continue;
  await mkdir('chapters/' + old, { recursive: true });
  await writeFile('chapters/' + old + '/index.html', redirectHtml(SITE + pretty(target)));
}

const body = [...urls].map(([loc, data]) => {
  const lastmod = data.lastmod ? '<lastmod>' + data.lastmod + '</lastmod>' : '';
  const images = data.images.map(url => '<image:image><image:loc>' + escapeXml(url) + '</image:loc></image:image>').join('');
  return '  <url><loc>' + escapeXml(loc) + '</loc>' + lastmod + images + '</url>';
}).join('\n');
await writeFile('sitemap.xml', '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' + body + '\n</urlset>\n');
console.log('Generated sitemap with ' + urls.size + ' canonical URLs.');
