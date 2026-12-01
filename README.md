# calterra-homes-site
Calterra Homes website: https://calterrahomes.com, hosted on Netlify.

## How the blog is built
Netlify runs `npm run build` (`build/build.mjs`) on every deploy and publishes the `dist/` folder. The build:

- Copies every site file into `dist/`.
- Generates these files from the articles in `posts/`:
  - **`blog.html`**: the article list, made from `build/blog-template.html`. The `blog.html` in this repo is not used.
  - **`feed.xml`**: the public RSS feed.
  - **`sitemap.xml`**: blog URLs come from `posts/`. All other URLs come from the `sitemap.xml` in this repo.
  - **`images/<slug>-ig.png`**: title cards for new articles.
  - **`social/facebook.xml` and `social/instagram.xml`**: the feeds the Zapier automations watch to post new articles.

Nothing is committed back to GitHub, so each commit makes one deploy. If a build fails, the live site stays as it was.

## Adding an article
1. Add `posts/<slug>.html`. It needs a meta description and a publish date, either `"datePublished"` in its JSON-LD or `"date"` in the data file below.
2. Optional: add `content/posts/<slug>.json` for the list text, tag, topics, title card and social captions. See the existing files for the format.
3. Optional: add `content/art/<slug>.svg` for the title card illustration. Without one, the card uses `build/default-art.svg`.

## Article controls
- To hold an article, set `"status": "hold"` in its data file. The article, its list entry and its social posts are then left out of the site.
- An article dated in the future is left out until a build runs on or after that date.
- Social feeds only include articles dated on or after `socialStart` in `build/config.json`.
- Never change a published article's slug. The slug is how Zapier avoids posting the same article twice.
