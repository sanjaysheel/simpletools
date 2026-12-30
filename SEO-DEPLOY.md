# GitHub Pages Deployment & SEO Launch Checklist

No code can guarantee `#1` ranking on ultra-competitive single words like `format` or `uuid`, especially for a new `github.io` site — ranking comes from search intent match, speed, clean structure, indexing, and real backlinks. Everything technical is already wired up.

## 1. Set Your Real Site URL (1 command)
After creating your GitHub repository (for example `https://alice.github.io/simple-tools/` or a custom domain like `https://plainbento.com/`), run:

```bash
node set-site-url.js https://YOUR-ACTUAL-URL/
```

This replaces `https://YOUR_USERNAME.github.io/YOUR_REPO/` across all 11 HTML pages, `sitemap.xml`, and `robots.txt`.

## 2. Deploy to GitHub Pages
1. Push all files (including `.nojekyll`, `robots.txt`, `sitemap.xml`, `site.webmanifest`, `favicon.svg`, `og-image.png`, and all 11 `.html` pages) to your repo's `main` branch.
2. In GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/ (root)`)**.

## 3. Submit to Search Engines (Free & Essential)
1. **Google Search Console**: Add your site URL, verify ownership (HTML tag or file), then submit `sitemap.xml`.
2. **Bing Webmaster Tools**: Import directly from Google Search Console (also helps DuckDuckGo and ChatGPT/Copilot discovery).
3. Request indexing on your top pages first: `/`, `/data-converter.html`, `/uidv4.html`, `/json-formatter.html`, `/sql-formatter.html`, `/compare.html`.

## 4. What Helps You Actually Rank Higher
- Focus on specific searches first — e.g. **"csv to parquet converter offline"**, **"uuid v7 generator browser"**, **"json sql text compare no signup"** — instead of single words like `"uuid"`.
- A short custom domain (e.g., `.com`) usually builds stronger brand trust and CTR than a `.github.io` subdomain.
- Share genuine links where developers find it useful (GitHub README, Stack Overflow answers only when genuinely relevant, dev blogs, Reddit/Hacker News Show HN).
