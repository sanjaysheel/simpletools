"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");

function listRoot(ext) {
  return fs.readdirSync(ROOT).filter((f) => f.endsWith(ext)).sort();
}

// 1. JavaScript syntax check
const jsFiles = listRoot(".js");
for (const f of jsFiles) {
  execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
}
console.log(`PASS: Syntax check (${jsFiles.length} root JS files)`);

// 2. HTML SEO, JSON-LD, internal links, and sitemap parity
const htmlFiles = listRoot(".html");
assert.strictEqual(htmlFiles.length, 11, `Expected 11 HTML pages, found ${htmlFiles.length}`);

const titles = new Set();
const descs = new Set();
const canonicals = new Set();
const requiredTokens = [
  "og:title",
  "og:description",
  "og:url",
  "og:image",
  "twitter:card",
  "favicon.svg",
  "site.webmanifest",
  "xlsx-core.js",
  "convert-core.js"
];

for (const f of htmlFiles) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  const tm = /<title>([\s\S]*?)<\/title>/.exec(src);
  const dm = /<meta name="description" content="([^"]+)"/.exec(src);
  const cm = /<link rel="canonical" href="([^"]+)"/.exec(src);
  assert(tm && dm && cm, `${f} missing title, description, or canonical`);
  assert(!titles.has(tm[1]), `Duplicate title in ${f}: ${tm[1]}`);
  assert(!descs.has(dm[1]), `Duplicate description in ${f}`);
  assert(!canonicals.has(cm[1]), `Duplicate canonical in ${f}: ${cm[1]}`);
  assert(!cm[1].includes("YOUR_USERNAME") && !cm[1].includes("YOUR_REPO"), `${f} still has placeholder canonical URL`);
  titles.add(tm[1]);
  descs.add(dm[1]);
  canonicals.add(cm[1]);

  for (const tok of requiredTokens) {
    assert(src.includes(tok), `${f} missing required token: ${tok}`);
  }

  const ldRe = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  let m;
  let ldCount = 0;
  while ((m = ldRe.exec(src)) !== null) {
    JSON.parse(m[1]);
    ldCount += 1;
  }
  assert(ldCount >= 1, `${f} missing valid JSON-LD`);

  const hrefRe = /href="([^"#?]+)(?:[?#][^"]*)?"/g;
  while ((m = hrefRe.exec(src)) !== null) {
    const target = m[1];
    if (/^https?:\/\//i.test(target)) continue;
    assert(fs.existsSync(path.join(ROOT, target)), `${f} has broken link: ${target}`);
  }
}

const sitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
assert.strictEqual(locs.length, htmlFiles.length, "sitemap.xml URL count mismatch");
for (const loc of locs) {
  assert(canonicals.has(loc), `sitemap.xml URL missing matching canonical: ${loc}`);
}

const robots = fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8");
assert(robots.includes("sitemap.xml") && !robots.includes("YOUR_USERNAME"), "robots.txt sitemap URL missing or placeholder");
for (const asset of [".nojekyll", "favicon.svg", "og-image.png", "site.webmanifest", "styles.css", "sw.js", "xlsx-core.js"]) {
  assert(fs.existsSync(path.join(ROOT, asset)), `Missing required asset: ${asset}`);
}
console.log("PASS: SEO metadata, JSON-LD, internal links, sitemap.xml, and assets");

// 3. Independence check (no javainuse or unexpected external runtime URLs)
const scanFiles = [...htmlFiles, ...listRoot(".css"), ...jsFiles.filter((f) => f !== "set-site-url.js")];
const allowedHosts = /w3\.org\/2000\/svg|schema\.org|sitemaps\.org|schemas\.openxmlformats\.org|sanjaysheel\.github\.io\/simpletools/;
for (const f of scanFiles) {
  const lines = fs.readFileSync(path.join(ROOT, f), "utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    assert(!/javainuse/i.test(line), `Unexpected reference in ${f}:${idx + 1}`);
    const urls = line.match(/https?:\/\/[^\s"'<>)]+/gi) || [];
    for (const u of urls) {
      assert(allowedHosts.test(u), `Unexpected external URL in ${f}:${idx + 1}: ${u}`);
    }
  });
}
console.log("PASS: Zero third-party runtime URLs or trackers");

// 4. Core module smoke tests (UUID + Data Converter 10x10 matrix + Snappy Parquet)
const CC = require(path.join(ROOT, "convert-core.js"));
const fmts = ["csv", "tsv", "json", "jsonl", "parquet", "xml", "yaml", "sql", "markdown", "html"];
const sampleCsv = '\uFEFFid,name,score,active,ship_date,note\n1,"Ada, ""Lovelace""",98.5,true,2027-01-02,"Line 1\nCafé 🚀"\n2,Sam Patel,84,false,,""\n3,Maya Lin,91.25,true,2027-01-05,"a; b | c <tag>"';

for (const f1 of fmts) {
  const mid = CC.convertData(sampleCsv, "csv", f1, { keepNulls: true });
  assert(mid.valid, `csv -> ${f1} failed: ${mid.error}`);
  for (const f2 of fmts) {
    const r = CC.convertData(mid.output, f1, f2, { keepNulls: true });
    assert(r.valid, `${f1} -> ${f2} failed: ${r.error}`);
    assert.strictEqual(r.table.rows.length, 3, `${f1} -> ${f2} wrong row count`);
  }
}

const complexJson = '{"meta":{"ok":true},"data":[{"id":9007199254740993,"user":{"name":"Ada"},"tags":["p1"],"ship_date":null,"note":""}]}';
const pq = CC.convertData(complexJson, "json", "parquet", { nested: "flatten", parquetCompression: "snappy" });
assert(pq.valid, pq.error);
const back = CC.convertData(pq.output, "parquet", "json", { nested: "unflatten", keepNulls: true });
assert(back.valid, back.error);
const parsedBack = JSON.parse(back.output);
assert.strictEqual(parsedBack[0].id, "9007199254740993");
assert.strictEqual(parsedBack[0].user.name, "Ada");
assert.deepStrictEqual(parsedBack[0].tags, ["p1"]);
assert.strictEqual(parsedBack[0].ship_date, null);
assert.strictEqual(parsedBack[0].note, "");
console.log("PASS: ConvertCore 100/100 matrix + Snappy Parquet complex round-trip");

const U = require(path.join(ROOT, "uuid-core.js"));
const v4 = U.generateUuidV4();
assert(U.isValidUuid(v4) && U.getUuidVersion(v4) === 4, "Generated v4 UUID invalid");
const v7 = U.generateUuidV7();
assert(U.isValidUuid(v7) && U.getUuidVersion(v7) === 7, "Generated v7 UUID invalid");
console.log("PASS: UuidCore v4/v7 smoke tests");

const D = require(path.join(ROOT, "dev-core.js"));
assert.strictEqual(D.sha256Hex("hello"), "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
assert.strictEqual(D.generatePassword({ length: 16 }).value.length, 16);
console.log("PASS: DevCore hash/password smoke tests");

const T = require(path.join(ROOT, "text-core.js"));
assert.strictEqual(T.formatJson('{"a":1}', { indent: 0 }).valid, true);
assert(T.formatSql("select u.id from users u where u.active=1").includes("SELECT"));
assert.strictEqual(T.diffJsonSemantic('{"a":1,"b":2}', '{"b":2,"a":1}').changes.length, 0);
console.log("PASS: TextCore JSON/SQL/diff smoke tests");

// 5. Excel (.xlsx), Parquet Inspector, and LZ4_RAW checks
(async () => {
  const XC = require(path.join(ROOT, "xlsx-core.js"));
  const sampleTbl = {
    headers: ["id", "name", "price", "active", "dt"],
    rows: [
      [1, "Café 🚀", 12.5, "true", "2027-01-02"],
      [2, 'Ada, "Lovelace"', null, "false", ""]
    ]
  };
  const xBuf = XC.writeXlsx(sampleTbl, { sheetName: "Data" });
  const xBack = await XC.readXlsxAsync(xBuf);
  assert.deepStrictEqual(xBack.headers, ["id", "name", "price", "active", "dt"]);
  assert.strictEqual(xBack.rows[0][1], "Café 🚀");
  assert.strictEqual(xBack.rows[0][3], "true");
  assert.strictEqual(xBack.rows[0][4], "2027-01-02");
  assert.strictEqual(xBack.rows[1][2], null);

  const pqBack = await CC.convertDataAsync(xBuf, "xlsx", "parquet", { parquetCompression: "snappy" });
  assert(pqBack.valid, pqBack.error);
  const meta = CC.inspectParquet(pqBack.output);
  assert.strictEqual(meta.numRows, 2);
  assert.strictEqual(meta.columns.length, 5);
  assert.strictEqual(meta.columns[0].codec, "SNAPPY");
  assert.strictEqual(meta.columns[2].nullCount, 1);

  // LZ4_RAW direct vector: literal "abcde" + match(offset=5, len=5) -> "abcdeabcde"
  const lz4Block = new Uint8Array([0x51, 97, 98, 99, 100, 101, 0x05, 0x00]);
  const lz4Out = CC.lz4RawDecompress(lz4Block, 10);
  assert.strictEqual(Buffer.from(lz4Out).toString("utf8"), "abcdeabcde");
  console.log("PASS: Excel (.xlsx) round-trip, Parquet Inspector, and LZ4_RAW decoder");
})().catch((err) => {
  console.error("ASYNC CHECK FAIL:", err);
  process.exit(1);
});
