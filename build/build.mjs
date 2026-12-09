// Calterra Homes site build (runs on Netlify for every deploy).
// Copies the site into dist/, then generates from the articles in posts/:
//   blog.html listing, feed.xml, sitemap.xml, title cards (images/<slug>-ig.png),
//   and the two social feeds read by the Zaps (social/facebook.xml, social/instagram.xml).
// Nothing generated here is committed back to GitHub, so one commit = one deploy.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const SITE = "https://calterrahomes.com";
// Images in feeds point at this deploy, so deploy previews can be tested before going live.
const ASSET_BASE = process.env.CONTEXT && process.env.CONTEXT !== "production" && process.env.DEPLOY_PRIME_URL ? process.env.DEPLOY_PRIME_URL : SITE;
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, "build", "config.json"), "utf8"));

// Files and folders that are build inputs, never published.
const EXCLUDE = new Set([
  "dist", "build", "content", "node_modules", ".git", ".github", ".cache",
  "package.json", "package-lock.json", "netlify.toml", ".puppeteerrc.cjs", "README.md",
  ".gitignore", ".nvmrc",
]);

const log = (...a) => console.log("[calterra-build]", ...a);
const fail = (msg) => { console.error("[calterra-build] ERROR:", msg); process.exit(1); };

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const cdata = (s) => "<![CDATA[" + String(s).replace(/]]>/g, "]]]]><![CDATA[>") + "]]>";
const pick = (html, re) => { const m = html.match(re); return m ? unesc(m[1].trim()) : ""; };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const shortDate = (d) => { const [y, m, day] = d.split("-").map(Number); return `${MONTHS[m - 1]} ${day}, ${y}`; };
const rfc822 = (d) => { // 8:00 AM Pacific on the publish date
  const [y, m, day] = d.split("-").map(Number);
  const dow = DAYS[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  const off = isPacificDST(y, m, day) ? "-0700" : "-0800";
  return `${dow}, ${String(day).padStart(2, "0")} ${MONTHS[m - 1]} ${y} 08:00:00 ${off}`;
};
function isPacificDST(y, m, d) { // 2nd Sunday of March to 1st Sunday of November
  const nthSunday = (mon, n) => { const first = new Date(Date.UTC(y, mon - 1, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (n - 1); };
  const t = m * 100 + d;
  return t >= 300 + nthSunday(3, 2) && t < 1100 + nthSunday(11, 1);
}
const todayPacific = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDE.has(ent.name) && src === ROOT) continue;
    const s = path.join(src, ent.name), d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d); else fs.copyFileSync(s, d);
  }
}

// ---------- 1. copy site ----------
fs.rmSync(DIST, { recursive: true, force: true });
copyTree(ROOT, DIST);
log("copied site to dist/");

// ---------- 1b. Tag Manager snippet + footer guard ----------
// Pages must use Google's official GTM snippet (pushes gtm.start / gtm.js). Older pages and article
// drafts used a direct <script src=gtm.js> plus gtag('js'); upgrade any such page in dist/ so a draft
// built from an old article can't bring the old installation back. Source files are not changed.
{
  const GTM_ID = "GTM-PZDXXVMT";
  const OLD = /[ \t]*<!-- Google tag \(Google Analytics via Tag Manager\) -->\s*<script async src="https:\/\/www\.googletagmanager\.com\/gtm\.js\?id=GTM-[A-Z0-9]+"><\/script>\s*<script>\s*window\.dataLayer = window\.dataLayer \|\| \[\];\s*function gtag\(\)\{dataLayer\.push\(arguments\);\}\s*gtag\('js', new Date\(\)\);\s*<\/script>\n?/;
  const HEAD = `    <!-- Google Tag Manager -->
    <script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
    new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
    j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
    'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
    })(window,document,'script','dataLayer','${GTM_ID}');</script>
    <!-- End Google Tag Manager -->
`;
  const NOSCRIPT = `<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->
`;
  const OLD_SERVICES = /([ \t]*)<li><a href="\/plans-pricing#custom-homes">Custom Homes<\/a><\/li>\s*<li><a href="\/plans-pricing#adus">ADUs<\/a><\/li>\s*<li><a href="(?:\.\.\/)?projects\.html">Remodels &amp; Repairs<\/a><\/li>/;
  let upgraded = 0;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(p); continue; }
      if (!ent.name.endsWith(".html")) continue;
      let html = fs.readFileSync(p, "utf8");
      const before = html;
      if (OLD.test(html)) {
        html = html.replace(OLD, HEAD);
        if (!html.includes("googletagmanager.com/ns.html")) html = html.replace(/<body[^>]*>\n?/, (m) => (m.endsWith("\n") ? m : m + "\n") + NOSCRIPT);
      }
      // Footer "Services" column: older pages and drafts link plan anchors and "Remodels & Repairs".
      html = html.replace(OLD_SERVICES, (m, i) =>
        `${i}<li><a href="/custom-home-construction">Custom Homes</a></li>\n${i}<li><a href="/adu-construction">ADUs</a></li>\n` +
        `${i}<li><a href="/remodeling">Remodeling</a></li>\n${i}<li><a href="/adu-rules">Local ADU rules</a></li>`);
      if (html === before) continue;
      fs.writeFileSync(p, html);
      upgraded++;
    }
  };
  walk(DIST);
  if (upgraded) log(`upgraded the Tag Manager snippet / footer links on ${upgraded} page(s) in dist/`);
}

// ---------- 2. collect articles ----------
const today = process.env.BUILD_TODAY || todayPacific(); // BUILD_TODAY is for local testing only
const posts = [];
for (const file of fs.readdirSync(path.join(ROOT, "posts")).filter((f) => f.endsWith(".html")).sort()) {
  const slug = file.replace(/\.html$/, "");
  const html = fs.readFileSync(path.join(ROOT, "posts", file), "utf8");
  const sidecarPath = path.join(ROOT, "content", "posts", slug + ".json");
  const meta = fs.existsSync(sidecarPath) ? JSON.parse(fs.readFileSync(sidecarPath, "utf8")) : {};

  const ogTitle = pick(html, /<meta\s+property="og:title"\s+content="([^"]*)"/).replace(/\s*\|\s*Calterra Homes$/, "");
  const h1 = pick(html, /<h1[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, "");
  const title = meta.title || ogTitle || h1 || slug;
  const description = meta.description || (pick(html, /<meta\s+name="description"\s+content="([^"]*)"/) || pick(html, /<meta\s+property="og:description"\s+content="([^"]*)"/));
  const date = meta.date || pick(html, /"datePublished":\s*"(\d{4}-\d{2}-\d{2})"/);
  if (!date) fail(`posts/${file} has no publish date (add "datePublished" or content/posts/${slug}.json "date").`);
  if (!description) fail(`posts/${file} has no meta description.`);
  const words = html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;

  const status = meta.status || "publish";
  const future = date > today;
  if (status === "hold" || status === "draft" || future) {
    // Not published: remove the article from dist entirely.
    fs.rmSync(path.join(DIST, "posts", file), { force: true });
    log(`skipped ${slug} (${future ? "dated " + date : status})`);
    continue;
  }
  posts.push({
    slug, file, html, date, title, description,
    url: `${SITE}/posts/${slug}`,
    listTitle: meta.listTitle || title,
    excerpt: meta.excerpt || description,
    tag: meta.tag || "Article",
    topics: meta.topics || "",
    readMinutes: meta.readMinutes || Math.max(2, Math.round(words / 230)),
    metaLine: meta.metaLine || null,
    card: meta.card || {},
    social: meta.social || {},
    hasSidecar: fs.existsSync(sidecarPath),
  });
}
posts.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)));
if (!posts.length) fail("no published articles found in posts/");
const slugs = new Set();
for (const p of posts) { if (slugs.has(p.slug)) fail("duplicate slug " + p.slug); slugs.add(p.slug); }
log(`${posts.length} published articles; newest: ${posts[0].slug} (${posts[0].date})`);

// ---------- 3. blog.html listing ----------
{
  // The listing page comes from build/blog-template.html, so an uploaded blog.html never overrides it.
  const file = path.join(DIST, "blog.html");
  let html = fs.readFileSync(path.join(ROOT, "build", "blog-template.html"), "utf8");
  const START = "<!-- BUILD:POSTS -->", END = "<!-- /BUILD:POSTS -->";
  const i = html.indexOf(START), j = html.indexOf(END);
  if (i < 0 || j < 0) fail("build/blog-template.html is missing the BUILD:POSTS markers");
  const metaLine = (p) => p.metaLine || `${shortDate(p.date)} · ${p.readMinutes} min read`;
  const [first, ...rest] = posts;
  const featured = `
          <a class="featured-post" href="posts/${first.slug}.html" data-topics="${esc(first.topics)}">
            <span class="featured-panel">
              <span class="featured-label">Latest article</span>
              <span class="featured-topic">${esc(first.tag)}</span>
              <span class="featured-date">${esc(metaLine(first))}</span>
            </span>
            <span class="featured-body">
              <span class="post-title-lg">${esc(first.listTitle)}</span>
              <span class="post-excerpt">
                ${esc(first.excerpt)}
              </span>
              <span class="read-link">Read the article →</span>
            </span>
          </a>
`;
  const cards = rest.map((p) => `            <a class="post-card" href="posts/${p.slug}.html" data-topics="${esc(p.topics)}">
              <span class="tag">${esc(p.tag)}</span>
              <span class="post-title">${esc(p.listTitle)}</span>
              <span class="post-excerpt">
                ${esc(p.excerpt)}
              </span>
              <span class="post-meta">${esc(metaLine(p))}</span>
              <span class="read-link">Read →</span>
            </a>`).join("\n");
  const block = `${START}${featured}
          <div class="post-grid">
${cards}
          </div>
          ${END}`;
  html = html.slice(0, i) + block + html.slice(j + END.length);
  fs.writeFileSync(file, html);
  log("wrote blog.html");
}

// ---------- 4. title cards ----------
// A card is made when an article has card data in content/, or is new enough for social posting.
// Older articles without either keep their existing share image. A hand-made images/<slug>-ig.png is used as-is.
const cardJobs = [];
for (const p of posts) {
  const png = `images/${p.slug}-ig.png`;
  const committed = fs.existsSync(path.join(ROOT, png));
  if (committed && !p.card.art) { p.image = `${ASSET_BASE}/${png}`; p.imageFile = path.join(ROOT, png); continue; }
  if (!p.card.art && !p.card.title && p.date < CONFIG.socialStart) continue; // no card needed
  const artPath = p.card.art ? path.join(ROOT, p.card.art) : path.join(ROOT, "build", "default-art.svg");
  if (!fs.existsSync(artPath)) fail(`card art not found: ${p.card.art}`);
  cardJobs.push({
    p, out: path.join(DIST, png),
    kicker: (p.card.kicker || p.tag).toUpperCase().replace(/\bJ?ADUS\b/g, (m) => m.slice(0, -1) + "s"), // keep "ADUs"/"JADUs"
    title: p.card.title || p.title,
    lead: p.card.lead || p.description,
    art: fs.readFileSync(artPath, "utf8"),
  });
  p.image = `${ASSET_BASE}/${png}`;
  p.imageFile = path.join(DIST, png);
}
if (cardJobs.length) await renderCards(cardJobs);

async function launchBrowser() {
  try {
    const puppeteer = (await import("puppeteer")).default;
    const b = await puppeteer.launch({ args: ["--no-sandbox", "--allow-file-access-from-files"] });
    return { kind: "puppeteer", b };
  } catch (e) {
    // Local fallback (Claude's workspace): Playwright + installed Chrome.
    const pwPath = process.env.PLAYWRIGHT_PATH;
    if (!pwPath) throw new Error("puppeteer is not installed: " + e.message);
    const { chromium } = await import(pathToFileURL(pwPath).href);
    const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", args: ["--allow-file-access-from-files"] });
    return { kind: "playwright", b };
  }
}

async function renderCards(jobs) {
  const { kind, b } = await launchBrowser();
  log(`rendering ${jobs.length} title card(s) with ${kind}`);
  const template = path.join(ROOT, "build", "card.html");
  const page = await b.newPage();
  if (kind === "puppeteer") await page.setViewport({ width: 1080, height: 1350 }); else await page.setViewportSize({ width: 1080, height: 1350 });
  for (const j of jobs) {
    await page.goto(pathToFileURL(template).href, { waitUntil: "load" });
    const res = await page.evaluate(async ({ kicker, title, lead, art }) => window.fillCard(kicker, title, lead, art), j);
    if (!res.fits) fail(`title card text does not fit for ${j.p.slug}; shorten card.title or card.lead`);
    fs.mkdirSync(path.dirname(j.out), { recursive: true });
    await page.screenshot({ path: j.out, type: "png" });
    log(`card ${path.basename(j.out)} (title ${res.size}px)`);
  }
  await b.close();
}

// ---------- 5. feed.xml (public RSS) ----------
const enclosure = (p) => (p.imageFile ? `<enclosure url="${p.image}" length="${fs.statSync(p.imageFile).size}" type="image/png" />` : "");
{
  const items = posts.slice(0, 30).map((p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${p.url}</link>
      <guid isPermaLink="true">${p.url}</guid>
      <pubDate>${rfc822(p.date)}</pubDate>
      <description>${esc(p.description)}</description>${p.imageFile ? "\n      " + enclosure(p) : ""}
    </item>`).join("\n");
  fs.writeFileSync(path.join(DIST, "feed.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Calterra Homes Blog</title>
    <link>${SITE}/blog</link>
    <atom:link href="${SITE}/feed.xml" rel="self" type="application/rss+xml" />
    <description>Practical articles on ADUs, custom homes, and remodeling in the Greater Sacramento area.</description>
    <language>en-us</language>
    <lastBuildDate>${rfc822(posts[0].date)}</lastBuildDate>
${items}
  </channel>
</rss>
`);
  log("wrote feed.xml");
}

// ---------- 6. social feeds (read by the Zaps) ----------
// Only articles dated on/after socialStart are included, so nothing already posted by hand is re-posted.
{
  const HASHTAGS = CONFIG.instagramHashtags;
  const fb = (p) => p.social.facebook || `${p.title}\n\n${p.description}\n\nRead the full article: ${p.url}`;
  const ig = (p) => p.social.instagram || `${p.title}\n\n${p.description}\n\nFull article at calterrahomes.com, link in bio.\n\n${HASHTAGS}`;
  const eligible = posts.filter((p) => p.date >= CONFIG.socialStart && p.social.skip !== true).slice(0, 20);
  for (const p of eligible) if (!p.imageFile) fail(`${p.slug} is set for social posting but has no image`);
  for (const [name, caption] of [["facebook", fb], ["instagram", ig]]) {
    const items = eligible.map((p) => `    <item>
      <title>${esc(p.title)}</title>
      <link>${p.url}</link>
      <guid isPermaLink="false">${p.slug}#${name}</guid>
      <pubDate>${rfc822(p.date)}</pubDate>
      <description>${cdata(caption(p))}</description>
      <comments>${p.image}</comments>
      ${enclosure(p)}
    </item>`).join("\n");
    fs.mkdirSync(path.join(DIST, "social"), { recursive: true });
    fs.writeFileSync(path.join(DIST, "social", name + ".xml"), `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Calterra Homes ${name} queue</title>
    <link>${SITE}/blog</link>
    <description>Automation feed for ${name} posts. Not for readers.</description>
${items}
  </channel>
</rss>
`);
    log(`wrote social/${name}.xml (${eligible.length} item(s))`);
  }
}

// ---------- 7. sitemap.xml ----------
{
  const src = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  const pages = [...src.matchAll(/<url>\s*<loc>([^<]+)<\/loc>\s*(?:<lastmod>([^<]+)<\/lastmod>)?\s*<\/url>/g)]
    .map((m) => ({ loc: m[1], lastmod: m[2] }))
    .filter((u) => !u.loc.includes("/posts/"));
  const blog = pages.find((u) => u.loc === `${SITE}/blog`);
  if (blog) blog.lastmod = posts[0].date;
  const prior = Object.fromEntries([...src.matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map((m) => [m[1], m[2]]));
  const all = [...pages, ...posts.map((p) => ({ loc: p.url, lastmod: prior[p.url] && prior[p.url] > p.date ? prior[p.url] : p.date }))];
  fs.writeFileSync(path.join(DIST, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all.map((u) => `  <url>\n    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ""}\n  </url>`).join("\n")}
</urlset>
`);
  log(`wrote sitemap.xml (${all.length} URLs)`);
}

// ---------- 8. share image on each article ----------
for (const p of posts) {
  if (!p.imageFile || p.date < CONFIG.socialStart) continue; // existing articles keep their current share image
  const f = path.join(DIST, "posts", p.file);
  const html = fs.readFileSync(f, "utf8").replace(/(<meta\s+property="og:image"\s+content=")[^"]*(")/, `$1${p.image}$2`);
  fs.writeFileSync(f, html);
}

// ---------- 8b. article structured data (JSON-LD) ----------
// Every published article gets the same complete Article + BreadcrumbList schema, generated here so no
// article has to hand-write it. Any hand-written Article/BlogPosting/NewsArticle block in the page is
// replaced in dist/ (other JSON-LD, e.g. FAQPage, is kept). Source files are not changed.
// Optional fields in content/posts/<slug>.json: "updated": "YYYY-MM-DD" (dateModified),
// "author": "Alex Fong" | "Calterra Homes" (only if the page has no visible "By ..." line),
// "schemaType": "NewsArticle" | "BlogPosting" (default "Article").
{
  const ORG = { "@id": `${SITE}/#organization` };
  const ALEX = { "@type": "Person", "@id": `${SITE}/about#alex-fong`, name: "Alex Fong", url: `${SITE}/about` };
  const ARTICLE_TYPES = new Set(["Article", "BlogPosting", "NewsArticle"]);
  const isArticleBlock = (json) => {
    try {
      const d = JSON.parse(json);
      const items = Array.isArray(d) ? d : d["@graph"] ? d["@graph"] : [d];
      return items.some((x) => [].concat(x["@type"] || []).some((t) => ARTICLE_TYPES.has(t)));
    } catch { return false; }
  };
  for (const p of posts) {
    const sidecarPath = path.join(ROOT, "content", "posts", p.slug + ".json");
    const meta = fs.existsSync(sidecarPath) ? JSON.parse(fs.readFileSync(sidecarPath, "utf8")) : {};
    const f = path.join(DIST, "posts", p.file);
    let html = fs.readFileSync(f, "utf8");

    // Author = the visible byline; without one, the sidecar's "author"; otherwise the company.
    const byline = (html.match(/\bBy\s+(Alex Fong|Calterra Homes)\b/) || [])[1] || meta.author || "Calterra Homes";
    const author = byline === "Alex Fong" ? ALEX : ORG;
    const headline = pick(html, /<h1[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() || p.title;
    const image = p.imageFile ? `${SITE}/images/${path.basename(p.imageFile)}` : (pick(html, /<meta\s+property="og:image"\s+content="([^"]*)"/) || `${SITE}/images/og-image.png`);
    const modified = meta.updated && meta.updated > p.date ? meta.updated : p.date;

    const graph = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": meta.schemaType && ARTICLE_TYPES.has(meta.schemaType) ? meta.schemaType : "Article",
          "@id": `${p.url}#article`,
          headline,
          description: p.description,
          image,
          datePublished: p.date,
          dateModified: modified,
          author,
          publisher: ORG,
          mainEntityOfPage: p.url,
          isPartOf: { "@id": `${SITE}/#website` },
          inLanguage: "en-US",
        },
        // Same company node as the home page, so the publisher resolves on the article page itself.
        { "@type": "GeneralContractor", "@id": `${SITE}/#organization`, name: "Calterra Homes", url: `${SITE}/`, logo: `${SITE}/images/calterra-logo.svg` },
        {
          "@type": "BreadcrumbList",
          "@id": `${p.url}#breadcrumb`,
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: `${SITE}/` },
            { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blog` },
            { "@type": "ListItem", position: 3, name: headline, item: p.url },
          ],
        },
      ],
    };
    const json = JSON.stringify(graph, null, 2).replace(/</g, "\\u003c").replace(/\n/g, "\n    ");
    html = html.replace(/[ \t]*<script type="application\/ld\+json">([\s\S]*?)<\/script>\n?/g, (m, body) => (isArticleBlock(body) ? "" : m));
    html = html.replace(/([ \t]*)<\/head>/, (m, i) => `    <script type="application/ld+json">\n    ${json}\n    </script>\n${i}</head>`);
    fs.writeFileSync(f, html);
  }
  log(`wrote Article structured data for ${posts.length} article(s)`);
}

// ---------- 9. build report (used by the publishing task) ----------
fs.writeFileSync(path.join(DIST, "build-info.json"), JSON.stringify({
  built: new Date().toISOString(),
  commit: process.env.COMMIT_REF || null,
  context: process.env.CONTEXT || "local",
  articles: posts.map((p) => ({ slug: p.slug, date: p.date, image: p.image || null })),
}, null, 2));
log("done");
