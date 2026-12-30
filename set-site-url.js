// Usage: node set-site-url.js https://your-username.github.io/your-repo/
// (Also works with a custom domain, e.g. node set-site-url.js https://plainbento.com/)
const fs = require("fs");
const path = require("path");

const OLD_URL = "https://YOUR_USERNAME.github.io/YOUR_REPO/";
let raw = process.argv[2];
if (!raw) {
  console.error("Please provide your deployed site URL, e.g.:");
  console.error("  node set-site-url.js https://alice.github.io/simple-tools/");
  process.exit(1);
}
if (!/^https?:\/\//i.test(raw)) {
  raw = "https://" + raw;
}
if (!raw.endsWith("/")) {
  raw += "/";
}

const files = fs.readdirSync(__dirname).filter((f) =>
  f.endsWith(".html") || f === "sitemap.xml" || f === "robots.txt"
);

let updated = 0;
for (const f of files) {
  const full = path.join(__dirname, f);
  const src = fs.readFileSync(full, "utf8");
  const next = src.split(OLD_URL).join(raw);
  if (next !== src) {
    fs.writeFileSync(full, next, "utf8");
    updated += 1;
    console.log("Updated:", f);
  }
}
console.log(`Done! Replaced placeholder with ${raw} in ${updated} file(s).`);
