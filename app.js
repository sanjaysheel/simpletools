(function () {
  "use strict";

  const U = window.UuidCore;
  const D = window.DevCore;
  const T = window.TextCore;
  const E = window.ExtraCore;
  const CC = window.ConvertCore;
  const THEME_KEY = "uuid_studio_theme_v1";
  const HISTORY_KEY = "uuid_studio_history_v1";
  const FAV_KEY = "uuid_studio_favs_v1";

  const CATS = {
    codes: { label: "Unique Codes", modes: ["v4", "v1", "v7", "v5", "v3", "ulid", "nanoid", "objectid", "snowflake"] },
    format: { label: "Format", modes: ["jsonfmt", "sqlfmt", "csvjson", "textclean"] },
    compare: { label: "Compare", modes: ["textcmp", "jsoncmp", "sqlcmp"] },
    security: { label: "Passwords & Security", modes: ["password", "apikey", "hash", "jwt"] },
    check: { label: "Check & Convert", modes: ["validate", "version", "convert", "dedup", "dates"] }
  };

  const MODE_CAT = {};
  Object.keys(CATS).forEach(function (c) {
    CATS[c].modes.forEach(function (m) { MODE_CAT[m] = c; });
  });

  const HUB_CARDS = [
    { icon: "#", title: "Generate a Unique Code (UUID)", desc: "Make a one-of-a-kind label for a user, order, file, or database row.", meta: "Random, time-based, short & numeric codes", mode: "v4" },
    { icon: "{}", title: "Format JSON", desc: "Turn cramped JSON into neat, easy-to-read lines and catch typos.", meta: "Prettify, minify, sort keys", mode: "jsonfmt" },
    { icon: "DB", title: "Format SQL", desc: "Clean up messy SQL database queries so every clause is easy to read.", meta: "Safe formatting & minify", mode: "sqlfmt" },
    { icon: "≠", title: "Compare Two Things", desc: "Paste two texts, JSONs, or SQL queries side by side to see what changed.", meta: "Text, JSON & SQL compare", mode: "textcmp" },
    { icon: "K", title: "Create a Password or Key", desc: "Make a strong password, word passphrase, secret API key, or read a JWT.", meta: "Passwords, keys, hash & JWT", mode: "password" },
    { icon: "✓", title: "Check or Convert a Code", desc: "Check if a code is valid, find its version, remove duplicates, or convert it.", meta: "Validate, convert & clean lists", mode: "validate" },
    { icon: "⇄", title: "Convert Any Data Format", desc: "Convert CSV, Excel (.xlsx), Parquet, JSON, TSV, XML, YAML, SQL, Markdown, or HTML.", meta: "11 formats · Parquet & Excel (.xlsx)", mode: "csvjson" },
    { icon: "⏱", title: "Date & Time Helper", desc: "Turn number timestamps into normal dates or count days between two dates.", meta: "Timestamps & date calculator", mode: "dates" }
  ];

  const MODES = {
    v4: { label: "Random (Best)", title: "Create a Random Unique Code (UUID v4)", sub: "A brand-new random label that won't clash with anything else.", hint: "Best for most people. Click \"Make a new code\" to get a random code with no personal or time info inside.", btn: "Make a new code", kind: "gen", keywords: "uuid v4 random unique code id generate guid" },
    v1: { label: "Time-based (v1)", title: "Create a Time-Based Code (UUID v1)", sub: "A unique code built from the current date and time.", hint: "Use this if an older system specifically asks for a UUID v1 (time-based code).", btn: "Make a new code", kind: "gen", diagram: true, keywords: "uuid v1 time date unique code id guid" },
    v7: { label: "Sortable (v7)", title: "Create a Sortable Code (UUID v7)", sub: "A unique code that naturally stays in time order.", hint: "Great for databases: newer codes automatically sort after older ones.", btn: "Make a new code", kind: "gen", keywords: "uuid v7 sorted database primary key unique code id" },
    v5: { label: "From Text (v5)", title: "Make a Repeat Code from Text (UUID v5)", sub: "Typing the same text always creates the exact same code.", hint: "Useful when you want two computers to produce the same code for the same word or link (uses SHA-1).", btn: "Make code from text", kind: "named", keywords: "uuid v5 deterministic text name sha1 repeat" },
    v3: { label: "From Text, older (v3)", title: "Make a Repeat Code from Text (UUID v3)", sub: "Older version that turns the same text into the same code.", hint: "Only use this if an older system requires MD5. Otherwise pick \"From Text (v5)\".", btn: "Make code from text", kind: "named", keywords: "uuid v3 deterministic text name md5 older" },
    ulid: { label: "Short Sortable", title: "Create a Short Sortable Code (ULID)", sub: "Shorter than a UUID (26 characters) and sorts by time.", hint: "Easy to paste into URLs and stays in chronological order.", btn: "Make a new code", kind: "gen", keywords: "ulid short sortable base32 unique code id" },
    nanoid: { label: "Tiny Code", title: "Create a Tiny Random Code (NanoID)", sub: "Compact random code (21 characters by default) for links.", hint: "Ideal for short share links, invite codes, or friendly URLs.", btn: "Make a new code", kind: "gen", keywords: "nanoid short tiny link url slug code id" },
    objectid: { label: "MongoDB Style", title: "Create a MongoDB-Style Code (ObjectID)", sub: "24-character code made of letters and numbers.", hint: "Matches the standard document ID format used by MongoDB.", btn: "Make a new code", kind: "gen", keywords: "objectid mongodb 24 hex unique code id" },
    snowflake: { label: "Numbers Only", title: "Create a Numeric Code (Snowflake)", sub: "A unique number made only of digits (no letters or dashes).", hint: "Used by apps like Discord and Twitter for very fast numeric IDs.", btn: "Make a new number", kind: "gen", keywords: "snowflake number numeric bigint discord twitter id" },

    jsonfmt: { label: "Format JSON", title: "Format or Check JSON", sub: "Make messy JSON neat, readable, and error-free.", hint: "Paste any JSON below — it formats automatically and highlights typos with the line number.", btn: "Format JSON", kind: "fmt", keywords: "json format pretty beautify minify validate check" },
    sqlfmt: { label: "Format SQL", title: "Format SQL Query", sub: "Make database queries tidy and easy to read.", hint: "Paste any SQL query below to organize clauses cleanly without changing text inside quotes or comments.", btn: "Format SQL", kind: "fmt", keywords: "sql format pretty beautify minify query database" },

    textcmp: { label: "Compare Text", title: "Compare Two Texts", sub: "Spot every word or line that changed between two versions.", hint: "Paste the old version on the left and the new version on the right. Changed words are highlighted automatically.", btn: "Compare Text", kind: "compare", keywords: "text compare diff difference side by side changes" },
    jsoncmp: { label: "Compare JSON", title: "Compare Two JSONs", sub: "Find exactly which fields were added, removed, or changed.", hint: "Even if lines are in a different order, this finds real value differences automatically.", btn: "Compare JSON", kind: "compare", keywords: "json compare diff difference changes semantic" },
    sqlcmp: { label: "Compare SQL", title: "Compare Two SQL Queries", sub: "Spot real differences between two database queries.", hint: "Ignores extra spacing and comments by default so you only see real query changes.", btn: "Compare SQL", kind: "compare", keywords: "sql compare diff query changes database" },

    password: { label: "Password", title: "Create a Strong Password", sub: "Generate safe passwords or easy-to-type word passphrases.", hint: "Created right here in your browser — never saved to history or sent anywhere.", btn: "Make a new password", kind: "gen", keywords: "password passphrase strong secure random generator" },
    apikey: { label: "Secret Key", title: "Create a Secret API Key", sub: "Make safe tokens for apps, webhooks, and servers.", hint: "Adjust prefix (like sk_live_) or format inside \"More settings\" if needed.", btn: "Make a new key", kind: "gen", keywords: "api key token secret bearer webhook generate" },
    hash: { label: "Text Hash", title: "Create a Text Hash", sub: "Turn text into MD5, SHA-1, SHA-256, or SHA-512 fingerprints.", hint: "Type anything below to see its fixed fingerprint immediately. Works completely offline.", btn: "Calculate Hash", kind: "hash", keywords: "hash md5 sha1 sha256 sha512 checksum fingerprint" },
    jwt: { label: "Read JWT", title: "Read a JWT Login Token", sub: "See the readable data stored inside a JWT token.", hint: "Paste a token (starts with eyJ...) or click \"Sample\" to try one. Nothing leaves your computer.", btn: "Read Token", kind: "jwt", keywords: "jwt token decode read inspect header payload" },

    validate: { label: "Check Valid", title: "Check if a Code is Valid", sub: "Paste a UUID, ULID, or ObjectID to check it and read its info.", hint: "Not sure if a code is typed properly or when it was made? Paste it below to find out.", btn: "Check Code", kind: "inspect", keywords: "validate check uuid ulid objectid verify valid" },
    version: { label: "Find Version", title: "Find a UUID's Version", sub: "See whether a UUID is v1, v3, v4, v5, v7, or another type.", hint: "Paste any UUID below and we will identify its version and creation time (if it has one).", btn: "Find Version", kind: "inspect", keywords: "uuid version checker find decode type" },
    convert: { label: "Convert Format", title: "Convert a UUID Format", sub: "Turn a UUID into uppercase, no dashes, Base64, Base58, SQL, and more.", hint: "Paste a UUID (or Base64 / Base58 / number) to see every equivalent format side by side.", btn: "Convert", kind: "convert", keywords: "uuid convert base64 base58 hex decimal sql format" },
    dedup: { label: "Remove Duplicates", title: "Remove Duplicates from a List", sub: "Clean up a list of codes and optionally sort them in order.", hint: "Paste one code per line (or comma-separated) to remove repeated items instantly.", btn: "Clean List", kind: "dedup", keywords: "dedup duplicate remove sort clean list unique" },
    csvjson: { label: "Data Converter", title: "Convert Any Data Format", sub: "Switch between CSV, Excel (.xlsx), Parquet, JSON, TSV, XML, YAML, SQL, Markdown, and HTML.", hint: "Pick your \"From\" and \"To\" formats below, then paste text or choose/drop a file (supports binary .parquet & .xlsx files).", btn: "Convert", kind: "csvjson", keywords: "csv parquet excel xlsx json jsonl ndjson tsv xml yaml sql markdown html table convert inspector" },
    textclean: { label: "Text Cleaner", title: "Word Counter & Text Cleaner", sub: "Count words and clean up messy text in one click.", hint: "Paste or drop any text file to see word/character counts and tidy spacing, casing, or lines.", btn: "Clean", kind: "textclean", keywords: "word count character cleaner uppercase lowercase sort lines text" },
    dates: { label: "Date & Time", title: "Date & Timestamp Converter", sub: "Turn timestamps into normal dates or count days between dates.", hint: "Type a number timestamp (like 1798642594) or a date (like 2026-12-30) — or use the calculator below.", btn: "Convert", kind: "dates", keywords: "date time timestamp unix epoch days between calculator timezone" }
  };

  const SNIPPETS = {
    v4: { js: 'const code = crypto.randomUUID();', py: 'import uuid\ncode = str(uuid.uuid4())', java: 'UUID code = UUID.randomUUID();', sql: 'SELECT gen_random_uuid();' },
    v1: { js: 'import { v1 } from "uuid";\nconst code = v1();', py: 'import uuid\ncode = str(uuid.uuid1())', java: 'Generators.timeBasedGenerator().generate();', sql: 'SELECT uuid_generate_v1();' },
    v7: { js: 'import { v7 } from "uuid";\nconst code = v7();', py: 'import uuid\ncode = str(uuid.uuid7()) # Python 3.14+', java: 'Generators.timeBasedEpochGenerator().generate();', sql: 'SELECT uuidv7();' },
    v5: { js: 'import { v5 } from "uuid";\nconst code = v5("example.com", v5.DNS);', py: 'import uuid\ncode = str(uuid.uuid5(uuid.NAMESPACE_DNS, "example.com"))', java: 'Generators.nameBasedGenerator(ns, sha1).generate("example.com");', sql: "SELECT uuid_generate_v5(uuid_ns_dns(), 'example.com');" },
    v3: { js: 'import { v3 } from "uuid";\nconst code = v3("example.com", v3.DNS);', py: 'import uuid\ncode = str(uuid.uuid3(uuid.NAMESPACE_DNS, "example.com"))', java: 'Generators.nameBasedGenerator(ns).generate("example.com");', sql: "SELECT uuid_generate_v3(uuid_ns_dns(), 'example.com');" },
    ulid: { js: 'import { ulid } from "ulid";\nconst code = ulid();', py: 'from ulid import ULID\ncode = str(ULID())', java: 'UlidCreator.getMonotonicUlid().toString();', sql: 'CREATE TABLE items (id CHAR(26) PRIMARY KEY);' },
    nanoid: { js: 'import { nanoid } from "nanoid";\nconst code = nanoid(21);', py: 'from nanoid import generate\ncode = generate(size=21)', java: 'NanoIdUtils.randomNanoId();', sql: 'CREATE TABLE items (id VARCHAR(21) PRIMARY KEY);' },
    objectid: { js: 'import { ObjectId } from "bson";\nconst code = new ObjectId().toHexString();', py: 'from bson import ObjectId\ncode = str(ObjectId())', java: 'new ObjectId().toHexString();', sql: 'CREATE TABLE docs (id CHAR(24) PRIMARY KEY);' },
    snowflake: { js: 'const code = ((BigInt(Date.now()) - 1420070400000n) << 22n) | (1n << 17n);', py: 'code = ((int(time.time()*1000) - 1420070400000) << 22)', java: 'long code = (System.currentTimeMillis() - 1420070400000L) << 22;', sql: 'CREATE TABLE events (id BIGINT PRIMARY KEY);' },
    jsonfmt: { js: 'JSON.stringify(JSON.parse(raw), null, 2);', py: 'json.dumps(json.loads(raw), indent=2, sort_keys=True)', java: 'mapper.writerWithDefaultPrettyPrinter().writeValueAsString(node);', sql: 'SELECT jsonb_pretty(col::jsonb);' },
    sqlfmt: { js: 'format(query, { language: "postgresql" });', py: 'sqlparse.format(query, reindent=True, keyword_case="upper")', java: '// Use hibernate BasicFormatterImpl', sql: '-- Put major clauses on their own lines' },
    password: { js: '// Use crypto.getRandomValues for safe passwords', py: 'import secrets\nsecrets.token_urlsafe(16)', java: 'new SecureRandom();', sql: '-- Always store password hashes (Argon2/bcrypt), never plaintext' },
    apikey: { js: 'crypto.getRandomValues(new Uint8Array(32));', py: 'import secrets\nsecrets.token_urlsafe(32)', java: 'new SecureRandom().nextBytes(buf);', sql: '-- Store only a SHA-256 hash of API keys' }
  };

  const SAMPLES = {
    jsonL: JSON.stringify({ order_id: "550e8400-e29b-41d4-a716-446655440000", customer: { name: "Ada", plan: "free" }, items: ["book", "pen"] }, null, 2),
    jsonR: JSON.stringify({ order_id: "550e8400-e29b-41d4-a716-446655440000", customer: { name: "Ada", plan: "pro", verified: true }, items: ["pen", "book"] }, null, 2),
    sqlL: "select id, name -- old query\nfrom users where active = 1 limit 20;",
    sqlR: "SELECT id, email\nFROM users\nWHERE active = 1 AND verified = true\nLIMIT 50;",
    textL: "Meeting time: 10:00 AM\nLocation: Room A\nNotes: Bring draft slides",
    textR: "Meeting time: 11:30 AM\nLocation: Room A\nNotes: Bring final slides\nOwner: Sam"
  };

  const el = function (id) { return document.getElementById(id); };
  function sGet(k) { try { return localStorage.getItem(k); } catch (_e) { return null; } }
  function sSet(k, v) { try { localStorage.setItem(k, v); } catch (_e) { /* ignore */ } }

  let toastTimer = null;
  function toast(msg) {
    let t = el("appToast");
    if (!t) { t = document.createElement("div"); t.id = "appToast"; t.className = "toast"; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, 1600);
  }

  function copy(text, msg) {
    if (!text) { toast("Nothing to copy yet"); return Promise.resolve(false); }
    function fb() {
      const ta = document.createElement("textarea"); ta.value = text; ta.readOnly = true;
      ta.style.position = "fixed"; ta.style.left = "-9999px"; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (_e) { ok = false; }
      document.body.removeChild(ta); return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { toast(msg || "Copied!"); return true; },
        function () { const ok = fb(); toast(ok ? msg || "Copied!" : "Copy failed"); return ok; }
      );
    }
    const ok = fb(); toast(ok ? msg || "Copied!" : "Copy failed"); return Promise.resolve(ok);
  }

  function applyTheme(t) {
    const dark = t === "dark";
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    const b = el("themeToggle"); if (b) { b.textContent = dark ? "Light" : "Dark"; }
  }
  applyTheme(sGet(THEME_KEY) || (matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));

  let history = (function () { try { const a = JSON.parse(sGet(HISTORY_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (_e) { return []; } })();
  let favs = (function () { try { const a = JSON.parse(sGet(FAV_KEY) || "[]"); return Array.isArray(a) ? a : []; } catch (_e) { return []; } })();
  let lastConvOutput = null;
  let lastConvBinaryBuf = null;
  let lastConvLargeText = null;
  let lastConvIsPlaceholder = false;
  let convRunSeq = 0;

  function saveFavs() { sSet(FAV_KEY, JSON.stringify(favs)); renderFavStrip(); updateFavBtn(); }
  function renderFavStrip() {
    const strip = el("favStrip"); if (!strip) { return; }
    const list = el("favList"); list.innerHTML = "";
    const validFavs = favs.filter(function (m) { return Boolean(MODES[m]); });
    strip.hidden = validFavs.length === 0;
    validFavs.forEach(function (m) {
      const b = document.createElement("button"); b.type = "button"; b.className = "chip-btn";
      b.textContent = "★ " + MODES[m].label;
      b.addEventListener("click", function () { setMode(m, true); });
      list.appendChild(b);
    });
  }
  function updateFavBtn() {
    const b = el("favBtn"); if (!b) { return; }
    const saved = favs.includes(mode);
    b.classList.toggle("saved", saved);
    b.textContent = saved ? "★ Saved" : "☆ Save";
  }
  function addHistory(m, val) {
    if (!val || m === "password") { return; }
    history = [{ label: MODES[m].label, value: val }].concat(history.filter(function (i) { return i.value !== val; })).slice(0, 10);
    sSet(HISTORY_KEY, JSON.stringify(history));
    renderHistory();
  }

  function initialMode() {
    try { const q = new URLSearchParams(location.search).get("mode"); if (q && (q === "home" || MODES[q])) { return q; } } catch (_e) { /* ignore */ }
    const a = document.body.getAttribute("data-uuid-tool");
    return a && (a === "home" || MODES[a]) ? a : "home";
  }

  const root = el("appRoot");
  if (!root) { return; }

  let mode = initialMode();
  let lang = "js";
  let pwType = "pass";
  let rawIds = [];
  let lastPatch = "";

  root.innerHTML = [
    // HOME HUB
    '<div id="homeView" hidden>',
    '  <header class="hero">',
    '    <h1>What do you want to do?</h1>',
    '    <p class="hero-subtitle">Pick a tool below. Everything runs privately in your browser.</p>',
    '  </header>',
    '  <div class="home-search-wrap"><input type="search" id="homeSearch" class="home-search" placeholder="Search (e.g. password, json, csv, date, compare)..." aria-label="Search tools" autocomplete="off" /></div>',
    '  <div id="favStrip" class="fav-strip" hidden><p class="fav-strip-label">Your Favorites</p><div id="favList" class="preset-row"></div></div>',
    '  <div id="hubSearchResults" class="hub-results" hidden></div>',
    '  <div id="hubGrid" class="hub-grid"></div>',
    '</div>',

    // FOCUSED TOOL VIEW
    '<div id="toolView" hidden>',
    '  <div class="tool-top-bar"><button type="button" class="back-link" id="backHomeBtn">&larr; All tools</button><button type="button" class="fav-btn" id="favBtn">☆ Save</button></div>',
    '  <header class="hero"><h1 id="pageTitle"></h1><p class="hero-subtitle" id="pageSub"></p></header>',
    '  <div class="mode-tabs-wrap"><div class="mode-tabs" id="modeTabs" role="tablist"></div></div>',

    '  <section class="tool-card">',
    '    <p class="use-hint" id="useHint"></p>',
    '    <div id="alertBox" class="inline-alert" role="alert" hidden></div>',

    '    <div id="genHero" hidden>',
    '      <div class="input-row"><input type="text" class="text-input output-hero" id="genOut" readonly aria-label="Generated value" /><button type="button" class="btn btn-blue" id="genCopyBtn">Copy</button></div>',
    '      <textarea class="text-area output-area" id="genBulkOut" readonly style="margin-top:10px" hidden></textarea>',
    '      <div class="actions-bar">',
    '        <button type="button" class="btn btn-primary" id="genBtn">Make a new code</button>',
    '        <select id="genCount" class="select-input" style="width:128px;height:44px" aria-label="How many to make"><option value="1">Make 1</option><option value="5">Make 5</option><option value="10">Make 10</option><option value="25">Make 25</option><option value="100">Make 100</option></select>',
    '        <button type="button" class="btn btn-ghost" id="genDownloadBtn" hidden>Download</button>',
    '      </div>',
    '    </div>',

    '    <div id="namedArea" class="field-grid" hidden>',
    '      <div class="field-group"><label class="field-label" for="nameIn">Type any word, email, or link</label><input type="text" class="text-input plain" id="nameIn" placeholder="e.g. example.com" /></div>',
    '      <div class="input-row"><input type="text" class="text-input output-hero" id="namedOut" readonly /><button type="button" class="btn btn-blue" id="namedCopyBtn">Copy</button></div>',
    '      <div class="actions-bar" style="margin-top:2px"><button type="button" class="btn btn-primary" id="namedGenBtn">Make code from text</button></div>',
    '    </div>',

    '    <div id="fmtArea" class="field-grid" hidden>',
    '      <div><textarea class="text-area" id="fmtIn" placeholder="Paste or drop a .json / .sql file here..."></textarea><p class="drop-hint">Tip: drag and drop a file onto this box to load it.</p></div>',
    '      <div class="actions-bar" style="margin-top:0"><button type="button" class="btn btn-primary" id="fmtBtn">Format</button><button type="button" class="btn btn-ghost" id="fmtMinBtn">Put on 1 line</button><button type="button" class="btn btn-ghost" id="fmtCopyBtn">Copy result</button><button type="button" class="btn btn-ghost" id="fmtClearBtn">Clear</button></div>',
    '      <textarea class="text-area output-area" id="fmtOut" readonly placeholder="Clean result appears here..."></textarea>',
    '    </div>',

    '    <div id="csvArea" class="field-grid" hidden>',
    '      <div class="two-col">',
    '        <div class="field-group"><label class="field-label" for="csvFrom">From format</label><select id="csvFrom" class="select-input"><option value="csv">CSV (.csv)</option><option value="xlsx">Excel (.xlsx)</option><option value="tsv">TSV (.tsv)</option><option value="json">JSON (.json)</option><option value="jsonl">JSONL / NDJSON (.jsonl)</option><option value="parquet">Parquet (.parquet)</option><option value="xml">XML (.xml)</option><option value="yaml">YAML (.yaml)</option><option value="sql">SQL INSERT (.sql)</option><option value="markdown">Markdown Table (.md)</option><option value="html">HTML Table (.html)</option></select></div>',
    '        <div class="field-group"><label class="field-label" for="csvTo">To format</label><select id="csvTo" class="select-input"><option value="parquet" selected>Parquet (.parquet)</option><option value="xlsx">Excel (.xlsx)</option><option value="json">JSON (.json)</option><option value="csv">CSV (.csv)</option><option value="tsv">TSV (.tsv)</option><option value="jsonl">JSONL / NDJSON (.jsonl)</option><option value="xml">XML (.xml)</option><option value="yaml">YAML (.yaml)</option><option value="sql">SQL INSERT (.sql)</option><option value="markdown">Markdown Table (.md)</option><option value="html">HTML Table (.html)</option></select></div>',
    '      </div>',
    '      <div id="xlsxSheetWrap" class="field-group" hidden><label class="field-label" for="xlsxSheetSel">Excel sheet</label><select id="xlsxSheetSel" class="select-input"></select></div>',
    '      <div class="preset-row"><button type="button" class="chip-btn" id="csvSwapBtn">⇄ Swap formats</button><label class="chip-btn" style="cursor:pointer">Choose file<input type="file" id="csvFileIn" accept=".csv,.xlsx,.tsv,.json,.jsonl,.ndjson,.parquet,.xml,.yaml,.yml,.sql,.md,.html,.txt" hidden /></label><button type="button" class="chip-btn" id="csvSampleBtn">Try an example</button><button type="button" class="chip-btn" id="csvComplexBtn">Complex example</button></div>',
    '      <div><textarea class="text-area" id="csvIn" placeholder="Paste data here, or drop/choose a file (.csv, .xlsx, .parquet, .json, .xml, .yaml, .sql, .md, .html)..."></textarea><p class="drop-hint">Runs 100% locally — supports Excel (.xlsx), Snappy/GZIP/LZ4_RAW Parquet, nested JSON/YAML/XML, multi-INSERT SQL, and large files.</p></div>',
    '      <details class="options-drawer" style="margin-top:0;padding-top:10px">',
    '        <summary>More settings</summary>',
    '        <div class="options-content">',
    '          <div class="two-col">',
    '            <div class="field-group"><label class="field-label" for="csvNested">Nested data</label><select id="csvNested" class="select-input"><option value="auto" selected>Auto (keep original)</option><option value="flatten">Flatten (user.name)</option><option value="unflatten">Unflatten (dot keys → nested)</option></select></div>',
    '            <div class="field-group"><label class="field-label" for="csvDelim">CSV delimiter</label><select id="csvDelim" class="select-input"><option value="auto" selected>Auto-detect (, ; | tab)</option><option value=",">Comma (,)</option><option value=";">Semicolon (;)</option><option value="|">Pipe (|)</option><option value="\t">Tab</option></select></div>',
    '          </div>',
    '          <div class="two-col">',
    '            <div class="field-group"><label class="field-label" for="csvPqComp">Parquet output compression</label><select id="csvPqComp" class="select-input"><option value="uncompressed" selected>Uncompressed (widest support)</option><option value="snappy">Snappy (smaller file)</option></select></div>',
    '            <div class="field-group"><label class="field-label" for="csvSqlTbl">SQL table name</label><input type="text" id="csvSqlTbl" class="text-input" value="records" placeholder="records" /></div>',
    '          </div>',
    '          <div class="toggles-row">',
    '            <label class="toggle-chip"><input type="checkbox" id="csvInfer" checked /> Detect numbers, dates &amp; booleans</label>',
    '            <label class="toggle-chip"><input type="checkbox" id="csvNulls" checked /> Keep nulls distinct from empty text</label>',
    '            <label class="toggle-chip"><input type="checkbox" id="csvSqlDdl" /> Include CREATE TABLE (SQL)</label>',
    '          </div>',
    '        </div>',
    '      </details>',
    '      <div class="actions-bar" style="margin-top:0"><button type="button" class="btn btn-primary" id="csvRunBtn">Convert</button><button type="button" class="btn btn-ghost" id="csvCopyBtn">Copy result</button><button type="button" class="btn btn-ghost" id="csvDlBtn">Download</button><button type="button" class="btn btn-ghost" id="csvClearBtn">Clear</button></div>',
    '      <div id="csvStats" class="stats-row" hidden></div>',
    '      <details class="options-drawer" id="pqInspectBox" style="margin-top:0;padding-top:10px" hidden>',
    '        <summary>Inspect Parquet schema &amp; metadata</summary>',
    '        <div class="options-content">',
    '          <div id="pqInspectMeta" class="drop-hint" style="margin:0"></div>',
    '          <div class="csv-preview-wrap"><table class="csv-table" id="pqInspectTable"></table></div>',
    '        </div>',
    '      </details>',
    '      <textarea class="text-area output-area" id="csvOut" readonly></textarea>',
    '      <div id="csvPreviewNote" class="drop-hint" hidden></div>',
    '      <div id="csvTableWrap" class="csv-preview-wrap" hidden><table class="csv-table" id="csvTable"></table></div>',
    '    </div>',

    '    <div id="cleanArea" class="field-grid" hidden>',
    '      <div><textarea class="text-area" id="cleanIn" placeholder="Paste or drop any .txt file here..."></textarea><p class="drop-hint">Tip: drop a .txt file right onto the box.</p></div>',
    '      <div id="cleanStats" class="stats-row"></div>',
    '      <div class="preset-row">',
    '        <button type="button" class="chip-btn" data-clean="upper">UPPERCASE</button>',
    '        <button type="button" class="chip-btn" data-clean="lower">lowercase</button>',
    '        <button type="button" class="chip-btn" data-clean="title">Title Case</button>',
    '        <button type="button" class="chip-btn" data-clean="trim_spaces">Clean spaces</button>',
    '        <button type="button" class="chip-btn" data-clean="remove_blank">Remove blank lines</button>',
    '        <button type="button" class="chip-btn" data-clean="sort_az">Sort A→Z</button>',
    '        <button type="button" class="chip-btn" data-clean="dedup_lines">Remove duplicate lines</button>',
    '      </div>',
    '      <div class="actions-bar" style="margin-top:2px"><button type="button" class="btn btn-primary" id="cleanCopyBtn">Copy text</button><button type="button" class="btn btn-ghost" id="cleanClearBtn">Clear</button></div>',
    '    </div>',

    '    <div id="dateArea" class="field-grid" hidden>',
    '      <div class="input-row"><input type="text" class="text-input" id="dateIn" placeholder="e.g. 1798642594 or 2026-12-30" /><button type="button" class="btn btn-primary" id="dateNowBtn">Use right now</button></div>',
    '      <div id="dateKv" class="kv-grid" hidden></div>',
    '      <div style="border-top:1px solid var(--border);padding-top:14px;margin-top:4px">',
    '        <div class="field-label" style="margin-bottom:8px">Count days between two dates</div>',
    '        <div class="two-col">',
    '          <div class="field-group"><label class="field-label" for="dateA">Start date</label><input type="date" class="text-input plain" id="dateA" /></div>',
    '          <div class="field-group"><label class="field-label" for="dateB">End date</label><input type="date" class="text-input plain" id="dateB" /></div>',
    '        </div>',
    '        <div id="dateDiffStats" class="stats-row" style="margin-top:12px" hidden></div>',
    '      </div>',
    '    </div>',

    '    <div id="ioArea" class="field-grid" hidden>',
    '      <div class="input-row" id="ioSingleRow"><input type="text" class="text-input" id="ioIn" placeholder="Paste a code here..." /><button type="button" class="btn btn-primary" id="ioBtn">Check</button></div>',
    '      <div id="ioMultiWrap" hidden><textarea class="text-area" id="ioAreaIn" placeholder="Paste here..."></textarea><div class="actions-bar" style="margin-top:10px"><button type="button" class="btn btn-primary" id="ioAreaBtn">Run</button><button type="button" class="btn btn-ghost" id="ioSampleBtn">Try an example</button><button type="button" class="btn btn-ghost" id="ioClearBtn">Clear</button></div></div>',
    '      <div id="ioStats" class="stats-row" hidden></div>',
    '      <div id="ioKvGrid" class="kv-grid" hidden></div>',
    '      <textarea class="text-area output-area" id="ioTextOut" readonly hidden></textarea>',
    '      <div id="jwtOut" hidden><div class="two-col"><div><div class="field-label" style="margin-bottom:6px">Token Type (Header)</div><div class="snippet-box"><pre class="snippet-code" id="jwtHead"></pre></div></div><div><div class="field-label" style="margin-bottom:6px">Token Data (Payload)</div><div class="snippet-box"><pre class="snippet-code" id="jwtBody"></pre></div></div></div><div id="jwtClaims" class="kv-grid"></div><p class="warning-note">Read locally only — this does not check whether the signature is genuine.</p></div>',
    '    </div>',

    '    <div id="cmpArea" class="field-grid" hidden>',
    '      <div class="two-col">',
    '        <div class="field-group"><label class="field-label" for="cmpL">First (Old)</label><textarea class="text-area" id="cmpL" spellcheck="false"></textarea></div>',
    '        <div class="field-group"><label class="field-label" for="cmpR">Second (New)</label><textarea class="text-area" id="cmpR" spellcheck="false"></textarea></div>',
    '      </div>',
    '      <div class="actions-bar" style="margin-top:0"><button type="button" class="btn btn-primary" id="cmpBtn">Compare</button><button type="button" class="btn btn-ghost" id="cmpSwapBtn">Swap sides</button><button type="button" class="btn btn-ghost" id="cmpCopyBtn">Copy changes</button></div>',
    '      <div id="cmpStats" class="stats-row" hidden></div>',
    '      <div id="cmpSem" class="sem-list" hidden></div>',
    '      <div id="cmpViewer" class="diff-viewer" hidden></div>',
    '    </div>',

    '    <details class="options-drawer" id="optDrawer">',
    '      <summary>More settings</summary>',
    '      <div class="options-content">',
    '        <div class="toggles-row" id="optGenFlags">',
    '          <label class="toggle-chip" id="lUpper"><input type="checkbox" id="oUpper" /> CAPITAL letters</label>',
    '          <label class="toggle-chip" id="lHyph"><input type="checkbox" id="oHyph" checked /> Keep dashes (-)</label>',
    '          <label class="toggle-chip" id="lBrace"><input type="checkbox" id="oBrace" /> Add { }</label>',
    '          <label class="toggle-chip" id="lQuote"><input type="checkbox" id="oQuote" /> Add quotes</label>',
    '          <label class="toggle-chip" id="lUrn"><input type="checkbox" id="oUrn" /> Add urn:uuid:</label>',
    '          <label class="toggle-chip"><input type="checkbox" id="oAuto" /> Copy automatically</label>',
    '          <select id="oBulkFmt" class="select-input" style="width:160px;height:38px;line-height:36px"><option value="newline">One per line (.txt)</option><option value="comma">Comma list (.txt)</option><option value="csv">Spreadsheet (.csv)</option><option value="json">JSON list (.json)</option><option value="sql">SQL INSERT (.sql)</option></select>',
    '        </div>',
    '        <div id="optNamed" class="field-group" hidden><div class="field-label-row"><label class="field-label" for="nsIn">Group / Namespace Code</label><div class="preset-row"><button type="button" class="chip-btn" data-ns="DNS">DNS</button><button type="button" class="chip-btn" data-ns="URL">URL</button><button type="button" class="chip-btn" id="nsRandBtn">Random</button></div></div><input type="text" class="text-input" id="nsIn" /></div>',
    '        <div id="optNano" class="two-col" hidden><div class="field-group"><label class="field-label" for="nLen">Length (4–128)</label><input type="number" class="text-input plain" id="nLen" min="4" max="128" value="21" /></div><div class="field-group"><label class="field-label" for="nPreset">Allowed characters</label><select class="select-input" id="nPreset"><option value="url">Letters, digits, _ -</option><option value="alnum">Letters &amp; digits</option><option value="clean">No confusing letters</option><option value="hex">0–9 and a–f</option><option value="digits">Numbers only</option></select></div></div>',
    '        <div id="optSf" class="two-col" hidden><div class="field-group"><label class="field-label" for="sfEpoch">Start date (epoch)</label><select class="select-input" id="sfEpoch"><option value="discord">Discord (2015)</option><option value="twitter">Twitter (2010)</option><option value="unix2020">2020-01-01</option></select></div><div class="field-group"><label class="field-label" for="sfWorker">Server number (0–31)</label><input type="number" class="text-input plain" id="sfWorker" min="0" max="31" value="1" /></div></div>',
    '        <div id="optApi" class="two-col" hidden><div class="field-group"><label class="field-label" for="aFmt">Style</label><select class="select-input" id="aFmt"><option value="base64url">URL-safe text</option><option value="hex">Hex (0–9, a–f)</option><option value="alnum">Letters &amp; numbers</option></select></div><div class="field-group"><label class="field-label" for="aPref">Starting label (prefix)</label><input type="text" class="text-input" id="aPref" value="sk_live_" /></div></div>',
    '        <div id="optPw" class="field-grid" style="margin-bottom:0" hidden>',
    '          <div class="preset-row"><button type="button" class="chip-btn active" id="pwTabP">Random Password</button><button type="button" class="chip-btn" id="pwTabW">Word Passphrase</button></div>',
    '          <div class="toggles-row" id="pwPBox"><label class="field-hint">Length <input type="number" id="pwLen" class="text-input plain" style="width:74px;height:36px" min="8" max="128" value="18" /></label><label class="toggle-chip"><input type="checkbox" id="pwSym" checked /> Include symbols</label><label class="toggle-chip"><input type="checkbox" id="pwAmb" /> Skip 0/O/1/l/I</label></div>',
    '          <div class="toggles-row" id="pwWBox" hidden><label class="field-hint">Words <input type="number" id="ppLen" class="text-input plain" style="width:70px;height:36px" min="3" max="10" value="4" /></label><label class="toggle-chip"><input type="checkbox" id="ppNum" checked /> Add a number</label></div>',
    '          <div><span class="field-hint" id="pwStat"></span><div class="strength-meter"><div class="strength-fill" id="pwFill" style="width:0%"></div></div></div>',
    '        </div>',
    '        <div id="optFmt" class="toggles-row" hidden><select id="fIndent" class="select-input" style="width:130px;height:38px;line-height:36px"><option value="2">2 spaces</option><option value="4">4 spaces</option><option value="tab">Tab</option></select><label class="toggle-chip" id="fSortWrap"><input type="checkbox" id="fSort" /> Sort keys A→Z</label><select id="fSqlCase" class="select-input" style="width:155px;height:38px;line-height:36px" hidden><option value="upper">UPPERCASE words</option><option value="lower">lowercase words</option><option value="preserve">Keep original case</option></select><button type="button" class="chip-btn" id="fSampleBtn">Try an example</button><button type="button" class="chip-btn" id="fDlBtn">Download file</button></div>',
    '        <div id="optCmp" class="toggles-row" hidden><select id="cView" class="select-input" style="width:145px;height:38px;line-height:36px"><option value="split">Side by side</option><option value="unified">One list</option></select><label class="toggle-chip" id="lCNorm"><input type="checkbox" id="cNorm" checked /> Clean formatting first</label><label class="toggle-chip" id="lCComm"><input type="checkbox" id="cComm" checked /> Ignore comments</label><label class="toggle-chip" id="lCArr"><input type="checkbox" id="cArr" /> Ignore list order</label><label class="toggle-chip"><input type="checkbox" id="cCase" /> Ignore CAPITALs</label><button type="button" class="chip-btn" id="cFmtBothBtn">Tidy both sides</button><button type="button" class="chip-btn" id="cSampleBtn">Try an example</button></div>',
    '        <div id="optIo" class="toggles-row" hidden><select id="convHint" class="select-input" style="width:165px;height:38px;line-height:36px" hidden><option value="auto">Detect automatically</option><option value="uuid">UUID / Hex / URN</option><option value="base64">Base64 / URL</option><option value="base58">Base58</option><option value="decimal">Number (decimal)</option></select><select id="dedupSort" class="select-input" style="width:185px;height:38px;line-height:36px" hidden><option value="original">Keep original order</option><option value="chrono_asc">Oldest → Newest</option><option value="chrono_desc">Newest → Oldest</option><option value="asc">A → Z</option></select><label class="toggle-chip" id="lHashUp" hidden><input type="checkbox" id="hUp" /> CAPITAL letters</label><div class="preset-row" id="ioSamples"><button type="button" class="chip-btn" data-s="v4">Try random UUID</button><button type="button" class="chip-btn" data-s="v1">Try time UUID</button><button type="button" class="chip-btn" data-s="ulid">Try ULID</button><button type="button" class="chip-btn" data-s="oid">Try ObjectID</button></div></div>',
    '      </div>',
    '    </details>',
    '  </section>',

    '  <details class="accordion" id="accDetails"><summary>How this code is built</summary><div class="accordion-body"><div class="anatomy-segments" id="detSegs"></div><p class="field-hint" id="detInfo" style="margin:6px 0 0;text-align:center"></p><figure class="diagram-wrapper" id="v1Diag" hidden><svg class="uuid-diagram" viewBox="0 0 916 327" role="img" aria-label="Time-based UUID diagram"><defs><pattern id="mg" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#f7f7df"/><rect width="6" height="6" fill="#ececd0"/><rect x="6" y="6" width="6" height="6" fill="#ececd0"/></pattern><marker id="ah" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#7c98b6"/></marker></defs><g transform="translate(29,108)"><rect width="114" height="94" fill="url(#mg)"/><rect x="8" y="21" width="98" height="58" rx="4" fill="#3a3d40"/><rect x="13" y="26" width="88" height="48" rx="2" fill="#89c93c"/><rect x="48" y="79" width="18" height="7" fill="#4f5458"/><rect x="33" y="85" width="48" height="5" rx="2" fill="#333638"/></g><text x="86" y="232" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="22" fill="#222">Same computer</text><g stroke="#7c98b6" stroke-width="1.4" marker-end="url(#ah)"><line x1="145" y1="154" x2="360" y2="54"/><line x1="145" y1="154" x2="360" y2="127"/><line x1="145" y1="154" x2="360" y2="199"/><line x1="145" y1="154" x2="360" y2="270"/></g><g font-family="Segoe UI,Arial,sans-serif" font-size="25.5" fill="#1d1d1d"><rect x="364" y="30" width="496" height="48" fill="#fff" stroke="#8b96a3"/><rect class="uuid-highlight-rect" data-for="d1" x="481" y="40" width="366" height="29" fill="#fff82e"/><text id="d1" x="373" y="63">7dc0a235-7097-11ed-ac52-f98b3386ade8</text><rect x="364" y="102" width="496" height="48" fill="#fff" stroke="#8b96a3"/><rect class="uuid-highlight-rect" data-for="d2" x="476" y="112" width="366" height="29" fill="#fff82e"/><text id="d2" x="373" y="135">8240fa36-7097-11ed-ac52-f98b3386ade8</text><rect x="364" y="174" width="496" height="48" fill="#fff" stroke="#8b96a3"/><rect class="uuid-highlight-rect" data-for="d3" x="476" y="184" width="366" height="29" fill="#fff82e"/><text id="d3" x="373" y="207">8240fa36-7097-11ed-ac52-f98b3386ade8</text><rect x="364" y="246" width="496" height="48" fill="#fff" stroke="#8b96a3"/><rect class="uuid-highlight-rect" data-for="d4" x="478" y="256" width="366" height="29" fill="#fff82e"/><text id="d4" x="373" y="279">87def738-7097-11ed-ac52-f98b3386ade8</text></g></svg></figure></div></details>',
    '  <details class="accordion" id="accSnip"><summary>Code examples for developers</summary><div class="accordion-body"><div class="snippet-tabs" id="snipTabs"></div><div class="snippet-box"><pre class="snippet-code" id="snipCode"></pre></div><div style="margin-top:10px;text-align:right"><button type="button" class="btn btn-ghost btn-sm" id="snipCopyBtn">Copy example</button></div></div></details>',
    '  <details class="accordion" id="accHist"><summary>Recently created</summary><div class="accordion-body"><ul class="history-list" id="histList"></ul><p class="field-hint" id="histEmpty" style="margin:0">Nothing created yet.</p><div style="margin-top:10px;text-align:right"><button type="button" class="btn btn-ghost btn-sm" id="histClearBtn" hidden>Clear list</button></div></div></details>',
    '</div>',

    '<div id="cmdModal" class="cmd-backdrop" hidden>',
    '  <div class="cmd-dialog" role="dialog" aria-modal="true" aria-label="Jump to tool">',
    '    <input type="search" id="cmdInput" class="cmd-input" placeholder="Type a tool name (e.g. json, csv, date, password)..." autocomplete="off" />',
    '    <div id="cmdList" class="cmd-list"></div>',
    '  </div>',
    '</div>'
  ].join("\n");

  el("nsIn").value = U.NAMESPACES.DNS;

  // Build Home Cards
  const hubGrid = el("hubGrid");
  HUB_CARDS.forEach(function (card) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "hub-card";
    b.innerHTML = '<span class="hub-icon"></span><h2 class="hub-title"></h2><p class="hub-desc"></p><span class="hub-meta"></span>';
    b.children[0].textContent = card.icon;
    b.children[1].textContent = card.title;
    b.children[2].textContent = card.desc;
    b.children[3].textContent = card.meta + " →";
    b.addEventListener("click", function () { setMode(card.mode, true); });
    hubGrid.appendChild(b);
  });

  // Home live search
  el("homeSearch").addEventListener("input", function () {
    const q = el("homeSearch").value.trim().toLowerCase();
    const res = el("hubSearchResults");
    if (!q) { res.hidden = true; hubGrid.hidden = false; return; }
    res.innerHTML = "";
    const hits = Object.keys(MODES).filter(function (k) {
      const m = MODES[k];
      return (m.title + " " + m.label + " " + m.sub + " " + m.keywords).toLowerCase().includes(q);
    });
    hubGrid.hidden = true;
    res.hidden = false;
    if (!hits.length) {
      res.innerHTML = '<p class="field-hint" style="grid-column:1/-1;text-align:center">No tools match "' + q.replace(/[<>&"]/g, "") + '". Try "password", "json", "sql", "compare", or "uuid".</p>';
      return;
    }
    hits.forEach(function (k) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "hub-mini-card";
      b.innerHTML = '<strong></strong><span></span>';
      b.children[0].textContent = MODES[k].title;
      b.children[1].textContent = MODES[k].sub;
      b.addEventListener("click", function () { setMode(k, true); });
      res.appendChild(b);
    });
  });

  function alertMsg(kind, text) {
    const b = el("alertBox");
    if (!text) { b.hidden = true; b.textContent = ""; return; }
    b.hidden = false; b.className = "inline-alert " + kind; b.textContent = text;
  }

  function renderTabs() {
    const cat = MODE_CAT[mode];
    document.querySelectorAll("[data-go-home]").forEach(function (a) { a.classList.toggle("active", mode === "home" && a.tagName === "A" && !a.classList.contains("brand-link")); });
    document.querySelectorAll("[data-cat-link]").forEach(function (a) { a.classList.toggle("active", mode !== "home" && a.dataset.catLink === cat); });
    const wrap = el("modeTabs"); wrap.innerHTML = "";
    if (!cat) { return; }
    CATS[cat].modes.forEach(function (m) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "mode-tab" + (m === mode ? " active" : "");
      b.textContent = MODES[m].label;
      b.addEventListener("click", function () { setMode(m, true); });
      wrap.appendChild(b);
    });
  }

  function renderSnippets() {
    const data = SNIPPETS[mode];
    el("accSnip").hidden = !data;
    if (!data) { return; }
    const tabs = el("snipTabs"); tabs.innerHTML = "";
    [["js", "JavaScript"], ["py", "Python"], ["java", "Java"], ["go", "Go"], ["sql", "SQL"]].forEach(function (p) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip-btn" + (lang === p[0] ? " active" : "");
      b.textContent = p[1];
      b.addEventListener("click", function () { lang = p[0]; renderSnippets(); });
      tabs.appendChild(b);
    });
    el("snipCode").textContent = data[lang] || data.js;
  }

  function renderHistory() {
    const list = el("histList"); list.innerHTML = "";
    el("histEmpty").hidden = history.length > 0;
    el("histClearBtn").hidden = history.length === 0;
    history.forEach(function (item) {
      const li = document.createElement("li"); li.className = "history-item";
      li.innerHTML = '<div class="history-left"><span class="history-badge"></span><span class="history-value"></span></div><button type="button" class="btn btn-ghost btn-sm">Copy</button>';
      li.querySelector(".history-badge").textContent = item.label;
      li.querySelector(".history-value").textContent = item.value;
      li.querySelector("button").addEventListener("click", function () { copy(item.value); });
      list.appendChild(li);
    });
  }

  function renderSegments(segs, info) {
    const wrap = el("detSegs"); wrap.innerHTML = "";
    segs.forEach(function (s) {
      const d = document.createElement("div"); d.className = "anatomy-seg seg-" + s.role;
      d.innerHTML = '<span class="seg-val"></span><span class="seg-lbl"></span>';
      d.children[0].textContent = s.value; d.children[1].textContent = s.label;
      wrap.appendChild(d);
    });
    el("detInfo").textContent = info;
  }

  function renderKv(container, items) {
    container.hidden = false; container.innerHTML = "";
    items.forEach(function (it) {
      const c = document.createElement("div"); c.className = "kv-card" + (it.wide ? " wide" : "");
      c.innerHTML = '<div class="kv-meta"><div class="kv-label"></div><div class="kv-val"></div></div><button type="button" class="btn btn-ghost btn-sm">Copy</button>';
      c.querySelector(".kv-label").textContent = it.label;
      c.querySelector(".kv-val").textContent = it.value;
      c.querySelector("button").addEventListener("click", function () { copy(it.value, "Copied!"); });
      container.appendChild(c);
    });
  }

  function renderStats(container, pairs) {
    container.hidden = false;
    container.innerHTML = pairs.map(function (p) { return '<div class="stat-card"><div class="stat-label">' + p[0] + '</div><div class="stat-val">' + p[1] + '</div></div>'; }).join("");
  }

  function alignDiag() {
    document.querySelectorAll(".uuid-highlight-rect[data-for]").forEach(function (r) {
      const t = el(r.getAttribute("data-for"));
      if (!t || !t.getSubStringLength) { return; }
      try {
        const x = parseFloat(t.getAttribute("x") || "0");
        r.setAttribute("x", (x + t.getSubStringLength(0, 8) - 1).toFixed(2));
        r.setAttribute("width", (t.getSubStringLength(8, 28) + 2).toFixed(2));
      } catch (_e) { /* keep fallback */ }
    });
  }

  function isUuid(m) { return ["v1", "v3", "v4", "v5", "v7"].includes(m); }

  function formatId(raw) {
    if (isUuid(mode)) { return U.formatUuid(raw, { uppercase: el("oUpper").checked, hyphens: el("oHyph").checked, braces: el("oBrace").checked, quotes: el("oQuote").checked, urn: el("oUrn").checked }); }
    let out = raw;
    if (["ulid", "objectid"].includes(mode) && el("oUpper").checked) { out = out.toUpperCase(); }
    if (el("oQuote").checked) { out = '"' + out + '"'; }
    return out;
  }

  function formatBulk(arr) {
    const f = el("oBulkFmt").value;
    if (f === "comma") { return arr.join(", "); }
    if (f === "csv") { return "code\n" + arr.map(function (x) { return '"' + x.replace(/"/g, '""') + '"'; }).join("\n"); }
    if (f === "json") { return JSON.stringify(arr, null, 2); }
    if (f === "sql") { return "INSERT INTO items (id) VALUES\n" + arr.map(function (x) { return "  ('" + x.replace(/'/g, "''") + "')"; }).join(",\n") + ";"; }
    return arr.join("\n");
  }

  function showGenOutput(record) {
    const out = rawIds.map(formatId);
    const bulk = el("genBulkOut"), hero = el("genOut"), dl = el("genDownloadBtn");
    if (out.length === 1) {
      hero.value = out[0]; bulk.hidden = true; dl.hidden = true;
      if (isUuid(mode)) { const d = U.parseUuidDetails(rawIds[0]); if (d.valid) { renderSegments(d.segments, d.versionLabel + (d.timestampIso ? " · Created " + d.timestampIso : "")); } }
      else if (mode === "ulid") { const u = U.parseUlid(rawIds[0]); if (u.valid) { renderSegments(u.segments, "Created " + u.timestampIso); } }
      else if (mode === "objectid") { const o = U.parseObjectId(rawIds[0]); if (o.valid) { renderSegments(o.segments, "Created " + o.timestampIso); } }
      else if (mode === "snowflake") { const sf = D.parseSnowflake(rawIds[0], D.SNOWFLAKE_EPOCHS[el("sfEpoch").value].ms); if (sf.valid) { renderSegments(sf.segments, "Created " + sf.timestampIso); } }
      else { el("detSegs").innerHTML = ""; el("detInfo").textContent = MODES[mode].hint; }
      if (record) { addHistory(mode, out[0]); if (el("oAuto").checked) { copy(out[0], "Copied!"); } }
    } else {
      hero.value = out[0]; bulk.hidden = false; bulk.value = formatBulk(out); dl.hidden = false;
      if (record) { addHistory(mode, out[0]); if (el("oAuto").checked) { copy(bulk.value, "Copied all!"); } }
    }
  }

  function runGen(record) {
    alertMsg(null, "");
    const count = Number(el("genCount").value) || 1;
    if (mode === "v1") { rawIds = Array.from({ length: count }, U.generateUuidV1); }
    else if (mode === "v4") { rawIds = Array.from({ length: count }, U.generateUuidV4); }
    else if (mode === "v7") { rawIds = Array.from({ length: count }, U.generateUuidV7); }
    else if (mode === "ulid") { rawIds = Array.from({ length: count }, U.generateUlid); }
    else if (mode === "objectid") { rawIds = Array.from({ length: count }, U.generateObjectId); }
    else if (mode === "nanoid") {
      const a = U.NANOID_ALPHABETS[el("nPreset").value].value;
      rawIds = Array.from({ length: count }, function () { return U.generateNanoid(el("nLen").value, a); });
    } else if (mode === "snowflake") {
      const ep = D.SNOWFLAKE_EPOCHS[el("sfEpoch").value].ms;
      rawIds = Array.from({ length: count }, function () { return D.generateSnowflake(ep, 1, el("sfWorker").value); });
    } else if (mode === "apikey") {
      rawIds = Array.from({ length: count }, function () { return D.generateApiKey(32, el("aFmt").value, el("aPref").value); });
    } else if (mode === "password") {
      let last = null;
      rawIds = Array.from({ length: count }, function () {
        last = pwType === "word"
          ? D.generatePassphrase({ words: el("ppLen").value, separator: "-", capitalize: true, addNumber: el("ppNum").checked })
          : D.generatePassword({ length: el("pwLen").value, upper: true, lower: true, digits: true, symbols: el("pwSym").checked, avoidAmbiguous: el("pwAmb").checked });
        return last.value;
      });
      if (last) {
        el("pwStat").textContent = "Strength: " + last.strength.label;
        const f = el("pwFill"); f.style.width = Math.min(100, last.entropyBits) + "%";
        f.style.backgroundColor = last.strength.level <= 2 ? "#d97706" : "#16a34a";
      }
    }
    showGenOutput(record);
  }

  function runNamed(record) {
    const ns = el("nsIn").value.trim(), name = el("nameIn").value;
    if (!U.normalizeUuidInput(ns)) { alertMsg("error", "Open \"More settings\" and enter a valid group/namespace code."); return; }
    if (!name) { alertMsg("error", "Type a word, email, or link above."); el("namedOut").value = ""; return; }
    alertMsg(null, "");
    const val = mode === "v3" ? U.generateUuidV3(ns, name) : U.generateUuidV5(ns, name);
    rawIds = [val]; el("namedOut").value = formatId(val);
    const d = U.parseUuidDetails(val); if (d.valid) { renderSegments(d.segments, d.versionLabel); }
    if (record) { addHistory(mode, el("namedOut").value); }
  }

  function runFmt(minify) {
    const src = el("fmtIn").value;
    if (!src.trim()) { el("fmtOut").value = ""; alertMsg(null, ""); return; }
    if (mode === "jsonfmt") {
      const r = T.formatJson(src, { indent: el("fIndent").value, sortKeys: el("fSort").checked, minify: Boolean(minify) });
      if (!r.valid) { alertMsg("error", r.error); el("fmtOut").value = ""; return; }
      alertMsg("success", "Valid JSON — looks good!");
      el("fmtOut").value = r.output;
    } else {
      const out = T.formatSql(src, { indent: el("fIndent").value, keywordCase: el("fSqlCase").value, minify: Boolean(minify) });
      alertMsg("success", minify ? "Cleaned onto one line." : "SQL formatted cleanly.");
      el("fmtOut").value = out;
    }
  }

  function runIo() {
    el("ioStats").hidden = true; el("ioKvGrid").hidden = true; el("ioTextOut").hidden = true; el("jwtOut").hidden = true;
    alertMsg(null, "");
    if (mode === "convert") {
      const raw = el("ioIn").value.trim(); if (!raw) { return; }
      const r = U.convertUuidFormats(raw, el("convHint").value);
      if (!r.valid) { alertMsg("error", r.error); return; }
      alertMsg("success", "Found: " + r.sourceFormat);
      renderKv(el("ioKvGrid"), r.formats);
    } else if (mode === "validate" || mode === "version") {
      const raw = el("ioIn").value.trim(); if (!raw) { return; }
      const u = U.parseUuidDetails(raw);
      if (u.valid) {
        alertMsg("success", mode === "validate" ? "Yes, this is a valid UUID (Version " + u.version + ")." : "This is UUID Version " + u.version + ".");
        const rows = [{ label: "Standard Form", value: u.canonical, wide: true }, { label: "Type / Version", value: u.versionLabel }];
        if (u.timestampIso) { rows.push({ label: "Created (UTC)", value: u.timestampIso }); }
        renderKv(el("ioKvGrid"), rows); renderSegments(u.segments, u.versionLabel); return;
      }
      const ul = U.parseUlid(raw);
      if (ul.valid) { alertMsg("success", "Yes, this is a valid ULID."); renderKv(el("ioKvGrid"), [{ label: "ULID", value: ul.canonical, wide: true }, { label: "Created (UTC)", value: ul.timestampIso }]); renderSegments(ul.segments, "ULID"); return; }
      const oi = U.parseObjectId(raw);
      if (oi.valid) { alertMsg("success", "Yes, this is a valid MongoDB ObjectID."); renderKv(el("ioKvGrid"), [{ label: "ObjectID", value: oi.canonical, wide: true }, { label: "Created (UTC)", value: oi.timestampIso }]); renderSegments(oi.segments, "ObjectID"); return; }
      alertMsg("error", "This does not look like a valid UUID, ULID, or ObjectID.");
    } else if (mode === "dedup") {
      const raw = el("ioAreaIn").value; if (!raw.trim()) { return; }
      const r = D.analyzeIdList(raw, el("dedupSort").value);
      renderStats(el("ioStats"), [["Total", r.total], ["Kept", r.unique], ["Duplicates removed", r.duplicates]]);
      el("ioTextOut").hidden = false; el("ioTextOut").value = r.outputText;
      alertMsg("success", "Removed " + r.duplicates + " duplicate item(s).");
    } else if (mode === "hash") {
      const h = D.computeHashes(el("ioAreaIn").value);
      const f = function (v) { return el("hUp").checked ? v.toUpperCase() : v; };
      renderKv(el("ioKvGrid"), [{ label: "MD5 (older)", value: f(h.md5), wide: true }, { label: "SHA-1 (older)", value: f(h.sha1), wide: true }, { label: "SHA-256 (recommended)", value: f(h.sha256), wide: true }, { label: "SHA-512", value: f(h.sha512), wide: true }]);
    } else if (mode === "jwt") {
      const raw = el("ioAreaIn").value.trim(); if (!raw) { return; }
      const r = D.decodeJwt(raw);
      if (!r.valid) { alertMsg("error", r.error); return; }
      alertMsg(r.status.expired ? "error" : "success", r.status.label);
      el("jwtOut").hidden = false;
      el("jwtHead").textContent = JSON.stringify(r.header, null, 2);
      el("jwtBody").textContent = JSON.stringify(r.payload, null, 2);
      if (r.claims.length) { renderKv(el("jwtClaims"), r.claims.map(function (c) { return { label: c.label, value: c.value, wide: true }; })); }
      else { el("jwtClaims").hidden = true; }
    }
  }

  function appendParts(td, parts, cls) {
    parts.forEach(function (p) {
      if (p.changed) { const m = document.createElement("mark"); m.className = cls; m.textContent = p.text; td.appendChild(m); }
      else { td.appendChild(document.createTextNode(p.text)); }
    });
  }

  function runCompare() {
    const a = el("cmpL").value, b = el("cmpR").value;
    const stats = el("cmpStats"), sem = el("cmpSem"), view = el("cmpViewer");
    if (!a.trim() && !b.trim()) { stats.hidden = true; sem.hidden = true; view.hidden = true; alertMsg(null, ""); return; }
    let ops = [];
    if (mode === "jsoncmp") {
      const r = T.diffJsonSemantic(a, b, { ignoreArrayOrder: el("cArr").checked });
      if (!r.valid) { alertMsg("error", r.error); stats.hidden = true; sem.hidden = true; view.hidden = true; return; }
      renderStats(stats, [["Added", r.summary.added], ["Removed", r.summary.removed], ["Changed", r.summary.changed]]);
      sem.hidden = false; sem.innerHTML = "";
      r.changes.forEach(function (c) {
        const d = document.createElement("div"); d.className = "sem-item";
        d.innerHTML = '<span class="sem-badge ' + c.type + '">' + c.type + '</span><strong></strong><span></span>';
        d.children[1].textContent = c.path;
        d.children[2].textContent = c.type === "added" ? "+ " + T.formatCompactVal(c.after) : c.type === "removed" ? "− " + T.formatCompactVal(c.before) : T.formatCompactVal(c.before) + " → " + T.formatCompactVal(c.after);
        sem.appendChild(d);
      });
      const ld = T.diffLines(r.leftFormatted, r.rightFormatted, { ignoreCase: el("cCase").checked });
      ops = ld.ops; lastPatch = ld.patchText;
      alertMsg("success", r.changes.length ? "Found " + r.changes.length + " change(s)." : "Both match completely!");
    } else {
      sem.hidden = true;
      const d = mode === "sqlcmp"
        ? T.diffSql(a, b, { normalize: el("cNorm").checked, ignoreComments: el("cComm").checked, ignoreCase: el("cCase").checked })
        : T.diffLines(a, b, { ignoreCase: el("cCase").checked });
      ops = d.ops; lastPatch = d.patchText;
      renderStats(stats, [["Added lines", d.summary.added], ["Removed lines", d.summary.removed], ["Same lines", d.summary.same]]);
      alertMsg("success", d.summary.added || d.summary.removed ? "Highlighted " + (d.summary.added + d.summary.removed) + " changed line(s)." : "Both match completely!");
    }

    view.hidden = false; view.innerHTML = "";
    const tb = document.createElement("tbody");
    if (el("cView").value === "unified") {
      ops.forEach(function (o) {
        const tr = document.createElement("tr");
        if (o.type === "added") { tr.className = "diff-row-add"; }
        if (o.type === "removed") { tr.className = "diff-row-del"; }
        tr.innerHTML = '<td class="diff-ln"></td><td class="diff-ln"></td><td class="diff-sign"></td><td></td>';
        tr.children[0].textContent = o.leftLine || ""; tr.children[1].textContent = o.rightLine || "";
        tr.children[2].textContent = o.type === "added" ? "+" : o.type === "removed" ? "−" : " ";
        tr.children[3].textContent = o.type === "added" ? o.rightText : o.leftText;
        tb.appendChild(tr);
      });
    } else {
      for (let i = 0; i < ops.length; i += 1) {
        const o = ops[i], tr = document.createElement("tr");
        if (o.type === "same") {
          tr.innerHTML = '<td class="diff-ln"></td><td class="diff-split"></td><td class="diff-ln"></td><td></td>';
          tr.children[0].textContent = o.leftLine; tr.children[1].textContent = o.leftText; tr.children[2].textContent = o.rightLine; tr.children[3].textContent = o.rightText;
        } else if (o.type === "removed" && ops[i + 1] && ops[i + 1].type === "added") {
          const n = ops[i + 1], w = T.diffWords(o.leftText, n.rightText);
          tr.innerHTML = '<td class="diff-ln"></td><td class="diff-split diff-cell-del"></td><td class="diff-ln"></td><td class="diff-cell-add"></td>';
          tr.children[0].textContent = o.leftLine; appendParts(tr.children[1], w.leftParts, "diff-word-del");
          tr.children[2].textContent = n.rightLine; appendParts(tr.children[3], w.rightParts, "diff-word-add");
          i += 1;
        } else if (o.type === "removed") {
          tr.innerHTML = '<td class="diff-ln"></td><td class="diff-split diff-cell-del"></td><td class="diff-ln"></td><td class="diff-cell-empty"></td>';
          tr.children[0].textContent = o.leftLine; tr.children[1].textContent = o.leftText;
        } else {
          tr.innerHTML = '<td class="diff-ln"></td><td class="diff-split diff-cell-empty"></td><td class="diff-ln"></td><td class="diff-cell-add"></td>';
          tr.children[2].textContent = o.rightLine; tr.children[3].textContent = o.rightText;
        }
        tb.appendChild(tr);
      }
    }
    const tbl = document.createElement("table"); tbl.className = "diff-table"; tbl.appendChild(tb); view.appendChild(tbl);
  }

  function setMode(next, pushUrl) {
    mode = next === "home" || MODES[next] ? next : "home";
    el("navLinks").classList.remove("open");

    if (mode === "home") {
      if (pushUrl) {
        document.title = "Simple Tools — Free UUID Generator, Formatters & Data Converter";
      }
      el("homeView").hidden = false;
      el("toolView").hidden = true;
      root.classList.remove("wide");
      renderTabs();
      if (pushUrl && window.history && window.history.replaceState) {
        try { const u = new URL(location.href); u.searchParams.delete("mode"); window.history.replaceState(null, "", u.pathname); } catch (_e) { /* file:// */ }
      }
      return;
    }

    el("homeView").hidden = true;
    el("toolView").hidden = false;
    const info = MODES[mode], k = info.kind;
    if (pushUrl || (location.search && location.search.includes("mode="))) {
      document.title = info.title + " — Simple Tools";
    }
    el("pageTitle").textContent = info.title;
    el("pageSub").textContent = info.sub;
    el("useHint").textContent = info.hint;
    el("optDrawer").open = false; el("accDetails").open = false; el("accSnip").open = false; el("accHist").open = false;
    root.classList.toggle("wide", k === "compare");
    renderTabs(); renderSnippets(); alertMsg(null, "");

    el("genHero").hidden = k !== "gen";
    el("genBtn").textContent = info.btn;
    el("namedArea").hidden = k !== "named";
    el("fmtArea").hidden = k !== "fmt";
    el("csvArea").hidden = k !== "csvjson";
    el("cleanArea").hidden = k !== "textclean";
    el("dateArea").hidden = k !== "dates";
    el("ioArea").hidden = !["convert", "inspect", "dedup", "hash", "jwt"].includes(k);
    el("cmpArea").hidden = k !== "compare";
    el("optDrawer").hidden = ["csvjson", "textclean", "dates", "jwt"].includes(k);
    updateFavBtn();

    const showFlags = k === "gen" || k === "named";
    el("optGenFlags").hidden = !showFlags;
    el("lUpper").hidden = ["nanoid", "apikey", "password", "snowflake"].includes(mode);
    el("lHyph").hidden = !isUuid(mode); el("lBrace").hidden = !isUuid(mode); el("lUrn").hidden = !isUuid(mode);
    el("lQuote").hidden = mode === "password";
    el("optNamed").hidden = k !== "named"; el("optNano").hidden = mode !== "nanoid";
    el("optSf").hidden = mode !== "snowflake"; el("optApi").hidden = mode !== "apikey"; el("optPw").hidden = mode !== "password";
    el("optFmt").hidden = k !== "fmt"; el("fSortWrap").hidden = mode !== "jsonfmt"; el("fSqlCase").hidden = mode !== "sqlfmt";
    el("optCmp").hidden = k !== "compare"; el("lCNorm").hidden = mode !== "sqlcmp"; el("lCComm").hidden = mode !== "sqlcmp";
    el("lCArr").hidden = mode !== "jsoncmp"; el("cFmtBothBtn").hidden = mode === "textcmp";
    el("optIo").hidden = !["convert", "inspect", "dedup", "hash"].includes(k);
    el("convHint").hidden = mode !== "convert"; el("dedupSort").hidden = mode !== "dedup";
    el("lHashUp").hidden = mode !== "hash"; el("ioSamples").hidden = mode !== "validate" && mode !== "version";

    const multi = ["dedup", "hash", "jwt"].includes(k);
    el("ioSingleRow").hidden = multi; el("ioMultiWrap").hidden = !multi;
    el("ioSampleBtn").hidden = mode === "hash";
    el("ioBtn").textContent = info.btn; el("ioAreaBtn").textContent = info.btn;

    el("accDetails").hidden = !["gen", "named", "inspect"].includes(k);
    el("v1Diag").hidden = !info.diagram;
    if (info.diagram) { alignDiag(); }

    if (pushUrl && window.history && window.history.replaceState) {
      try { const u = new URL(location.href); u.searchParams.set("mode", mode); window.history.replaceState(null, "", u.toString()); } catch (_e) { /* file:// */ }
    }

    if (k === "gen") { runGen(false); }
    else if (k === "named") { if (!el("nameIn").value) { el("nameIn").value = "example.com"; } runNamed(false); }
    else if (k === "fmt") { if (!el("fmtIn").value.trim()) { el("fmtIn").value = mode === "jsonfmt" ? '{"name":"Ada","active":true,"id":42}' : SAMPLES.sqlL; } runFmt(false); }
    else if (k === "compare") {
      el("cmpL").value = mode === "jsoncmp" ? SAMPLES.jsonL : mode === "sqlcmp" ? SAMPLES.sqlL : SAMPLES.textL;
      el("cmpR").value = mode === "jsoncmp" ? SAMPLES.jsonR : mode === "sqlcmp" ? SAMPLES.sqlR : SAMPLES.textR;
      runCompare();
    } else if (mode === "hash") { if (!el("ioAreaIn").value) { el("ioAreaIn").value = "hello"; } runIo(); }
    else if (mode === "convert") { if (!el("ioIn").value.trim()) { el("ioIn").value = U.generateUuidV4(); } runIo(); }
    else if (k === "csvjson") { if (!el("csvIn").value.trim() && !lastConvBinaryBuf) { el("csvIn").value = 'id,name,score,active\n1,"Ada Lovelace",98.5,true\n2,Sam Patel,84,false\n3,Maya Lin,91.25,true'; } runCsv(); }
    else if (k === "textclean") { renderCleanStats(); }
    else if (k === "dates") { if (!el("dateIn").value.trim()) { el("dateIn").value = String(Math.floor(Date.now() / 1000)); } if (!el("dateA").value) { el("dateA").value = "2026-01-01"; el("dateB").value = "2026-12-30"; } runDates(); runDateDiff(); }
    else { el("ioStats").hidden = true; el("ioKvGrid").hidden = true; el("ioTextOut").hidden = true; el("jwtOut").hidden = true; }
  }

  // Wire events
  el("backHomeBtn").addEventListener("click", function () { setMode("home", true); window.scrollTo({ top: 0 }); });
  document.querySelectorAll("[data-go-home]").forEach(function (a) { a.addEventListener("click", function (e) { e.preventDefault(); setMode("home", true); window.scrollTo({ top: 0 }); }); });
  document.querySelectorAll("[data-cat-link]").forEach(function (a) { a.addEventListener("click", function (e) { e.preventDefault(); setMode(CATS[a.dataset.catLink].modes[0], true); window.scrollTo({ top: 0 }); }); });

  el("genBtn").addEventListener("click", function () { runGen(true); });
  el("genCount").addEventListener("change", function () { runGen(false); });
  el("genCopyBtn").addEventListener("click", function () {
    const text = el("genBulkOut").hidden ? el("genOut").value : el("genBulkOut").value;
    copy(text, "Copied!").then(function (ok) { if (!ok) { return; } const b = el("genCopyBtn"); b.textContent = "Copied"; b.classList.add("copied"); setTimeout(function () { b.textContent = "Copy"; b.classList.remove("copied"); }, 1100); });
  });
  el("genDownloadBtn").addEventListener("click", function () {
    const fmt = el("oBulkFmt").value, ext = fmt === "json" ? "json" : fmt === "csv" ? "csv" : fmt === "sql" ? "sql" : "txt";
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([el("genBulkOut").value + "\n"], { type: "text/plain" })); a.download = mode + "." + ext; a.click(); toast("Downloaded " + a.download);
  });

  ["oUpper", "oHyph", "oBrace", "oQuote", "oUrn", "oBulkFmt"].forEach(function (id) {
    el(id).addEventListener("change", function () {
      if (id === "oUrn" && el("oUrn").checked) { el("oHyph").checked = true; el("oBrace").checked = false; }
      if (rawIds.length) { if (MODES[mode].kind === "named") { el("namedOut").value = formatId(rawIds[0]); } else { showGenOutput(false); } }
    });
  });
  ["nLen", "nPreset", "sfEpoch", "sfWorker", "aFmt", "aPref", "pwLen", "pwSym", "pwAmb", "ppLen", "ppNum"].forEach(function (id) { el(id).addEventListener("change", function () { if (MODES[mode].kind === "gen") { runGen(false); } }); });
  el("pwTabP").addEventListener("click", function () { pwType = "pass"; el("pwTabP").classList.add("active"); el("pwTabW").classList.remove("active"); el("pwPBox").hidden = false; el("pwWBox").hidden = true; runGen(false); });
  el("pwTabW").addEventListener("click", function () { pwType = "word"; el("pwTabW").classList.add("active"); el("pwTabP").classList.remove("active"); el("pwPBox").hidden = true; el("pwWBox").hidden = false; runGen(false); });

  el("namedGenBtn").addEventListener("click", function () { runNamed(true); });
  el("nameIn").addEventListener("input", function () { if (MODES[mode].kind === "named") { runNamed(false); } });
  el("namedCopyBtn").addEventListener("click", function () { copy(el("namedOut").value, "Copied!"); });
  el("nsIn").addEventListener("input", function () { if (MODES[mode].kind === "named") { runNamed(false); } });
  document.querySelectorAll("[data-ns]").forEach(function (b) { b.addEventListener("click", function () { el("nsIn").value = U.NAMESPACES[b.dataset.ns]; runNamed(false); }); });
  el("nsRandBtn").addEventListener("click", function () { el("nsIn").value = U.generateUuidV4(); runNamed(false); });

  el("fmtBtn").addEventListener("click", function () { runFmt(false); });
  el("fmtMinBtn").addEventListener("click", function () { runFmt(true); });
  el("fmtCopyBtn").addEventListener("click", function () { copy(el("fmtOut").value, "Copied!"); });
  el("fmtClearBtn").addEventListener("click", function () { el("fmtIn").value = ""; el("fmtOut").value = ""; alertMsg(null, ""); });
  el("fmtIn").addEventListener("input", function () { if (MODES[mode].kind === "fmt") { runFmt(false); } });
  ["fIndent", "fSort", "fSqlCase"].forEach(function (id) { el(id).addEventListener("change", function () { if (MODES[mode].kind === "fmt") { runFmt(false); } }); });
  el("fSampleBtn").addEventListener("click", function () { el("fmtIn").value = mode === "jsonfmt" ? SAMPLES.jsonL : SAMPLES.sqlL; runFmt(false); });
  el("fDlBtn").addEventListener("click", function () { const ext = mode === "jsonfmt" ? "json" : "sql"; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([el("fmtOut").value + "\n"], { type: "text/plain" })); a.download = "formatted." + ext; a.click(); });

  el("ioBtn").addEventListener("click", runIo);
  el("ioAreaBtn").addEventListener("click", runIo);
  el("ioIn").addEventListener("input", runIo);
  el("ioAreaIn").addEventListener("input", runIo);
  el("ioClearBtn").addEventListener("click", function () { el("ioAreaIn").value = ""; runIo(); });
  ["convHint", "dedupSort", "hUp"].forEach(function (id) { el(id).addEventListener("change", runIo); });
  el("ioSampleBtn").addEventListener("click", function () {
    if (mode === "jwt") {
      const enc = function (o) { return btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
      const now = Math.floor(Date.now() / 1000);
      el("ioAreaIn").value = enc({ alg: "HS256", typ: "JWT" }) + "." + enc({ sub: "user_42", name: "Ada", iat: now - 60, exp: now + 3600 }) + ".demo";
    } else if (mode === "dedup") {
      const a = U.generateUuidV7(), b = U.generateUlid();
      el("ioAreaIn").value = [a, b, a.toUpperCase(), b, "invalid-id"].join("\n");
    }
    runIo();
  });
  document.querySelectorAll("[data-s]").forEach(function (b) { b.addEventListener("click", function () { const s = b.dataset.s; el("ioIn").value = s === "v1" ? U.generateUuidV1() : s === "v4" ? U.generateUuidV4() : s === "ulid" ? U.generateUlid() : U.generateObjectId(); runIo(); }); });

  el("cmpBtn").addEventListener("click", runCompare);
  el("cmpL").addEventListener("input", runCompare);
  el("cmpR").addEventListener("input", runCompare);
  el("cmpSwapBtn").addEventListener("click", function () { const t = el("cmpL").value; el("cmpL").value = el("cmpR").value; el("cmpR").value = t; runCompare(); });
  el("cmpCopyBtn").addEventListener("click", function () { copy(lastPatch, "Changes copied!"); });
  ["cView", "cNorm", "cComm", "cArr", "cCase"].forEach(function (id) { el(id).addEventListener("change", runCompare); });
  el("cFmtBothBtn").addEventListener("click", function () {
    if (mode === "jsoncmp") { const a = T.formatJson(el("cmpL").value, { indent: 2, sortKeys: true }), b = T.formatJson(el("cmpR").value, { indent: 2, sortKeys: true }); if (a.valid) { el("cmpL").value = a.output; } if (b.valid) { el("cmpR").value = b.output; } }
    else if (mode === "sqlcmp") { el("cmpL").value = T.formatSql(el("cmpL").value, { indent: 2, keywordCase: "upper" }); el("cmpR").value = T.formatSql(el("cmpR").value, { indent: 2, keywordCase: "upper" }); }
    runCompare();
  });
  el("cSampleBtn").addEventListener("click", function () { el("cmpL").value = mode === "jsoncmp" ? SAMPLES.jsonL : mode === "sqlcmp" ? SAMPLES.sqlL : SAMPLES.textL; el("cmpR").value = mode === "jsoncmp" ? SAMPLES.jsonR : mode === "sqlcmp" ? SAMPLES.sqlR : SAMPLES.textR; runCompare(); });

  el("snipCopyBtn").addEventListener("click", function () { copy(el("snipCode").textContent, "Example copied!"); });
  el("histClearBtn").addEventListener("click", function () { history = []; sSet(HISTORY_KEY, "[]"); renderHistory(); });
  el("accDetails").addEventListener("toggle", function () { if (el("accDetails").open && MODES[mode].diagram) { alignDiag(); } });

  el("themeToggle").addEventListener("click", function () { const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark"; applyTheme(next); sSet(THEME_KEY, next); });
  el("navToggle").addEventListener("click", function () { el("navLinks").classList.toggle("open"); });

  function guessFmtFromName(name) {
    const ext = (String(name || "").split(".").pop() || "").toLowerCase();
    const map = { csv: "csv", xlsx: "xlsx", xlsm: "xlsx", tsv: "tsv", json: "json", jsonl: "jsonl", ndjson: "jsonl", parquet: "parquet", xml: "xml", yaml: "yaml", yml: "yaml", sql: "sql", md: "markdown", html: "html", htm: "html" };
    return map[ext] || null;
  }

  function renderParquetInspector(buf) {
    const box = el("pqInspectBox"), metaEl = el("pqInspectMeta"), tbl = el("pqInspectTable");
    if (!buf || typeof CC.inspectParquet !== "function") { box.hidden = true; return; }
    try {
      const info = CC.inspectParquet(buf);
      metaEl.textContent = "Parquet v" + info.version + " · " + info.numRows + " row(s) · " + info.numRowGroups + " row group(s) · " + formatBytes(info.fileSize) + " · Writer: " + info.createdBy;
      tbl.innerHTML = "";
      const thead = document.createElement("thead"), htr = document.createElement("tr");
      ["Column", "Physical Type", "Logical Type", "Repetition", "Codec", "Encodings", "Nulls", "Size (Comp / Uncomp)"].forEach(function (h) {
        const th = document.createElement("th"); th.textContent = h; htr.appendChild(th);
      });
      thead.appendChild(htr); tbl.appendChild(thead);
      const tbody = document.createElement("tbody");
      info.columns.forEach(function (c) {
        const tr = document.createElement("tr");
        [c.name, c.physicalType, c.logicalType, c.repetition, c.codec, c.encodings, c.nullCount === null ? "—" : String(c.nullCount), formatBytes(c.compressedBytes) + " / " + formatBytes(c.uncompressedBytes)].forEach(function (v) {
          const td = document.createElement("td"); td.textContent = v; tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      box.hidden = false;
    } catch (_e) {
      box.hidden = true;
    }
  }

  function getConvOpts() {
    return {
      nested: el("csvNested").value,
      delimiter: el("csvDelim").value,
      parquetCompression: el("csvPqComp").value,
      sqlTable: el("csvSqlTbl").value.trim() || "records",
      inferTypes: el("csvInfer").checked,
      keepNulls: el("csvNulls").checked,
      sqlCreateTable: el("csvSqlDdl").checked,
      sheetIndex: el("xlsxSheetSel").value ? Number(el("xlsxSheetSel").value) : 0
    };
  }

  function formatBytes(b) {
    if (b < 1024) { return b + " bytes"; }
    if (b < 1024 * 1024) { return (b / 1024).toFixed(1) + " KB"; }
    return (b / (1024 * 1024)).toFixed(2) + " MB";
  }

  function applyConvResult(res, fromFmt, toFmt, opts) {
    const tbl = el("csvTable"), wrap = el("csvTableWrap"), stats = el("csvStats"), outEl = el("csvOut"), copyB = el("csvCopyBtn"), pNote = el("csvPreviewNote");
    if (!res.valid) {
      alertMsg("error", res.error);
      outEl.value = ""; wrap.hidden = true; stats.hidden = true; pNote.hidden = true; lastConvOutput = null;
      return;
    }
    lastConvOutput = res;

    const isBin = toFmt === "parquet" || toFmt === "xlsx";
    const sizeBytes = isBin ? res.output.length : new Blob([res.output]).size;
    copyB.hidden = isBin;
    outEl.hidden = isBin;
    if (!isBin) {
      if (res.output.length > 250000) {
        outEl.value = res.output.slice(0, 250000) + "\n\n... [Preview truncated at 250 KB — click Copy result or Download to get the full file]";
      } else {
        outEl.value = res.output;
      }
    }
    const sheetWrap = el("xlsxSheetWrap"), sheetSel = el("xlsxSheetSel");
    if (fromFmt === "xlsx" && res.sheets && res.sheets.length > 1) {
      sheetSel.innerHTML = "";
      res.sheets.forEach(function (nm, idx) {
        const opt = document.createElement("option");
        opt.value = String(idx); opt.textContent = nm;
        if (idx === (res.activeSheet || 0)) { opt.selected = true; }
        sheetSel.appendChild(opt);
      });
      sheetWrap.hidden = false;
    } else {
      sheetWrap.hidden = true;
    }
    if (toFmt === "parquet") { renderParquetInspector(res.output); }
    else if (fromFmt === "parquet") { renderParquetInspector(lastConvBinaryBuf); }
    else { el("pqInspectBox").hidden = true; }
    renderStats(stats, [["Rows", res.table.rows.length], ["Columns", res.table.headers.length], ["Output size", formatBytes(sizeBytes)]]);
    el("csvDlBtn").textContent = "Download ." + res.meta.ext;
    const compLbl = opts.parquetCompression === "snappy" ? "SNAPPY" : "UNCOMPRESSED";
    const extraInfo = res.info && res.info.length ? " · " + res.info.join(" · ") : "";
    alertMsg("success", toFmt === "parquet"
      ? "Parquet file ready (" + formatBytes(sizeBytes) + ", PAR1 + " + compLbl + "). Click Download .parquet to save it!" + extraInfo
      : toFmt === "xlsx"
        ? "Excel workbook ready (" + formatBytes(sizeBytes) + "). Click Download .xlsx to save it!" + extraInfo
        : "Converted " + res.table.rows.length + " row(s) from " + fromFmt.toUpperCase() + " to " + toFmt.toUpperCase() + "." + extraInfo);

    tbl.innerHTML = "";
    const thead = document.createElement("thead"), htr = document.createElement("tr");
    res.table.headers.forEach(function (h) { const th = document.createElement("th"); th.textContent = h; htr.appendChild(th); });
    thead.appendChild(htr); tbl.appendChild(thead);
    const tbody = document.createElement("tbody");
    res.table.rows.slice(0, 50).forEach(function (r) {
      const tr = document.createElement("tr");
      r.forEach(function (c) {
        const td = document.createElement("td");
        td.textContent = c === null || c === undefined ? "" : String(c);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    wrap.hidden = false;
    if (res.table.rows.length > 50) {
      pNote.textContent = "Preview showing first 50 of " + res.table.rows.length + " rows (Download includes all rows).";
      pNote.hidden = false;
    } else {
      pNote.hidden = true;
    }
  }

  function runCsv() {
    const fromFmt = el("csvFrom").value, toFmt = el("csvTo").value;
    const wrap = el("csvTableWrap"), stats = el("csvStats"), outEl = el("csvOut"), pNote = el("csvPreviewNote");
    const opts = getConvOpts();
    const isFromBin = fromFmt === "parquet" || fromFmt === "xlsx";
    let input;
    if (isFromBin) {
      input = lastConvBinaryBuf;
    } else if (lastConvLargeText !== null) {
      input = lastConvLargeText;
    } else if (lastConvIsPlaceholder) {
      input = null;
    } else {
      input = el("csvIn").value;
    }
    if (!input || (typeof input === "string" && !input.trim())) {
      outEl.value = ""; wrap.hidden = true; stats.hidden = true; pNote.hidden = true; el("pqInspectBox").hidden = true; el("xlsxSheetWrap").hidden = true; lastConvOutput = null; alertMsg(null, "");
      return;
    }
    const seq = ++convRunSeq;
    if (isFromBin) {
      CC.convertDataAsync(input, fromFmt, toFmt, opts).then(function (res) {
        if (seq !== convRunSeq) { return; }
        applyConvResult(res, fromFmt, toFmt, opts);
      });
      return;
    }
    const res = CC.convertData(input, fromFmt, toFmt, opts);
    applyConvResult(res, fromFmt, toFmt, opts);
  }

  function loadConvFile(file) {
    if (!file) { return; }
    const guessed = guessFmtFromName(file.name);
    if (guessed) { el("csvFrom").value = guessed; }
    const f = el("csvFrom").value;
    if (guessed === "parquet" || guessed === "xlsx" || f === "parquet" || f === "xlsx") {
      const fr = new FileReader();
      fr.onload = function () {
        lastConvBinaryBuf = new Uint8Array(fr.result);
        lastConvLargeText = null;
        lastConvIsPlaceholder = true;
        el("xlsxSheetSel").innerHTML = "";
        const label = f === "xlsx" ? "Excel (.xlsx)" : "binary Parquet";
        el("csvIn").value = "[Loaded " + label + " file: " + file.name + " (" + formatBytes(lastConvBinaryBuf.length) + ")]";
        if (el("csvTo").value === f) { el("csvTo").value = "csv"; }
        toast("Loaded " + file.name);
        runCsv();
      };
      fr.readAsArrayBuffer(file);
    } else {
      lastConvBinaryBuf = null;
      const fr = new FileReader();
      fr.onload = function () {
        const text = String(fr.result || "");
        if (text.length > 250000) {
          lastConvLargeText = text;
          lastConvIsPlaceholder = true;
          el("csvIn").value = "[Loaded large file: " + file.name + " (" + formatBytes(new Blob([text]).size) + ") — full contents kept in memory for fast conversion]";
        } else {
          lastConvLargeText = null;
          lastConvIsPlaceholder = false;
          el("csvIn").value = text;
        }
        toast("Loaded " + file.name);
        runCsv();
      };
      fr.readAsText(file);
    }
  }

  function renderCleanStats() {
    const s = E.textStats(el("cleanIn").value);
    renderStats(el("cleanStats"), [["Words", s.words], ["Characters", s.chars], ["Lines", s.lines], ["Read time", s.readTime]]);
  }

  function runDates() {
    const raw = el("dateIn").value.trim();
    if (!raw) { el("dateKv").hidden = true; alertMsg(null, ""); return; }
    const r = E.parseTimestampOrDate(raw);
    if (!r.valid) { alertMsg("error", r.error); el("dateKv").hidden = true; return; }
    alertMsg("success", r.detected + " · " + r.relative);
    renderKv(el("dateKv"), [
      { label: "Your Local Time", value: r.local, wide: true },
      { label: "Standard (ISO)", value: r.iso },
      { label: "UTC", value: r.utc },
      { label: "Seconds", value: String(r.sec) },
      { label: "Milliseconds", value: String(r.ms) }
    ]);
  }

  function runDateDiff() {
    const a = el("dateA").value, b = el("dateB").value;
    if (!a || !b) { el("dateDiffStats").hidden = true; return; }
    const r = E.dateDiff(a, b);
    if (!r.valid) { el("dateDiffStats").hidden = true; return; }
    renderStats(el("dateDiffStats"), [["Days", r.totalDays], ["Weeks", r.weeks], ["Hours", r.totalHours]]);
  }

  // Wire Favorites
  el("favBtn").addEventListener("click", function () {
    if (favs.includes(mode)) { favs = favs.filter(function (m) { return m !== mode; }); toast("Removed from favorites"); }
    else { favs.push(mode); toast("Saved to Home favorites"); }
    saveFavs();
  });

  // Wire Quick Jump Modal (Ctrl+K)
  function renderCmdList() {
    const q = el("cmdInput").value.trim().toLowerCase();
    const list = el("cmdList"); list.innerHTML = "";
    Object.keys(MODES).filter(function (k) {
      const m = MODES[k];
      return !q || (m.title + " " + m.label + " " + m.sub + " " + m.keywords).toLowerCase().includes(q);
    }).forEach(function (k) {
      const b = document.createElement("button"); b.type = "button"; b.className = "cmd-item";
      b.innerHTML = "<strong></strong><span></span>";
      b.children[0].textContent = MODES[k].title;
      b.children[1].textContent = MODES[k].sub;
      b.addEventListener("click", function () { el("cmdModal").hidden = true; setMode(k, true); });
      list.appendChild(b);
    });
  }
  function openCmd() { el("cmdModal").hidden = false; el("cmdInput").value = ""; renderCmdList(); el("cmdInput").focus(); }
  const cmdOpenBtn = el("cmdOpenBtn"); if (cmdOpenBtn) { cmdOpenBtn.addEventListener("click", openCmd); }
  el("cmdInput").addEventListener("input", renderCmdList);
  el("cmdModal").addEventListener("click", function (e) { if (e.target === el("cmdModal")) { el("cmdModal").hidden = true; } });
  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openCmd(); }
    if (e.key === "Escape") { el("cmdModal").hidden = true; }
  });

  // Drag & Drop File Support on textareas
  function bindDrop(id, onLoad) {
    const ta = el(id); if (!ta) { return; }
    ta.addEventListener("dragover", function (e) { e.preventDefault(); ta.classList.add("drag-over"); });
    ta.addEventListener("dragleave", function () { ta.classList.remove("drag-over"); });
    ta.addEventListener("drop", function (e) {
      e.preventDefault(); ta.classList.remove("drag-over");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) { return; }
      const reader = new FileReader();
      reader.onload = function () { ta.value = String(reader.result || ""); toast("Loaded " + file.name); onLoad(); };
      reader.readAsText(file);
    });
  }
  bindDrop("fmtIn", function () { runFmt(false); });
  bindDrop("cmpL", runCompare);
  bindDrop("cmpR", runCompare);
  bindDrop("cleanIn", renderCleanStats);
  bindDrop("ioAreaIn", runIo);
  el("csvIn").addEventListener("dragover", function (e) { e.preventDefault(); el("csvIn").classList.add("drag-over"); });
  el("csvIn").addEventListener("dragleave", function () { el("csvIn").classList.remove("drag-over"); });
  el("csvIn").addEventListener("drop", function (e) { e.preventDefault(); el("csvIn").classList.remove("drag-over"); loadConvFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });
  el("csvFileIn").addEventListener("change", function () { loadConvFile(el("csvFileIn").files && el("csvFileIn").files[0]); el("csvFileIn").value = ""; });

  // Universal Data Converter controls
  el("csvFrom").addEventListener("change", runCsv);
  el("csvTo").addEventListener("change", runCsv);
  el("xlsxSheetSel").addEventListener("change", runCsv);
  ["csvNested", "csvDelim", "csvPqComp", "csvInfer", "csvNulls", "csvSqlDdl"].forEach(function (id) {
    el(id).addEventListener("change", runCsv);
  });
  el("csvSqlTbl").addEventListener("input", runCsv);
  el("csvSwapBtn").addEventListener("click", function () {
    const oldFrom = el("csvFrom").value, oldTo = el("csvTo").value;
    if (lastConvOutput && lastConvOutput.valid) {
      if (oldTo === "parquet" || oldTo === "xlsx") {
        lastConvBinaryBuf = lastConvOutput.output;
        lastConvLargeText = null;
        lastConvIsPlaceholder = true;
        el("csvIn").value = "[Converted " + oldTo.toUpperCase() + " in memory (" + formatBytes(lastConvBinaryBuf.length) + ")]";
      } else if (lastConvOutput.output.length > 250000) {
        lastConvBinaryBuf = null;
        lastConvLargeText = lastConvOutput.output;
        lastConvIsPlaceholder = true;
        el("csvIn").value = "[Converted output in memory (" + formatBytes(new Blob([lastConvLargeText]).size) + ")]";
      } else {
        lastConvBinaryBuf = null;
        lastConvLargeText = null;
        lastConvIsPlaceholder = false;
        el("csvIn").value = lastConvOutput.output;
      }
    }
    el("csvFrom").value = oldTo;
    el("csvTo").value = oldFrom;
    runCsv();
  });
  el("csvRunBtn").addEventListener("click", runCsv);
  el("csvIn").addEventListener("input", function () {
    const f = el("csvFrom").value;
    if (f !== "parquet" && f !== "xlsx") {
      lastConvBinaryBuf = null;
      lastConvLargeText = null;
      lastConvIsPlaceholder = false;
    }
    runCsv();
  });
  el("csvCopyBtn").addEventListener("click", function () {
    copy(lastConvOutput && !lastConvOutput.meta.binary ? lastConvOutput.output : el("csvOut").value, "Copied!");
  });
  el("csvClearBtn").addEventListener("click", function () {
    el("csvIn").value = ""; el("csvOut").value = "";
    el("csvTableWrap").hidden = true; el("csvStats").hidden = true; el("csvPreviewNote").hidden = true;
    el("pqInspectBox").hidden = true; el("xlsxSheetWrap").hidden = true;
    lastConvBinaryBuf = null; lastConvLargeText = null; lastConvIsPlaceholder = false; lastConvOutput = null;
    alertMsg(null, "");
  });
  el("csvSampleBtn").addEventListener("click", function () {
    lastConvBinaryBuf = null; lastConvLargeText = null; lastConvIsPlaceholder = false;
    const f = el("csvFrom").value;
    if (f === "json") { el("csvIn").value = '[{"id":1,"name":"Ada","score":98.5,"active":true},{"id":2,"name":"Sam","score":84,"active":false}]'; }
    else if (f === "jsonl") { el("csvIn").value = '{"id":1,"name":"Ada","score":98.5,"active":true}\n{"id":2,"name":"Sam","score":84,"active":false}'; }
    else if (f === "tsv") { el("csvIn").value = 'id\tname\tscore\tactive\n1\tAda\t98.5\ttrue\n2\tSam\t84\tfalse'; }
    else if (f === "xml") { el("csvIn").value = '<rows>\n  <row><id>1</id><name>Ada</name><score>98.5</score></row>\n  <row><id>2</id><name>Sam</name><score>84</score></row>\n</rows>'; }
    else if (f === "yaml") { el("csvIn").value = '- id: 1\n  name: Ada\n  score: 98.5\n- id: 2\n  name: Sam\n  score: 84'; }
    else if (f === "sql") { el("csvIn").value = "INSERT INTO records (id, name, score) VALUES\n  (1, 'Ada', 98.5),\n  (2, 'Sam', 84);"; }
    else if (f === "markdown") { el("csvIn").value = '| id | name | score |\n| --- | --- | --- |\n| 1 | Ada | 98.5 |\n| 2 | Sam | 84 |'; }
    else if (f === "html") { el("csvIn").value = '<table>\n  <thead><tr><th>id</th><th>name</th><th>score</th></tr></thead>\n  <tbody><tr><td>1</td><td>Ada</td><td>98.5</td></tr><tr><td>2</td><td>Sam</td><td>84</td></tr></tbody>\n</table>'; }
    else { el("csvFrom").value = "csv"; el("csvIn").value = 'id,name,score,active\n1,"Ada Lovelace",98.5,true\n2,Sam Patel,84,false\n3,Maya Lin,91.25,true'; }
    runCsv();
  });
  el("csvComplexBtn").addEventListener("click", function () {
    lastConvBinaryBuf = null; lastConvLargeText = null; lastConvIsPlaceholder = false;
    el("csvFrom").value = "json";
    el("csvTo").value = "csv";
    el("csvNested").value = "flatten";
    el("csvIn").value = JSON.stringify({
      meta: { source: "orders-api", total: 3 },
      data: [
        { order_id: "ORD-001", created_at: "2026-12-30T14:22:10Z", ship_date: "2027-01-02", customer: { name: 'Ada "Lovelace"', email: "ada@example.org", city: "London" }, tags: ["priority", "gift"], total: 149.95, paid: true, note: "Line 1\nLine 2 — Café 🚀", big_ref: "9007199254740993" },
        { order_id: "ORD-002", created_at: "2026-12-30T15:05:00Z", ship_date: null, customer: { name: "Sam, Patel", email: "sam@example.org", city: "Mumbai" }, tags: [], total: 84, paid: false, note: "", big_ref: "9007199254740994" },
        { order_id: "ORD-003", created_at: "2026-12-30T16:40:00Z", ship_date: "2027-01-05", customer: { name: "Maya Lin", city: "Tokyo" }, tags: ["bulk"], total: 1200.5, paid: true, note: "Contains; semicolon | pipe & <tag>", big_ref: "9007199254740995" }
      ]
    }, null, 2).replace(/"(900719925474099[345])"/g, "$1");
    runCsv();
  });
  el("csvDlBtn").addEventListener("click", function () {
    if (!lastConvOutput || !lastConvOutput.valid) { toast("Nothing to download yet"); return; }
    const blob = new Blob([lastConvOutput.output], { type: lastConvOutput.meta.mime });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "converted." + lastConvOutput.meta.ext;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast("Downloaded converted." + lastConvOutput.meta.ext);
  });

  // Text Cleaner controls
  el("cleanIn").addEventListener("input", renderCleanStats);
  document.querySelectorAll("[data-clean]").forEach(function (b) {
    b.addEventListener("click", function () { el("cleanIn").value = E.cleanText(el("cleanIn").value, b.dataset.clean); renderCleanStats(); toast("Updated!"); });
  });
  el("cleanCopyBtn").addEventListener("click", function () { copy(el("cleanIn").value, "Copied text!"); });
  el("cleanClearBtn").addEventListener("click", function () { el("cleanIn").value = ""; renderCleanStats(); });

  // Date controls
  el("dateIn").addEventListener("input", runDates);
  el("dateNowBtn").addEventListener("click", function () { el("dateIn").value = String(Math.floor(Date.now() / 1000)); runDates(); });
  el("dateA").addEventListener("change", runDateDiff);
  el("dateB").addEventListener("change", runDateDiff);

  renderHistory();
  renderFavStrip();
  setMode(mode, false);

  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("./sw.js").catch(function () { /* offline/preview safe */ });
  }
})();
