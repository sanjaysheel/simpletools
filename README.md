# Simple Tools

[![CI Checks](https://github.com/sanjaysheel/simpletools/actions/workflows/ci.yml/badge.svg)](https://github.com/sanjaysheel/simpletools/actions/workflows/ci.yml)
[![Deploy GitHub Pages](https://github.com/sanjaysheel/simpletools/actions/workflows/pages.yml/badge.svg)](https://github.com/sanjaysheel/simpletools/actions/workflows/pages.yml)

Free, private, offline-capable browser tools that run **100% locally** — no ads, no signups, and no data sent to any server.

**Live site:** https://sanjaysheel.github.io/simpletools/

## Tools Included
- **Convert Any Data Format** (`data-converter.html`) — Any-to-any conversion across **11 formats**: CSV, **Excel (`.xlsx`)**, TSV, JSON, JSONL/NDJSON, binary **Apache Parquet (`.parquet`)**, XML, YAML, SQL `INSERT` (with optional `CREATE TABLE`), Markdown tables, and HTML tables.
  - Pure-JS Parquet writer (**Uncompressed** & **Snappy**, spec-exact `data_page_offset` field 9, logical types), reader (**Uncompressed**, **Snappy**, **GZIP**, **`LZ4_RAW`**, dictionary encoding, Data Page V2, nested schemas), and built-in **Parquet Schema & Metadata Inspector**.
  - Pure-JS **Excel (`.xlsx`)** reader/writer with multi-sheet picker, dates, booleans, numbers, Unicode/emojis, and DEFLATE support.
  - Handles nested JSON flattening/unflattening, wrapped API responses, `>53`-bit integers, auto-detected delimiters, BOMs, multi-INSERT SQL dumps, and large files (`>250 KB`).
- **Offline PWA (`sw.js`)** — Installable as an app and works completely offline after first load.
- **Unique Codes / UUIDs** (`uidv4.html`, `uidv3.html`, `uidv5.html`, `uidvalidate.html`, `uidversion.html`) — UUID v1, v3, v4, v5, v7 (RFC 9562), ULID, NanoID, ObjectID, Snowflake IDs, validator, version checker, 13-format converter, and bulk deduplicator/sorter.
- **Formatters** (`json-formatter.html`, `sql-formatter.html`) — JSON prettify/validate/sort/escape/minify and tokenizer-safe SQL formatting/minifying.
- **Compare** (`compare.html`) — Side-by-side & unified diff for Text, semantic JSONPath JSON Compare, and normalized SQL Compare.
- **Passwords & Security** (`security-tools.html`) — Passwords & passphrases, API keys, offline MD5/SHA-1/SHA-256/SHA-512 hashing, and local JWT decoder.
- **Everyday Helpers** — Word Counter & Text Cleaner, Date & Timestamp Converter, Drag & Drop file loading, Favorites, Dark Mode, and `Ctrl + K` Quick Search.

## Local Development & Checks
Run the automated check suite (JS syntax, SEO tags/JSON-LD/links/sitemap parity, zero third-party URLs, 10×10 converter matrix, Snappy Parquet round-trip, and UUID smoke tests):

```bash
node tests/check.js
```

## GitHub Actions & Deployment
- **CI Checks** (`.github/workflows/ci.yml`) runs `node tests/check.js` on every push and pull request.
- **Deploy GitHub Pages** (`.github/workflows/pages.yml`) validates the site, stages only public static files into `_site/`, and deploys automatically to GitHub Pages on every push to `main`.

> One-time GitHub setting: open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.

## Switching to a Custom Domain Later
```bash
node set-site-url.js https://your-domain.com/
```
Update `allowedHosts` in `tests/check.js` to match, then commit and push.

## License
See [LICENSE](LICENSE).
