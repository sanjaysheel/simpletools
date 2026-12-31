(function (global) {
  "use strict";

  const FORMAT_META = {
    csv: { label: "CSV (.csv)", ext: "csv", mime: "text/csv;charset=utf-8", binary: false },
    tsv: { label: "TSV / Excel (.tsv)", ext: "tsv", mime: "text/tab-separated-values;charset=utf-8", binary: false },
    json: { label: "JSON (.json)", ext: "json", mime: "application/json;charset=utf-8", binary: false },
    jsonl: { label: "JSONL / NDJSON (.jsonl)", ext: "jsonl", mime: "application/x-ndjson;charset=utf-8", binary: false },
    parquet: { label: "Parquet (.parquet)", ext: "parquet", mime: "application/octet-stream", binary: true },
    xlsx: { label: "Excel (.xlsx)", ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", binary: true },
    xml: { label: "XML (.xml)", ext: "xml", mime: "application/xml;charset=utf-8", binary: false },
    yaml: { label: "YAML (.yaml)", ext: "yaml", mime: "application/x-yaml;charset=utf-8", binary: false },
    sql: { label: "SQL INSERT (.sql)", ext: "sql", mime: "application/sql;charset=utf-8", binary: false },
    markdown: { label: "Markdown Table (.md)", ext: "md", mime: "text/markdown;charset=utf-8", binary: false },
    html: { label: "HTML Table (.html)", ext: "html", mime: "text/html;charset=utf-8", binary: false }
  };

  const STRUCTURED_FORMATS = new Set(["json", "jsonl", "xml", "yaml"]);

  function utf8Enc(str) {
    if (typeof TextEncoder === "function") { return new TextEncoder().encode(str); }
    const esc = unescape(encodeURIComponent(str));
    const out = new Uint8Array(esc.length);
    for (let i = 0; i < esc.length; i += 1) { out[i] = esc.charCodeAt(i); }
    return out;
  }

  function utf8Dec(bytes) {
    if (typeof TextDecoder === "function") { return new TextDecoder("utf-8").decode(bytes); }
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) { bin += String.fromCharCode(bytes[i]); }
    return decodeURIComponent(escape(bin));
  }

  function utf8DecFatal(bytes) {
    if (typeof TextDecoder === "function") {
      try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (_e) { return null; }
    }
    return utf8Dec(bytes);
  }

  function bytesToBase64(bytes) {
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    if (typeof btoa === "function") { return btoa(bin); }
    if (typeof Buffer !== "undefined") { return Buffer.from(bytes).toString("base64"); }
    return "";
  }

  function stripBom(str) {
    const s = String(str || "");
    return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
  }

  function concatUint8(list) {
    const total = list.reduce(function (s, a) { return s + a.length; }, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    list.forEach(function (a) { out.set(a, pos); pos += a.length; });
    return out;
  }

  function dedupeHeaders(headers) {
    const counts = Object.create(null);
    return headers.map(function (h, i) {
      const base = String(h === null || h === undefined ? "" : h).trim() || ("col_" + (i + 1));
      if (counts[base] === undefined) {
        counts[base] = 1;
        return base;
      }
      counts[base] += 1;
      let candidate = base + "_" + counts[base];
      while (counts[candidate] !== undefined) {
        counts[base] += 1;
        candidate = base + "_" + counts[base];
      }
      counts[candidate] = 1;
      return candidate;
    });
  }

  // ==========================================================
  // Type coercion, Flatten & Unflatten helpers
  // ==========================================================
  const INT_RE = /^-?(0|[1-9]\d*)$/;
  const NUM_RE = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})?$/;

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  function coerceScalar(v, opts) {
    if (v === null || v === undefined) { return null; }
    if (typeof v !== "string") { return v; }
    const infer = !opts || opts.inferTypes !== false;
    if (!infer) { return v; }
    const s = v.trim();
    if (s === "") { return ""; }
    if (s.toLowerCase() === "null") { return null; }
    if (s === "true") { return true; }
    if (s === "false") { return false; }
    if (NUM_RE.test(s)) {
      if (INT_RE.test(s)) {
        try {
          const b = BigInt(s);
          if (b >= -9007199254740991n && b <= 9007199254740991n) { return Number(s); }
          return s; // preserve >53-bit integer precision as string
        } catch (_e) { return v; }
      }
      const n = Number(s);
      if (Number.isFinite(n)) { return n; }
    }
    return v;
  }

  function flattenObject(obj, prefix, out) {
    const target = out || {};
    const keys = Object.keys(obj);
    if (!keys.length && prefix) {
      target[prefix] = "{}";
      return target;
    }
    keys.forEach(function (k) {
      const val = obj[k];
      const fullKey = prefix ? prefix + "." + k : k;
      if (isPlainObject(val)) {
        if (Object.keys(val).length === 0) { target[fullKey] = {}; }
        else { flattenObject(val, fullKey, target); }
      } else if (Array.isArray(val)) {
        const hasComplex = val.some(function (x) { return isPlainObject(x) || Array.isArray(x); });
        if (hasComplex && val.length <= 20) {
          val.forEach(function (item, idx) {
            if (isPlainObject(item)) { flattenObject(item, fullKey + "." + idx, target); }
            else { target[fullKey + "." + idx] = item; }
          });
          if (!val.length) { target[fullKey] = []; }
        } else {
          target[fullKey] = val;
        }
      } else {
        target[fullKey] = val;
      }
    });
    return target;
  }

  function unflattenObject(obj) {
    const out = {};
    Object.keys(obj).forEach(function (rawKey) {
      const val = obj[rawKey];
      if (!rawKey.includes(".")) {
        out[rawKey] = val;
        return;
      }
      const parts = rawKey.split(".");
      if (parts.some(function (p) { return p === "__proto__" || p === "constructor" || p === "prototype"; })) {
        out[rawKey] = val;
        return;
      }
      let cur = out;
      for (let i = 0; i < parts.length - 1; i += 1) {
        const p = parts[i];
        const nextIsIdx = /^\d+$/.test(parts[i + 1]);
        if (cur[p] === undefined || cur[p] === null || typeof cur[p] !== "object") {
          cur[p] = nextIsIdx ? [] : {};
        }
        cur = cur[p];
      }
      const last = parts[parts.length - 1];
      if (Array.isArray(cur) && /^\d+$/.test(last)) {
        cur[Number(last)] = val;
      } else {
        cur[last] = val;
      }
    });
    return out;
  }

  function cellToText(v) {
    if (v === null || v === undefined) { return null; }
    if (typeof v === "object") { return JSON.stringify(v); }
    return String(v);
  }

  function objectsToTable(arr, metaInfo) {
    const info = metaInfo ? metaInfo.slice() : [];
    const list = Array.isArray(arr) ? arr : [arr];
    if (!list.length) { throw new Error("Data list is empty."); }

    // Array of arrays (e.g. spreadsheet/API matrix JSON)
    if (list.every(Array.isArray)) {
      const maxCols = list.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
      if (maxCols === 0) { throw new Error("Matrix contains empty rows."); }
      const firstIsHeader = list.length >= 2 && list[0].every(function (x) { return typeof x === "string"; });
      const rawHeaders = firstIsHeader
        ? list[0].map(function (h, i) { return h || "col_" + (i + 1); })
        : Array.from({ length: maxCols }, function (_x, i) { return "col_" + (i + 1); });
      while (rawHeaders.length < maxCols) { rawHeaders.push("col_" + (rawHeaders.length + 1)); }
      const headers = dedupeHeaders(rawHeaders);
      const srcRows = firstIsHeader ? list.slice(1) : list;
      const rows = srcRows.map(function (r) {
        return headers.map(function (_h, i) { return cellToText(r[i]); });
      });
      const objects = srcRows.map(function (r) {
        const o = {};
        headers.forEach(function (h, i) { o[h] = r[i] === undefined ? null : r[i]; });
        return o;
      });
      info.push("Parsed matrix (array of arrays)");
      return { headers: headers, rows: rows, objects: objects, metaInfo: info };
    }

    const isObjs = list.every(isPlainObject);
    if (!isObjs) {
      return {
        headers: ["value"],
        rows: list.map(function (x) { return [cellToText(x)]; }),
        objects: list.map(function (x) { return { value: x === undefined ? null : x }; }),
        metaInfo: info
      };
    }

    const headers = [];
    const seen = new Set();
    list.forEach(function (obj) {
      Object.keys(obj).forEach(function (k) {
        if (!seen.has(k)) { seen.add(k); headers.push(k); }
      });
    });
    const rows = list.map(function (obj) {
      return headers.map(function (h) {
        if (!Object.prototype.hasOwnProperty.call(obj, h)) { return null; }
        return cellToText(obj[h]);
      });
    });
    return { headers: headers, rows: rows, objects: list, metaInfo: info };
  }

  function extractJsonRecords(parsed) {
    const info = [];
    if (Array.isArray(parsed)) { return { list: parsed, info: info }; }
    if (isPlainObject(parsed)) {
      const preferred = ["data", "items", "rows", "results", "records", "entries", "list", "values", "users", "orders", "events", "products"];
      for (let i = 0; i < preferred.length; i += 1) {
        const k = preferred[i];
        if (Array.isArray(parsed[k]) && parsed[k].length > 0 && parsed[k].every(isPlainObject)) {
          info.push("Extracted " + parsed[k].length + " record(s) from ." + k);
          return { list: parsed[k], info: info };
        }
      }
      let bestKey = null;
      let bestLen = 0;
      Object.keys(parsed).forEach(function (k) {
        const v = parsed[k];
        if (Array.isArray(v) && v.length > bestLen && v.every(isPlainObject)) {
          bestKey = k;
          bestLen = v.length;
        }
      });
      if (bestKey) {
        info.push("Extracted " + bestLen + " record(s) from ." + bestKey);
        return { list: parsed[bestKey], info: info };
      }
      // Check nested one level (e.g. { response: { items: [...] } })
      let nestedPath = null;
      let nestedArr = null;
      Object.keys(parsed).forEach(function (k) {
        if (nestedArr || !isPlainObject(parsed[k])) { return; }
        Object.keys(parsed[k]).forEach(function (k2) {
          const v = parsed[k][k2];
          if (Array.isArray(v) && v.length > 0 && v.every(isPlainObject)) {
            if (!nestedArr || v.length > nestedArr.length) {
              nestedArr = v;
              nestedPath = k + "." + k2;
            }
          }
        });
      });
      if (nestedArr) {
        info.push("Extracted " + nestedArr.length + " record(s) from ." + nestedPath);
        return { list: nestedArr, info: info };
      }
      return { list: [parsed], info: info };
    }
    return { list: [parsed], info: info };
  }

  // Preserves >53-bit integer literals as strings so JSON.parse does not silently round them
  function protectBigIntsInJson(text) {
    let out = "";
    let i = 0;
    let inStr = false;
    let changed = false;
    while (i < text.length) {
      const ch = text[i];
      if (inStr) {
        out += ch;
        if (ch === "\\" && i + 1 < text.length) { out += text[i + 1]; i += 2; continue; }
        if (ch === '"') { inStr = false; }
        i += 1;
        continue;
      }
      if (ch === '"') { inStr = true; out += ch; i += 1; continue; }
      if (ch === "-" || (ch >= "0" && ch <= "9")) {
        let j = i;
        if (text[j] === "-") { j += 1; }
        while (j < text.length && text[j] >= "0" && text[j] <= "9") { j += 1; }
        const isFloat = j < text.length && (text[j] === "." || text[j] === "e" || text[j] === "E");
        if (isFloat) {
          while (j < text.length && /[0-9.eE+-]/.test(text[j])) { j += 1; }
          out += text.slice(i, j);
          i = j;
          continue;
        }
        const tok = text.slice(i, j);
        const digits = tok.startsWith("-") ? tok.length - 1 : tok.length;
        if (digits >= 16) {
          try {
            const b = BigInt(tok);
            if (b < -9007199254740991n || b > 9007199254740991n) {
              out += '"' + tok + '"';
              changed = true;
              i = j;
              continue;
            }
          } catch (_e) { /* leave untouched */ }
        }
        out += tok;
        i = j;
        continue;
      }
      out += ch;
      i += 1;
    }
    return { text: out, changed: changed };
  }

  function parseJsonText(raw) {
    const src = stripBom(raw).trim();
    if (!src) { throw new Error("Empty JSON input."); }
    const protectedRes = protectBigIntsInJson(src);
    const parsed = JSON.parse(protectedRes.text);
    const ext = extractJsonRecords(parsed);
    if (protectedRes.changed) { ext.info.push("Preserved >53-bit integer precision as exact strings"); }
    return objectsToTable(ext.list, ext.info);
  }

  function parseJsonlText(raw) {
    const src = stripBom(raw).replace(/\r\n/g, "\n").trim();
    if (!src) { throw new Error("Empty JSONL input."); }
    const objs = [];
    const info = [];
    let bigIntCount = 0;

    // Try fast line-by-line first; if any line fails, fall back to balanced JSON stream reader
    const lines = src.split("\n").map(function (l) { return l.trim(); }).filter(function (l) { return l && !l.startsWith("//"); });
    let lineOk = true;
    for (let i = 0; i < lines.length; i += 1) {
      try {
        const p = protectBigIntsInJson(lines[i]);
        if (p.changed) { bigIntCount += 1; }
        objs.push(JSON.parse(p.text));
      } catch (_e) {
        lineOk = false;
        break;
      }
    }
    if (!lineOk) {
      objs.length = 0;
      let i = 0;
      while (i < src.length) {
        while (i < src.length && /\s/.test(src[i])) { i += 1; }
        if (i >= src.length) { break; }
        if (src[i] === "/" && src[i + 1] === "/") {
          while (i < src.length && src[i] !== "\n") { i += 1; }
          continue;
        }
        const start = i;
        let depth = 0;
        let inStr = false;
        while (i < src.length) {
          const ch = src[i];
          if (inStr) {
            if (ch === "\\") { i += 2; continue; }
            if (ch === '"') { inStr = false; }
          } else {
            if (ch === '"') { inStr = true; }
            else if (ch === "{" || ch === "[") { depth += 1; }
            else if (ch === "}" || ch === "]") {
              depth -= 1;
              if (depth === 0) { i += 1; break; }
            }
          }
          i += 1;
        }
        const chunk = src.slice(start, i).trim();
        if (!chunk) { continue; }
        const p = protectBigIntsInJson(chunk);
        if (p.changed) { bigIntCount += 1; }
        objs.push(JSON.parse(p.text));
      }
      info.push("Parsed concatenated multi-line JSON objects");
    }
    if (bigIntCount) { info.push("Preserved >53-bit integer precision as exact strings"); }
    return objectsToTable(objs, info);
  }

  function applyNestedTransform(table, opts, toFmt) {
    const mode = (opts && opts.nested) || "auto";
    let shouldFlatten = mode === "flatten";
    let shouldUnflatten = mode === "unflatten";

    const hasNestedObj = (table.objects || []).some(function (o) {
      return isPlainObject(o) && Object.keys(o).some(function (k) { return isPlainObject(o[k]) || Array.isArray(o[k]); });
    });

    if (mode === "auto") {
      // Keep original structure unless user explicitly asks to flatten/unflatten
      shouldFlatten = false;
      shouldUnflatten = false;
    }

    if (shouldFlatten) {
      const srcObjs = table.objects || tableToObjects(table, opts);
      const flatObjs = srcObjs.map(function (o) { return isPlainObject(o) ? flattenObject(o, "", {}) : { value: o }; });
      const info = (table.metaInfo || []).slice();
      if (hasNestedObj) { info.push("Flattened nested objects using dot notation"); }
      return objectsToTable(flatObjs, info);
    }

    if (shouldUnflatten) {
      const srcObjs = table.objects || tableToObjects(table, opts);
      const unflatObjs = srcObjs.map(function (o) { return isPlainObject(o) ? unflattenObject(o) : o; });
      const info = (table.metaInfo || []).slice();
      info.push("Unflattened dot-notation keys into nested objects");
      return objectsToTable(unflatObjs, info);
    }

    // Hint if structured data is going to flat format without flattening
    if (hasNestedObj && !STRUCTURED_FORMATS.has(toFmt) && toFmt !== "parquet") {
      const info = (table.metaInfo || []).slice();
      info.push("Nested values kept as JSON strings (switch Nested data in Advanced options to flatten)");
      return { headers: table.headers, rows: table.rows, objects: table.objects, metaInfo: info };
    }
    return table;
  }

  function tableToObjects(table, opts) {
    if (table.objects && (!opts || opts.preferObjects !== false)) {
      return table.objects;
    }
    const keepNulls = !opts || opts.keepNulls !== false;
    return table.rows.map(function (r) {
      const obj = {};
      table.headers.forEach(function (h, i) {
        const raw = r[i];
        if (raw === null || raw === undefined) {
          obj[h] = keepNulls ? null : "";
        } else {
          obj[h] = coerceScalar(raw, opts);
        }
      });
      return obj;
    });
  }

  // ==========================================================
  // Generic Delimited Parser & Writer (CSV / TSV / ; / |)
  // ==========================================================
  function detectDelimiter(text) {
    const candidates = [",", ";", "\t", "|"];
    const sample = stripBom(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const lines = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < sample.length && lines.length < 15; i += 1) {
      const ch = sample[i];
      if (inQ) {
        cur += ch;
        if (ch === '"' && sample[i + 1] === '"') { cur += '"'; i += 1; }
        else if (ch === '"') { inQ = false; }
      } else if (ch === '"') { inQ = true; cur += ch; }
      else if (ch === "\n") { if (cur.trim()) { lines.push(cur); } cur = ""; }
      else { cur += ch; }
    }
    if (cur.trim() && lines.length < 15) { lines.push(cur); }
    if (!lines.length) { return ","; }

    let bestDelim = ",";
    let bestScore = -1;
    candidates.forEach(function (d) {
      const counts = lines.map(function (ln) {
        let c = 0;
        let q = false;
        for (let i = 0; i < ln.length; i += 1) {
          const ch = ln[i];
          if (q) {
            if (ch === '"' && ln[i + 1] === '"') { i += 1; }
            else if (ch === '"') { q = false; }
          } else if (ch === '"') { q = true; }
          else if (ch === d) { c += 1; }
        }
        return c;
      });
      const nonZero = counts.filter(function (x) { return x > 0; });
      if (!nonZero.length) { return; }
      const avg = counts.reduce(function (a, b) { return a + b; }, 0) / counts.length;
      const variance = counts.reduce(function (a, b) { return a + Math.pow(b - avg, 2); }, 0) / counts.length;
      const consistency = 1 / (1 + variance);
      const score = avg * consistency + (d === "," ? 0.05 : 0);
      if (score > bestScore) { bestScore = score; bestDelim = d; }
    });
    return bestDelim;
  }

  function parseDelimited(text, delim, metaInfo) {
    const src = stripBom(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rows = [];
    let row = [];
    let cell = "";
    let inQ = false;

    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (inQ) {
        if (ch === '"') {
          if (src[i + 1] === '"') { cell += '"'; i += 1; }
          else { inQ = false; }
        } else { cell += ch; }
      } else if (ch === '"' && cell.length === 0) {
        inQ = true;
      } else if (ch === delim) {
        row.push(cell); cell = "";
      } else if (ch === "\n") {
        row.push(cell); rows.push(row); row = []; cell = "";
      } else {
        cell += ch;
      }
    }
    if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
    const clean = rows.filter(function (r) { return r.some(function (c) { return c !== ""; }); });
    if (!clean.length) { throw new Error("No rows found."); }
    const rawHeaders = clean[0];
    const maxCols = clean.reduce(function (m, r) { return Math.max(m, r.length); }, rawHeaders.length);
    const padded = rawHeaders.slice();
    while (padded.length < maxCols) { padded.push("col_" + (padded.length + 1)); }
    const headers = dedupeHeaders(padded);
    const data = clean.slice(1).map(function (r) {
      return headers.map(function (_h, i) { return r[i] !== undefined ? r[i] : ""; });
    });
    const info = metaInfo ? metaInfo.slice() : [];
    if (rawHeaders.length !== headers.length) { info.push("Expanded headers to match widest row (" + maxCols + " cols)"); }
    return { headers: headers, rows: data, metaInfo: info };
  }

  function writeDelimited(table, delim) {
    function esc(v) {
      const s = v === null || v === undefined ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v));
      return (s.includes(delim) || s.includes('"') || s.includes("\n") || s.includes("\r"))
        ? '"' + s.replace(/"/g, '""') + '"'
        : s;
    }
    return [table.headers.map(esc).join(delim)]
      .concat(table.rows.map(function (r) { return r.map(esc).join(delim); }))
      .join("\n");
  }

  // ==========================================================
  // Entity Decoder (XML & HTML)
  // ==========================================================
  const NAMED_ENTITIES = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
    mdash: "—", ndash: "–", hellip: "…", copy: "©", reg: "®", trade: "™",
    euro: "€", pound: "£", yen: "¥", cent: "¢", times: "×", divide: "÷",
    laquo: "«", raquo: "»", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”"
  };

  function decodeEntities(str) {
    return String(str).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, function (m, ent) {
      if (ent[0] === "#") {
        const code = (ent[1] === "x" || ent[1] === "X") ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
        if (Number.isFinite(code) && code >= 0 && code <= 0x10ffff) {
          return String.fromCodePoint(code);
        }
        return m;
      }
      const lower = ent.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower) ? NAMED_ENTITIES[lower] : m;
    });
  }

  // ==========================================================
  // Recursive-Descent XML Parser & Writer
  // ==========================================================
  function escapeXml(s) {
    return String(s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  }

  function safeXmlTag(name) {
    const clean = String(name || "field").replace(/[^A-Za-z0-9_.:-]/g, "_");
    return /^[A-Za-z_]/.test(clean) ? clean : "col_" + clean;
  }

  function parseXmlNodeValue(node) {
    const keys = Object.keys(node.attrs);
    const hasChildren = node.children.length > 0;
    if (!hasChildren && !keys.length) {
      return node.text;
    }
    const obj = {};
    keys.forEach(function (k) { obj["@" + k] = node.attrs[k]; });
    if (hasChildren) {
      node.children.forEach(function (ch) {
        const val = parseXmlNodeValue(ch);
        if (Object.prototype.hasOwnProperty.call(obj, ch.name)) {
          if (Array.isArray(obj[ch.name])) { obj[ch.name].push(val); }
          else { obj[ch.name] = [obj[ch.name], val]; }
        } else {
          obj[ch.name] = val;
        }
      });
    }
    if (node.text !== "") {
      if (hasChildren || keys.length) { obj["#text"] = node.text; }
    }
    return obj;
  }

  function parseXmlDom(raw) {
    const src = stripBom(raw);
    let i = 0;
    const len = src.length;
    const root = { name: "#doc", attrs: {}, children: [], text: "" };
    const stack = [root];

    function parseAttrs(str) {
      const attrs = {};
      const re = /([A-Za-z_:][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/g;
      let m;
      while ((m = re.exec(str)) !== null) {
        attrs[m[1]] = decodeEntities(m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]));
      }
      return attrs;
    }

    while (i < len) {
      const lt = src.indexOf("<", i);
      if (lt === -1) {
        const tail = src.slice(i);
        if (tail.trim()) { stack[stack.length - 1].text += decodeEntities(tail); }
        break;
      }
      if (lt > i) {
        const txt = src.slice(i, lt);
        const cur = stack[stack.length - 1];
        if (cur.children.length === 0 || txt.trim()) {
          cur.text += decodeEntities(txt);
        }
      }
      if (src.startsWith("<!--", lt)) {
        const end = src.indexOf("-->", lt + 4);
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (src.startsWith("<![CDATA[", lt)) {
        const end = src.indexOf("]]>", lt + 9);
        const cdata = end === -1 ? src.slice(lt + 9) : src.slice(lt + 9, end);
        stack[stack.length - 1].text += cdata;
        i = end === -1 ? len : end + 3;
        continue;
      }
      if (src.startsWith("<?", lt)) {
        const end = src.indexOf("?>", lt + 2);
        i = end === -1 ? len : end + 2;
        continue;
      }
      if (src.startsWith("<!", lt)) {
        const end = src.indexOf(">", lt + 2);
        i = end === -1 ? len : end + 1;
        continue;
      }
      // Find closing '>' outside quoted attribute values
      let j = lt + 1;
      let q = "";
      while (j < len) {
        const ch = src[j];
        if (q) { if (ch === q) { q = ""; } }
        else if (ch === '"' || ch === "'") { q = ch; }
        else if (ch === ">") { break; }
        j += 1;
      }
      const tagBody = src.slice(lt + 1, j).trim();
      i = j + 1;
      if (!tagBody) { continue; }

      if (tagBody[0] === "/") {
        const closeName = tagBody.slice(1).trim();
        for (let s = stack.length - 1; s >= 1; s -= 1) {
          if (stack[s].name === closeName) {
            stack[s].text = stack[s].text.trim();
            stack.length = s;
            break;
          }
        }
        continue;
      }

      const selfClose = tagBody.endsWith("/");
      const cleanBody = selfClose ? tagBody.slice(0, -1).trim() : tagBody;
      const spaceIdx = cleanBody.search(/\s/);
      const name = spaceIdx === -1 ? cleanBody : cleanBody.slice(0, spaceIdx);
      const attrStr = spaceIdx === -1 ? "" : cleanBody.slice(spaceIdx + 1);
      const node = { name: name, attrs: parseAttrs(attrStr), children: [], text: "" };
      stack[stack.length - 1].children.push(node);
      if (!selfClose) { stack.push(node); }
    }
    return root;
  }

  function findBestXmlRecords(rootNode) {
    const top = rootNode.children[0];
    if (!top) { throw new Error("No XML elements found."); }
    if (rootNode.children.length > 1) {
      return { list: rootNode.children.map(parseXmlNodeValue), info: ["Parsed multiple top-level XML elements"] };
    }
    // Check direct repeating children
    const byName = Object.create(null);
    top.children.forEach(function (ch) {
      if (!byName[ch.name]) { byName[ch.name] = []; }
      byName[ch.name].push(ch);
    });
    let bestTag = null;
    let bestList = null;
    Object.keys(byName).forEach(function (t) {
      if (byName[t].length >= 2 && (!bestList || byName[t].length > bestList.length)) {
        bestTag = t;
        bestList = byName[t];
      }
    });
    if (bestList) {
      return {
        list: bestList.map(parseXmlNodeValue),
        info: ["Extracted " + bestList.length + " <" + bestTag + "> records"]
      };
    }
    // BFS one level deeper for wrappers like <response><meta/><items><item/><item/></items></response>
    const queue = top.children.slice();
    let visited = 0;
    while (queue.length && visited < 40) {
      visited += 1;
      const cur = queue.shift();
      const map = Object.create(null);
      cur.children.forEach(function (ch) {
        if (!map[ch.name]) { map[ch.name] = []; }
        map[ch.name].push(ch);
      });
      let innerTag = null;
      let innerArr = null;
      Object.keys(map).forEach(function (t) {
        if (map[t].length >= 2 && (!innerArr || map[t].length > innerArr.length)) {
          innerTag = t;
          innerArr = map[t];
        }
      });
      if (innerArr) {
        return {
          list: innerArr.map(parseXmlNodeValue),
          info: ["Extracted " + innerArr.length + " <" + innerTag + "> records from <" + cur.name + ">"]
        };
      }
      cur.children.forEach(function (ch) { queue.push(ch); });
    }
    // Single child record fallback
    if (top.children.length === 1) {
      return { list: [parseXmlNodeValue(top.children[0])], info: ["Parsed single <" + top.children[0].name + "> element"] };
    }
    return { list: [parseXmlNodeValue(top)], info: ["Parsed root <" + top.name + "> element"] };
  }

  function parseXml(text) {
    const doc = parseXmlDom(text);
    const res = findBestXmlRecords(doc);
    return objectsToTable(res.list, res.info);
  }

  function writeXmlValue(tag, val, indent) {
    const pad = "  ".repeat(indent);
    const safeTag = safeXmlTag(tag);
    if (val === null || val === undefined) {
      return pad + "<" + safeTag + " nil=\"true\"/>";
    }
    if (Array.isArray(val)) {
      if (!val.length) { return pad + "<" + safeTag + "/>"; }
      return val.map(function (item) { return writeXmlValue(safeTag, item, indent); }).join("\n");
    }
    if (isPlainObject(val)) {
      const attrs = [];
      const childLines = [];
      let textVal = "";
      Object.keys(val).forEach(function (k) {
        if (k.startsWith("@")) {
          attrs.push(" " + safeXmlTag(k.slice(1)) + '="' + escapeXml(val[k]) + '"');
        } else if (k === "#text") {
          textVal = String(val[k]);
        } else {
          childLines.push(writeXmlValue(k, val[k], indent + 1));
        }
      });
      const open = "<" + safeTag + attrs.join("") + ">";
      if (!childLines.length && textVal === "") { return pad + "<" + safeTag + attrs.join("") + "/>"; }
      if (!childLines.length) { return pad + open + escapeXml(textVal) + "</" + safeTag + ">"; }
      return pad + open + "\n" + childLines.join("\n") + (textVal ? "\n" + pad + "  " + escapeXml(textVal) : "") + "\n" + pad + "</" + safeTag + ">";
    }
    return pad + "<" + safeTag + ">" + escapeXml(val) + "</" + safeTag + ">";
  }

  function writeXml(table, opts) {
    const objs = tableToObjects(table, opts);
    const lines = ['<?xml version="1.0" encoding="UTF-8"?>', "<rows>"];
    objs.forEach(function (o) {
      lines.push(writeXmlValue("row", o, 1));
    });
    lines.push("</rows>");
    return lines.join("\n");
  }

  // ==========================================================
  // Indentation-Aware YAML Parser & Writer
  // (Supports nested maps/lists, flow []/{}, block scalars |/>,
  //  anchors/aliases & merge <<, comments, quoted keys, types)
  // ==========================================================
  function stripYamlComment(line) {
    let inS = false;
    let inD = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inD) {
        if (ch === "\\") { i += 1; continue; }
        if (ch === '"') { inD = false; }
      } else if (inS) {
        if (ch === "'" && line[i + 1] === "'") { i += 1; continue; }
        if (ch === "'") { inS = false; }
      } else {
        if (ch === '"') { inD = true; }
        else if (ch === "'") { inS = true; }
        else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
          return line.slice(0, i).replace(/\s+$/, "");
        }
      }
    }
    return line.replace(/\s+$/, "");
  }

  function splitYamlKv(str) {
    let inS = false;
    let inD = false;
    let depth = 0;
    for (let i = 0; i < str.length; i += 1) {
      const ch = str[i];
      if (inD) {
        if (ch === "\\") { i += 1; continue; }
        if (ch === '"') { inD = false; }
      } else if (inS) {
        if (ch === "'" && str[i + 1] === "'") { i += 1; continue; }
        if (ch === "'") { inS = false; }
      } else {
        if (ch === '"') { inD = true; }
        else if (ch === "'") { inS = true; }
        else if (ch === "[" || ch === "{") { depth += 1; }
        else if (ch === "]" || ch === "}") { depth -= 1; }
        else if (ch === ":" && depth === 0 && (i + 1 === str.length || /\s/.test(str[i + 1]))) {
          return { key: unquoteYamlKey(str.slice(0, i).trim()), rest: str.slice(i + 1).trim() };
        }
      }
    }
    return null;
  }

  function unquoteYamlKey(s) {
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
      try { return String(JSON.parse(s)); } catch (_e) { return s.slice(1, -1); }
    }
    if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    return s;
  }

  function parseYamlFlow(text, anchors) {
    let i = 0;
    const len = text.length;
    function skipWs() { while (i < len && /\s/.test(text[i])) { i += 1; } }
    function readStr(q) {
      const start = i;
      i += 1;
      let out = "";
      while (i < len) {
        const ch = text[i];
        if (q === '"') {
          if (ch === "\\") {
            const raw = text.slice(start, i + 2);
            i += 2;
            out += ch;
            void raw;
            continue;
          }
          if (ch === '"') {
            i += 1;
            try { return JSON.parse(text.slice(start, i)); } catch (_e) { return out; }
          }
        } else {
          if (ch === "'" && text[i + 1] === "'") { out += "'"; i += 2; continue; }
          if (ch === "'") { i += 1; return out; }
        }
        out += ch;
        i += 1;
      }
      return out;
    }
    function parseVal() {
      skipWs();
      if (i >= len) { return null; }
      const ch = text[i];
      if (ch === "[") {
        i += 1;
        const arr = [];
        skipWs();
        if (text[i] === "]") { i += 1; return arr; }
        while (i < len) {
          arr.push(parseVal());
          skipWs();
          if (text[i] === ",") { i += 1; skipWs(); if (text[i] === "]") { i += 1; break; } }
          else if (text[i] === "]") { i += 1; break; }
          else { break; }
        }
        return arr;
      }
      if (ch === "{") {
        i += 1;
        const obj = {};
        skipWs();
        if (text[i] === "}") { i += 1; return obj; }
        while (i < len) {
          skipWs();
          let k;
          if (text[i] === '"' || text[i] === "'") { k = String(readStr(text[i])); }
          else {
            const ks = i;
            while (i < len && text[i] !== ":" && text[i] !== "}" && text[i] !== ",") { i += 1; }
            k = text.slice(ks, i).trim();
          }
          skipWs();
          if (text[i] === ":") { i += 1; }
          const v = parseVal();
          if (k === "<<" && isPlainObject(v)) { Object.assign(obj, v); }
          else { obj[k] = v; }
          skipWs();
          if (text[i] === ",") { i += 1; skipWs(); if (text[i] === "}") { i += 1; break; } }
          else if (text[i] === "}") { i += 1; break; }
          else { break; }
        }
        return obj;
      }
      if (ch === '"' || ch === "'") { return readStr(ch); }
      const start = i;
      while (i < len && text[i] !== "," && text[i] !== "]" && text[i] !== "}") { i += 1; }
      return parseYamlScalar(text.slice(start, i).trim(), anchors);
    }
    return parseVal();
  }

  function parseYamlScalar(s, anchors) {
    if (s === "" || s === "null" || s === "Null" || s === "NULL" || s === "~") { return null; }
    if (s.startsWith("*") && anchors && Object.prototype.hasOwnProperty.call(anchors, s.slice(1))) {
      return JSON.parse(JSON.stringify(anchors[s.slice(1)]));
    }
    if ((s.startsWith("[") && s.endsWith("]")) || (s.startsWith("{") && s.endsWith("}"))) {
      return parseYamlFlow(s, anchors);
    }
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
      try { return JSON.parse(s); } catch (_e) { return s.slice(1, -1); }
    }
    if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if (s === "true" || s === "True" || s === "TRUE") { return true; }
    if (s === "false" || s === "False" || s === "FALSE") { return false; }
    if (INT_RE.test(s)) {
      try {
        const b = BigInt(s);
        if (b >= -9007199254740991n && b <= 9007199254740991n) { return Number(s); }
        return s;
      } catch (_e) { return s; }
    }
    if (NUM_RE.test(s)) {
      const n = Number(s);
      if (Number.isFinite(n)) { return n; }
    }
    return s;
  }

  function parseYaml(text) {
    const rawLines = stripBom(text).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    const docs = [];
    let current = [];
    rawLines.forEach(function (ln) {
      const t = ln.trim();
      if (t === "---") {
        if (current.some(function (l) { return stripYamlComment(l).trim(); })) { docs.push(current); }
        current = [];
        return;
      }
      if (t === "...") {
        if (current.some(function (l) { return stripYamlComment(l).trim(); })) { docs.push(current); }
        current = [];
        return;
      }
      current.push(ln);
    });
    if (current.some(function (l) { return stripYamlComment(l).trim(); })) { docs.push(current); }
    if (!docs.length) { throw new Error("Empty YAML input."); }

    function parseDoc(docLines) {
      const anchors = Object.create(null);
      const tokens = [];
      for (let i = 0; i < docLines.length; i += 1) {
        const cleaned = stripYamlComment(docLines[i]);
        if (!cleaned.trim()) { continue; }
        const indent = cleaned.match(/^ */)[0].length;
        tokens.push({ rawIdx: i, indent: indent, text: cleaned.slice(indent) });
      }
      if (!tokens.length) { return null; }

      let idx = 0;

      function readBlockScalar(parentIndent, header) {
        const folded = header[0] === ">";
        const chomp = header.includes("-") ? "strip" : (header.includes("+") ? "keep" : "clip");
        const startRaw = tokens[idx - 1].rawIdx + 1;
        const lines = [];
        let scalarIndent = null;
        let lastRaw = startRaw - 1;
        for (let r = startRaw; r < docLines.length; r += 1) {
          const ln = docLines[r];
          if (!ln.trim()) { lines.push(""); lastRaw = r; continue; }
          const ind = ln.match(/^ */)[0].length;
          if (scalarIndent === null) {
            if (ind <= parentIndent) { break; }
            scalarIndent = ind;
          }
          if (ind < scalarIndent) { break; }
          lines.push(ln.slice(scalarIndent));
          lastRaw = r;
        }
        while (idx < tokens.length && tokens[idx].rawIdx <= lastRaw) { idx += 1; }
        while (chomp !== "keep" && lines.length && lines[lines.length - 1] === "") { lines.pop(); }
        let res = "";
        if (folded) {
          const parts = [];
          lines.forEach(function (l, li) {
            if (l === "") { parts.push("\n"); }
            else if (li > 0 && lines[li - 1] !== "") { parts.push(" " + l); }
            else { parts.push(l); }
          });
          res = parts.join("");
        } else {
          res = lines.join("\n");
        }
        if (chomp === "clip") { res += "\n"; }
        else if (chomp === "keep") { res += "\n"; }
        return res;
      }

      function stripAnchor(valStr) {
        const m = /^&([A-Za-z0-9_-]+)(?:\s+(.*))?$/.exec(valStr);
        if (m) { return { anchor: m[1], rest: m[2] !== undefined ? m[2] : "" }; }
        return { anchor: null, rest: valStr };
      }

      function parseInlineOrBlock(valStr, parentIndent, minChildIndent) {
        const a = stripAnchor(valStr);
        let value;
        if (/^[|>][+-]?\d*$/.test(a.rest)) {
          value = readBlockScalar(parentIndent, a.rest);
        } else if (a.rest === "") {
          if (idx < tokens.length && tokens[idx].indent >= minChildIndent) {
            value = parseBlock(tokens[idx].indent);
          } else {
            value = null;
          }
        } else if ((a.rest[0] === "[" && !a.rest.endsWith("]")) || (a.rest[0] === "{" && !a.rest.endsWith("}"))) {
          // Multi-line flow collection
          let acc = a.rest;
          const openCh = a.rest[0];
          const closeCh = openCh === "[" ? "]" : "}";
          while (idx < tokens.length && !acc.trim().endsWith(closeCh)) {
            acc += " " + tokens[idx].text;
            idx += 1;
          }
          value = parseYamlFlow(acc, anchors);
        } else {
          value = parseYamlScalar(a.rest, anchors);
        }
        if (a.anchor) { anchors[a.anchor] = value; }
        return value;
      }

      function parseBlock(minIndent) {
        if (idx >= tokens.length) { return null; }
        const first = tokens[idx];
        if (first.text === "-" || first.text.startsWith("- ")) {
          const arr = [];
          while (idx < tokens.length && tokens[idx].indent === minIndent && (tokens[idx].text === "-" || tokens[idx].text.startsWith("- "))) {
            const tok = tokens[idx];
            idx += 1;
            const afterDash = tok.text === "-" ? "" : tok.text.slice(2).trim();
            if (afterDash === "") {
              if (idx < tokens.length && tokens[idx].indent > tok.indent) {
                arr.push(parseBlock(tokens[idx].indent));
              } else {
                arr.push(null);
              }
              continue;
            }
            const kv = splitYamlKv(afterDash);
            if (kv) {
              const obj = {};
              const childIndent = tok.indent + 2;
              const val = parseInlineOrBlock(kv.rest, tok.indent, childIndent);
              if (kv.key === "<<" && isPlainObject(val)) { Object.assign(obj, val); }
              else if (kv.key === "<<" && Array.isArray(val)) { val.forEach(function (m) { if (isPlainObject(m)) { Object.assign(obj, m); } }); }
              else { obj[kv.key] = val; }
              while (idx < tokens.length && tokens[idx].indent >= childIndent) {
                const sub = tokens[idx];
                if (sub.indent > childIndent) { break; }
                const subKv = splitYamlKv(sub.text);
                if (!subKv) { break; }
                idx += 1;
                const sv = parseInlineOrBlock(subKv.rest, sub.indent, sub.indent + 1);
                if (subKv.key === "<<" && isPlainObject(sv)) { Object.assign(obj, sv); }
                else if (subKv.key === "<<" && Array.isArray(sv)) { sv.forEach(function (m) { if (isPlainObject(m)) { Object.assign(obj, m); } }); }
                else { obj[subKv.key] = sv; }
              }
              arr.push(obj);
            } else {
              arr.push(parseInlineOrBlock(afterDash, tok.indent, tok.indent + 1));
            }
          }
          return arr;
        }
        const firstKv = splitYamlKv(first.text);
        if (firstKv) {
          const obj = {};
          while (idx < tokens.length && tokens[idx].indent === minIndent) {
            const tok = tokens[idx];
            if (tok.text === "-" || tok.text.startsWith("- ")) { break; }
            const kv = splitYamlKv(tok.text);
            if (!kv) { break; }
            idx += 1;
            const val = parseInlineOrBlock(kv.rest, tok.indent, tok.indent + 1);
            if (kv.key === "<<" && isPlainObject(val)) { Object.assign(obj, val); }
            else if (kv.key === "<<" && Array.isArray(val)) { val.forEach(function (m) { if (isPlainObject(m)) { Object.assign(obj, m); } }); }
            else { obj[kv.key] = val; }
          }
          return obj;
        }
        idx += 1;
        return parseYamlScalar(first.text, anchors);
      }

      return parseBlock(tokens[0].indent);
    }

    if (docs.length === 1) {
      const parsed = parseDoc(docs[0]);
      const ext = extractJsonRecords(parsed);
      return objectsToTable(ext.list, ext.info);
    }
    const multi = docs.map(parseDoc).filter(function (d) { return d !== null; });
    return objectsToTable(multi, ["Parsed " + multi.length + " YAML documents"]);
  }

  function yamlKey(k) {
    const s = String(k);
    return /^[A-Za-z0-9_.-]+$/.test(s) && !/^(true|false|null|~)$/i.test(s) ? s : JSON.stringify(s);
  }

  function writeYamlValue(val, indent) {
    const pad = "  ".repeat(indent);
    if (val === null || val === undefined) { return "null"; }
    if (typeof val === "boolean") { return val ? "true" : "false"; }
    if (typeof val === "number") { return Number.isFinite(val) ? String(val) : "null"; }
    if (typeof val === "string") {
      if (val === "") { return '""'; }
      if (val.includes("\n")) {
        const lines = val.replace(/\n$/, "").split("\n");
        return "|-\n" + lines.map(function (l) { return pad + "  " + l; }).join("\n");
      }
      if (/^(true|false|null|~|yes|no|on|off)$/i.test(val) || NUM_RE.test(val) || /[:#\[\]{},&*!|>'"%@`]/.test(val) || /^\s|\s$/.test(val) || val.startsWith("-")) {
        return JSON.stringify(val);
      }
      return val;
    }
    if (Array.isArray(val)) {
      if (!val.length) { return "[]"; }
      return "\n" + val.map(function (item) {
        if (isPlainObject(item)) {
          const keys = Object.keys(item);
          if (!keys.length) { return pad + "- {}"; }
          return keys.map(function (k, ki) {
            const pref = ki === 0 ? pad + "- " : pad + "  ";
            const rv = writeYamlValue(item[k], indent + 2);
            return pref + yamlKey(k) + (rv.startsWith("\n") ? ":" + rv : ": " + rv);
          }).join("\n");
        }
        const rv = writeYamlValue(item, indent + 1);
        return pad + "- " + (rv.startsWith("\n") ? rv.slice(1) : rv);
      }).join("\n");
    }
    if (isPlainObject(val)) {
      const keys = Object.keys(val);
      if (!keys.length) { return "{}"; }
      return "\n" + keys.map(function (k) {
        const rv = writeYamlValue(val[k], indent + 1);
        return pad + yamlKey(k) + (rv.startsWith("\n") ? ":" + rv : ": " + rv);
      }).join("\n");
    }
    return JSON.stringify(val);
  }

  function writeYaml(table, opts) {
    const objs = tableToObjects(table, opts);
    return objs.map(function (o) {
      if (!isPlainObject(o)) { return "- " + writeYamlValue(o, 1); }
      const keys = Object.keys(o);
      if (!keys.length) { return "- {}"; }
      return keys.map(function (k, i) {
        const pref = i === 0 ? "- " : "  ";
        const rv = writeYamlValue(o[k], 2);
        return pref + yamlKey(k) + (rv.startsWith("\n") ? ":" + rv : ": " + rv);
      }).join("\n");
    }).join("\n");
  }

  // ==========================================================
  // Tokenizer-Based SQL Dump Parser & Writer
  // (Supports multiple INSERTs, CREATE TABLE schema lookup,
  //  multi-row VALUES, comments, MySQL escapes, Postgres E''/$$,
  //  real NULL vs 'NULL', CREATE TABLE DDL + batching output)
  // ==========================================================
  function tokenizeSql(src) {
    const tokens = [];
    let i = 0;
    const len = src.length;
    while (i < len) {
      const ch = src[i];
      if (/\s/.test(ch)) { i += 1; continue; }
      if (ch === "-" && src[i + 1] === "-") {
        while (i < len && src[i] !== "\n") { i += 1; }
        continue;
      }
      if (ch === "/" && src[i + 1] === "*") {
        const end = src.indexOf("*/", i + 2);
        i = end === -1 ? len : end + 2;
        continue;
      }
      if (ch === "#" ) {
        while (i < len && src[i] !== "\n") { i += 1; }
        continue;
      }
      // Postgres dollar-quoted string $$...$$
      if (ch === "$" && /^\$[A-Za-z0-9_]*\$/.test(src.slice(i, i + 32))) {
        const dm = /^\$[A-Za-z0-9_]*\$/.exec(src.slice(i, i + 32));
        const tag = dm[0];
        const end = src.indexOf(tag, i + tag.length);
        const body = end === -1 ? src.slice(i + tag.length) : src.slice(i + tag.length, end);
        tokens.push({ t: "str", v: body });
        i = end === -1 ? len : end + tag.length;
        continue;
      }
      // Postgres E'...' or standard '...'
      const isEscStr = (ch === "E" || ch === "e") && src[i + 1] === "'";
      if (ch === "'" || isEscStr) {
        if (isEscStr) { i += 1; }
        i += 1;
        let out = "";
        while (i < len) {
          const c = src[i];
          if (c === "\\" && (isEscStr || src[i + 1] === "'" || src[i + 1] === "\\" || src[i + 1] === "n" || src[i + 1] === "r" || src[i + 1] === "t")) {
            const nxt = src[i + 1];
            if (nxt === "n") { out += "\n"; }
            else if (nxt === "r") { out += "\r"; }
            else if (nxt === "t") { out += "\t"; }
            else if (nxt === "0") { out += "\0"; }
            else { out += nxt; }
            i += 2;
            continue;
          }
          if (c === "'" && src[i + 1] === "'") { out += "'"; i += 2; continue; }
          if (c === "'") { i += 1; break; }
          out += c;
          i += 1;
        }
        tokens.push({ t: "str", v: out });
        continue;
      }
      if (ch === '"' || ch === "`" || ch === "[") {
        const endCh = ch === "[" ? "]" : ch;
        i += 1;
        let id = "";
        while (i < len && src[i] !== endCh) {
          if (src[i] === endCh && src[i + 1] === endCh) { id += endCh; i += 2; continue; }
          id += src[i];
          i += 1;
        }
        i += 1;
        tokens.push({ t: "ident", v: id });
        continue;
      }
      if ("(),;.".includes(ch)) {
        tokens.push({ t: "punct", v: ch });
        i += 1;
        continue;
      }
      if (ch === ":" && src[i + 1] === ":") {
        tokens.push({ t: "punct", v: "::" });
        i += 2;
        continue;
      }
      if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(src[i + 1] || ""))) {
        let j = i + (ch === "-" ? 1 : 0);
        while (j < len && /[0-9.eE+-]/.test(src[j])) {
          if ((src[j] === "+" || src[j] === "-") && src[j - 1] !== "e" && src[j - 1] !== "E") { break; }
          j += 1;
        }
        tokens.push({ t: "num", v: src.slice(i, j) });
        i = j;
        continue;
      }
      let j = i;
      while (j < len && !/[\s(),;.'"`\[\]:-]/.test(src[j])) { j += 1; }
      if (j === i) { tokens.push({ t: "sym", v: ch }); i += 1; continue; }
      tokens.push({ t: "word", v: src.slice(i, j) });
      i = j;
    }
    return tokens;
  }

  function parseSqlInsert(text) {
    const tokens = tokenizeSql(stripBom(text));
    const tableSchemas = Object.create(null);
    let headers = null;
    const rows = [];
    const info = [];
    let insertCount = 0;

    let i = 0;
    const isWord = function (tok, w) { return tok && tok.t === "word" && tok.v.toUpperCase() === w; };
    const isPunct = function (tok, p) { return tok && tok.t === "punct" && tok.v === p; };

    function readTableName() {
      let name = tokens[i] ? tokens[i].v : "";
      i += 1;
      while (i < tokens.length && isPunct(tokens[i], ".")) {
        i += 1;
        if (tokens[i]) { name = tokens[i].v; i += 1; }
      }
      return name.toLowerCase();
    }

    while (i < tokens.length) {
      // Optional CREATE TABLE capture for column names when INSERT omits column list
      if (isWord(tokens[i], "CREATE") && isWord(tokens[i + 1], "TABLE")) {
        i += 2;
        if (isWord(tokens[i], "IF") && isWord(tokens[i + 1], "NOT") && isWord(tokens[i + 2], "EXISTS")) { i += 3; }
        const tbl = readTableName();
        if (isPunct(tokens[i], "(")) {
          i += 1;
          const cols = [];
          let depth = 1;
          let atColStart = true;
          while (i < tokens.length && depth > 0) {
            const tk = tokens[i];
            if (isPunct(tk, "(")) { depth += 1; i += 1; continue; }
            if (isPunct(tk, ")")) { depth -= 1; i += 1; continue; }
            if (depth === 1 && isPunct(tk, ",")) { atColStart = true; i += 1; continue; }
            if (depth === 1 && atColStart) {
              const up = tk.t === "word" ? tk.v.toUpperCase() : "";
              if (!["PRIMARY", "FOREIGN", "UNIQUE", "CHECK", "CONSTRAINT", "KEY", "INDEX"].includes(up)) {
                cols.push(tk.v);
              }
              atColStart = false;
            }
            i += 1;
          }
          if (cols.length) { tableSchemas[tbl] = cols; }
        }
        continue;
      }

      if (isWord(tokens[i], "INSERT")) {
        i += 1;
        if (isWord(tokens[i], "OR")) { i += 2; }
        if (isWord(tokens[i], "IGNORE")) { i += 1; }
        if (isWord(tokens[i], "INTO")) { i += 1; }
        const tbl = readTableName();
        let stmtCols = null;
        if (isPunct(tokens[i], "(")) {
          i += 1;
          stmtCols = [];
          while (i < tokens.length && !isPunct(tokens[i], ")")) {
            if (!isPunct(tokens[i], ",")) { stmtCols.push(tokens[i].v); }
            i += 1;
          }
          if (isPunct(tokens[i], ")")) { i += 1; }
        } else if (tableSchemas[tbl]) {
          stmtCols = tableSchemas[tbl];
        }
        if (!isWord(tokens[i], "VALUES")) { continue; }
        i += 1;
        insertCount += 1;

        while (i < tokens.length && isPunct(tokens[i], "(")) {
          i += 1;
          const row = [];
          let curToks = [];
          let depth = 0;
          function flushCell() {
            if (!curToks.length) { row.push(null); return; }
            // Strip trailing Postgres ::type casts
            let end = curToks.length;
            if (end >= 3 && isPunct(curToks[end - 2], "::")) { end -= 2; }
            const slice = curToks.slice(0, end);
            if (slice.length === 1) {
              const t = slice[0];
              if (t.t === "str") { row.push(t.v); }
              else if (t.t === "word" && t.v.toUpperCase() === "NULL") { row.push(null); }
              else if (t.t === "word" && (t.v.toUpperCase() === "TRUE" || t.v.toUpperCase() === "FALSE")) { row.push(t.v.toLowerCase()); }
              else { row.push(t.v); }
            } else {
              row.push(slice.map(function (t) { return t.t === "str" ? "'" + t.v + "'" : t.v; }).join(" "));
            }
            curToks = [];
          }
          while (i < tokens.length) {
            const tk = tokens[i];
            if (isPunct(tk, "(")) { depth += 1; curToks.push(tk); i += 1; continue; }
            if (isPunct(tk, ")")) {
              if (depth === 0) { flushCell(); i += 1; break; }
              depth -= 1; curToks.push(tk); i += 1; continue;
            }
            if (depth === 0 && isPunct(tk, ",")) { flushCell(); i += 1; continue; }
            curToks.push(tk);
            i += 1;
          }
          if (!headers) {
            headers = dedupeHeaders(stmtCols || row.map(function (_x, ci) { return "col_" + (ci + 1); }));
          }
          const mapped = headers.map(function (h, hi) {
            if (stmtCols) {
              const si = stmtCols.indexOf(h);
              if (si !== -1) { return row[si] !== undefined ? row[si] : null; }
            }
            return row[hi] !== undefined ? row[hi] : null;
          });
          rows.push(mapped);
          if (isPunct(tokens[i], ",")) { i += 1; }
          else { break; }
        }
        continue;
      }
      i += 1;
    }

    if (!rows.length) { throw new Error("No INSERT INTO ... VALUES (...) statements found in SQL."); }
    if (insertCount > 1) { info.push("Combined " + insertCount + " SQL INSERT statements"); }
    return { headers: headers, rows: rows, metaInfo: info };
  }

  function inferSqlType(values) {
    let has = false, allBool = true, allInt = true, allFloat = true, allDate = true, allTs = true;
    for (let i = 0; i < values.length; i += 1) {
      const v = values[i];
      if (v === null || v === undefined || v === "") { continue; }
      const s = typeof v === "object" ? JSON.stringify(v) : String(v).trim();
      has = true;
      if (s !== "true" && s !== "false") { allBool = false; }
      if (!INT_RE.test(s)) { allInt = false; }
      if (!NUM_RE.test(s)) { allFloat = false; }
      if (!ISO_DATE_RE.test(s)) { allDate = false; }
      if (!ISO_TS_RE.test(s)) { allTs = false; }
    }
    if (!has) { return "TEXT"; }
    if (allBool) { return "BOOLEAN"; }
    if (allInt) { return "BIGINT"; }
    if (allFloat) { return "DOUBLE PRECISION"; }
    if (allDate) { return "DATE"; }
    if (allTs) { return "TIMESTAMP"; }
    return "TEXT";
  }

  function writeSql(table, opts) {
    const tbl = String((opts && opts.sqlTable) || "records").replace(/[^A-Za-z0-9_]/g, "_") || "records";
    const safeCols = dedupeHeaders(table.headers.map(function (h) { return String(h).replace(/[^A-Za-z0-9_]/g, "_") || "col"; }));
    const batchSize = Math.max(1, Number((opts && opts.sqlBatchSize) || 100));
    const keepNulls = !opts || opts.keepNulls !== false;
    const chunks = [];

    if (opts && opts.sqlCreateTable) {
      const defs = safeCols.map(function (c, ci) {
        const vals = table.rows.map(function (r) { return r[ci]; });
        return "  " + c + " " + inferSqlType(vals);
      });
      chunks.push("CREATE TABLE " + tbl + " (\n" + defs.join(",\n") + "\n);");
    }

    const colList = safeCols.join(", ");
    for (let start = 0; start < table.rows.length; start += batchSize) {
      const slice = table.rows.slice(start, start + batchSize);
      const vals = slice.map(function (r) {
        const cells = table.headers.map(function (_h, i) {
          const v = r[i];
          if (v === null || v === undefined || (!keepNulls && v === "")) { return "NULL"; }
          if (typeof v === "object") { return "'" + JSON.stringify(v).replace(/'/g, "''") + "'"; }
          const s = String(v);
          if (NUM_RE.test(s)) {
            if (INT_RE.test(s)) {
              try { BigInt(s); return s; } catch (_e) { /* quote */ }
            } else if (Number.isFinite(Number(s))) {
              return s;
            }
          }
          if (s === "true" || s === "false") { return s.toUpperCase(); }
          return "'" + s.replace(/'/g, "''") + "'";
        });
        return "  (" + cells.join(", ") + ")";
      });
      chunks.push("INSERT INTO " + tbl + " (" + colList + ") VALUES\n" + vals.join(",\n") + ";");
    }
    return chunks.join("\n\n");
  }

  // ==========================================================
  // Escape-Aware Markdown Table Parser & Writer
  // ==========================================================
  function splitMarkdownRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) { s = s.slice(1); }
    if (s.endsWith("|") && !s.endsWith("\\|")) { s = s.slice(0, -1); }
    const cells = [];
    let cur = "";
    let inCode = false;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === "\\" && s[i + 1] === "|") { cur += "|"; i += 1; continue; }
      if (ch === "`") { inCode = !inCode; cur += ch; continue; }
      if (ch === "|" && !inCode) { cells.push(cur.trim().replace(/<br\s*\/?>/gi, "\n")); cur = ""; continue; }
      cur += ch;
    }
    cells.push(cur.trim().replace(/<br\s*\/?>/gi, "\n"));
    return cells;
  }

  function writeMarkdown(table) {
    const esc = function (v) {
      if (v === null || v === undefined) { return ""; }
      const s = typeof v === "object" ? JSON.stringify(v) : String(v);
      return s.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
    };
    const head = "| " + table.headers.map(esc).join(" | ") + " |";
    const sep = "| " + table.headers.map(function () { return "---"; }).join(" | ") + " |";
    const body = table.rows.map(function (r) {
      return "| " + table.headers.map(function (_h, i) { return esc(r[i]); }).join(" | ") + " |";
    });
    return [head, sep].concat(body).join("\n");
  }

  function parseMarkdown(text) {
    const lines = stripBom(text).replace(/\r\n/g, "\n").split("\n");
    let headerIdx = -1;
    for (let i = 0; i < lines.length - 1; i += 1) {
      if (lines[i].includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx === -1) {
      const pipeLines = lines.filter(function (l) { return l.trim().includes("|"); });
      if (pipeLines.length < 2) { throw new Error("Expected a Markdown table with header and separator rows."); }
      const headers = dedupeHeaders(splitMarkdownRow(pipeLines[0]));
      const rows = pipeLines.slice(1).map(function (l) {
        const c = splitMarkdownRow(l);
        return headers.map(function (_h, i) { return c[i] !== undefined ? c[i] : ""; });
      });
      return { headers: headers, rows: rows, metaInfo: [] };
    }
    const headers = dedupeHeaders(splitMarkdownRow(lines[headerIdx]));
    const rows = [];
    for (let i = headerIdx + 2; i < lines.length; i += 1) {
      if (!lines[i].trim() || !lines[i].includes("|")) { break; }
      const c = splitMarkdownRow(lines[i]);
      rows.push(headers.map(function (_h, j) { return c[j] !== undefined ? c[j] : ""; }));
    }
    return { headers: headers, rows: rows, metaInfo: [] };
  }

  // ==========================================================
  // HTML Table Parser (supports nested tables, colspan, rowspan, entities)
  // ==========================================================
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function writeHtmlTable(table) {
    const fmt = function (v) {
      if (v === null || v === undefined) { return ""; }
      const s = typeof v === "object" ? JSON.stringify(v) : String(v);
      return escapeHtml(s).replace(/\r?\n/g, "<br>");
    };
    const head = "  <thead>\n    <tr>" + table.headers.map(function (h) { return "<th>" + fmt(h) + "</th>"; }).join("") + "</tr>\n  </thead>";
    const body = "  <tbody>\n" + table.rows.map(function (r) {
      return "    <tr>" + table.headers.map(function (_h, i) { return "<td>" + fmt(r[i]) + "</td>"; }).join("") + "</tr>";
    }).join("\n") + "\n  </tbody>";
    return "<table>\n" + head + "\n" + body + "\n</table>";
  }

  function parseHtmlTable(text) {
    const clean = stripBom(text)
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    const tagRe = /<\/?([A-Za-z][A-Za-z0-9]*)([^>]*)>/g;
    const tables = [];
    let tableDepth = 0;
    let curTable = null;
    let curRow = null;
    let curCell = null;
    let lastPos = 0;
    let m;

    function getAttr(attrStr, name) {
      const re = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|(\\d+))", "i");
      const am = re.exec(attrStr || "");
      return am ? (am[1] || am[2] || am[3]) : null;
    }

    while ((m = tagRe.exec(clean)) !== null) {
      const rawTag = m[0];
      const isClose = rawTag.startsWith("</");
      const name = m[1].toLowerCase();
      const attrs = m[2] || "";
      const selfClose = rawTag.endsWith("/>");

      if (curCell && m.index > lastPos) {
        curCell.text += clean.slice(lastPos, m.index);
      }
      lastPos = tagRe.lastIndex;

      if (name === "table") {
        if (!isClose && !selfClose) {
          tableDepth += 1;
          if (tableDepth === 1) { curTable = []; }
        } else if (isClose) {
          if (tableDepth === 1 && curTable && curTable.length) {
            tables.push(curTable);
            curTable = null;
          }
          tableDepth = Math.max(0, tableDepth - 1);
        }
        continue;
      }
      if (tableDepth !== 1) { continue; }
      if (name === "tr") {
        if (!isClose) { curRow = []; curTable.push(curRow); }
        else { curRow = null; curCell = null; }
      } else if (name === "th" || name === "td") {
        if (!isClose && curRow) {
          curCell = {
            text: "",
            colspan: Math.max(1, parseInt(getAttr(attrs, "colspan") || "1", 10) || 1),
            rowspan: Math.max(1, parseInt(getAttr(attrs, "rowspan") || "1", 10) || 1)
          };
          curRow.push(curCell);
          if (selfClose) { curCell = null; }
        } else {
          curCell = null;
        }
      } else if (curCell && (name === "br" || (isClose && (name === "p" || name === "div" || name === "li")))) {
        curCell.text += "\n";
      }
    }

    if (!tables.length) { throw new Error("No <table> rows found in HTML."); }
    // Pick table with most cells
    let best = tables[0];
    let bestCells = 0;
    tables.forEach(function (t) {
      const cnt = t.reduce(function (s, r) { return s + r.length; }, 0);
      if (cnt > bestCells) { bestCells = cnt; best = t; }
    });

    // Expand colspan & rowspan into a rectangular grid
    const grid = [];
    best.forEach(function (row, rIdx) {
      if (!grid[rIdx]) { grid[rIdx] = []; }
      let cIdx = 0;
      row.forEach(function (cell) {
        while (grid[rIdx][cIdx] !== undefined) { cIdx += 1; }
        const val = decodeEntities(cell.text).replace(/\r?\n[ \t]+/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
        for (let dr = 0; dr < cell.rowspan; dr += 1) {
          if (!grid[rIdx + dr]) { grid[rIdx + dr] = []; }
          for (let dc = 0; dc < cell.colspan; dc += 1) {
            grid[rIdx + dr][cIdx + dc] = val;
          }
        }
        cIdx += cell.colspan;
      });
    });

    const maxCols = grid.reduce(function (mx, r) { return Math.max(mx, r.length); }, 0);
    const headers = dedupeHeaders(Array.from({ length: maxCols }, function (_x, i) { return grid[0][i] || ("col_" + (i + 1)); }));
    const rows = grid.slice(1).map(function (r) {
      return headers.map(function (_h, i) { return r[i] !== undefined ? r[i] : ""; });
    });
    const info = tables.length > 1 ? ["Picked largest of " + tables.length + " HTML tables"] : [];
    return { headers: headers, rows: rows, metaInfo: info };
  }

  // ==========================================================
  // Pure-JS Snappy Decompressor & Compressor (Parquet codec 1)
  // ==========================================================
  function snappyDecompress(input) {
    const len = input.length;
    let pos = 0;
    let uncompLen = 0;
    let shift = 0;
    while (pos < len) {
      const b = input[pos++];
      uncompLen |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) { break; }
      shift += 7;
      if (shift > 35) { throw new Error("Invalid Snappy uncompressed length varint."); }
    }
    const out = new Uint8Array(uncompLen >>> 0);
    let outPos = 0;

    while (pos < len) {
      const tag = input[pos++];
      const type = tag & 0x03;
      if (type === 0) {
        // Literal
        let litLen = tag >> 2;
        if (litLen < 60) {
          litLen += 1;
        } else {
          const extra = litLen - 59;
          let v = 0;
          for (let e = 0; e < extra; e += 1) { v |= input[pos++] << (e * 8); }
          litLen = v + 1;
        }
        if (pos + litLen > len || outPos + litLen > out.length) {
          throw new Error("Corrupt Snappy literal length.");
        }
        out.set(input.subarray(pos, pos + litLen), outPos);
        pos += litLen;
        outPos += litLen;
      } else {
        let copyLen = 0;
        let offset = 0;
        if (type === 1) {
          copyLen = ((tag >> 2) & 0x07) + 4;
          offset = ((tag >> 5) << 8) | input[pos++];
        } else if (type === 2) {
          copyLen = (tag >> 2) + 1;
          offset = input[pos++] | (input[pos++] << 8);
        } else {
          copyLen = (tag >> 2) + 1;
          offset = (input[pos++] | (input[pos++] << 8) | (input[pos++] << 16) | (input[pos++] << 24)) >>> 0;
        }
        if (offset === 0 || offset > outPos || outPos + copyLen > out.length) {
          throw new Error("Corrupt Snappy copy reference.");
        }
        for (let k = 0; k < copyLen; k += 1) {
          out[outPos] = out[outPos - offset];
          outPos += 1;
        }
      }
    }
    if (outPos !== out.length) { throw new Error("Snappy length mismatch."); }
    return out;
  }

  function snappyCompress(input) {
    const len = input.length;
    const out = [];
    // Varint uncompressed length
    let n = len;
    while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n >>>= 7; }
    out.push(n);

    function emitLiteral(start, litLen) {
      if (litLen <= 0) { return; }
      if (litLen <= 60) {
        out.push((litLen - 1) << 2);
      } else {
        const lm = litLen - 1;
        if (lm < 0x100) { out.push(60 << 2, lm & 0xff); }
        else if (lm < 0x10000) { out.push(61 << 2, lm & 0xff, (lm >> 8) & 0xff); }
        else if (lm < 0x1000000) { out.push(62 << 2, lm & 0xff, (lm >> 8) & 0xff, (lm >> 16) & 0xff); }
        else { out.push(63 << 2, lm & 0xff, (lm >> 8) & 0xff, (lm >> 16) & 0xff, (lm >> 24) & 0xff); }
      }
      for (let k = 0; k < litLen; k += 1) { out.push(input[start + k]); }
    }

    function emitCopy(offset, copyLen) {
      while (copyLen > 0) {
        const chunk = Math.min(copyLen, 64);
        if (chunk <= 11 && chunk >= 4 && offset < 2048) {
          out.push(1 | ((chunk - 4) << 2) | ((offset >> 8) << 5), offset & 0xff);
        } else if (offset < 65536) {
          out.push(2 | ((chunk - 1) << 2), offset & 0xff, (offset >> 8) & 0xff);
        } else {
          out.push(3 | ((chunk - 1) << 2), offset & 0xff, (offset >> 8) & 0xff, (offset >> 16) & 0xff, (offset >> 24) & 0xff);
        }
        copyLen -= chunk;
      }
    }

    if (len < 16) {
      emitLiteral(0, len);
      return new Uint8Array(out);
    }
    const tableSize = 1 << 14;
    const hashTable = new Int32Array(tableSize);
    hashTable.fill(-1);

    let pos = 0;
    let nextEmit = 0;
    const limit = len - 4;
    while (pos <= limit) {
      const v = (input[pos] | (input[pos + 1] << 8) | (input[pos + 2] << 16) | (input[pos + 3] << 24)) >>> 0;
      const h = (Math.imul(v, 0x1e35a7bd) >>> 18) & (tableSize - 1);
      const cand = hashTable[h];
      hashTable[h] = pos;
      if (cand >= 0 && pos - cand < 65535 &&
        input[cand] === input[pos] && input[cand + 1] === input[pos + 1] &&
        input[cand + 2] === input[pos + 2] && input[cand + 3] === input[pos + 3]) {
        emitLiteral(nextEmit, pos - nextEmit);
        let matchLen = 4;
        while (pos + matchLen < len && input[cand + matchLen] === input[pos + matchLen]) { matchLen += 1; }
        emitCopy(pos - cand, matchLen);
        pos += matchLen;
        nextEmit = pos;
      } else {
        pos += 1;
      }
    }
    emitLiteral(nextEmit, len - nextEmit);
    return new Uint8Array(out);
  }

  async function decompressGzip(bytes) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This environment does not support built-in GZIP decompression.");
    }
    const ds = new DecompressionStream("gzip");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  // ==========================================================
  // Pure-JS Apache Parquet Engine (PAR1 + Thrift Compact)
  // Reader: UNCOMPRESSED, SNAPPY, GZIP (async)
  //         PLAIN, PLAIN_DICTIONARY, RLE_DICTIONARY, RLE (bool),
  //         DELTA_BINARY_PACKED, BYTE_STREAM_SPLIT,
  //         DATA_PAGE & DATA_PAGE_V2, nested schemas (def/rep levels),
  //         INT32/INT64/INT96/FLOAT/DOUBLE/BOOLEAN/BYTE_ARRAY/FIXED_LEN,
  //         DATE/TIME/TIMESTAMP/DECIMAL/UUID/UINT/INT/JSON/UTF8/BINARY
  // Writer: Spec-compliant field 9 data_page_offset, LogicalType +
  //         ConvertedType, Statistics.null_count, chunked row groups,
  //         optional SNAPPY compression
  // ==========================================================
  const T_STOP = 0, T_BOOL_TRUE = 1, T_BOOL_FALSE = 2, T_BYTE = 3, T_I16 = 4, T_I32 = 5, T_I64 = 6, T_DOUBLE = 7, T_BIN = 8, T_LIST = 9, T_SET = 10, T_MAP = 11, T_STRUCT = 12, T_UUID = 13;
  const PQ_BOOL = 0, PQ_INT32 = 1, PQ_INT64 = 2, PQ_INT96 = 3, PQ_FLOAT = 4, PQ_DOUBLE = 5, PQ_BYTE_ARRAY = 6, PQ_FIXED_LEN = 7;
  const PQ_REQ = 0, PQ_OPT = 1, PQ_REP = 2;
  const PQ_PLAIN = 0, PQ_PLAIN_DICT = 2, PQ_RLE = 3, PQ_DELTA_BP = 5, PQ_RLE_DICT = 8, PQ_BSS = 9;
  const PQ_UNCOMPRESSED = 0, PQ_SNAPPY = 1, PQ_GZIP = 2, PQ_LZ4_RAW = 7;
  const PQ_DATA_PAGE = 0, PQ_DICT_PAGE = 2, PQ_DATA_PAGE_V2 = 3;
  const CONV_UTF8 = 0, CONV_DECIMAL = 5, CONV_DATE = 6, CONV_TIME_MILLIS = 7, CONV_TIME_MICROS = 8,
    CONV_TS_MILLIS = 9, CONV_TS_MICROS = 10, CONV_UINT8 = 11, CONV_UINT16 = 12, CONV_UINT32 = 13,
    CONV_UINT64 = 14, CONV_JSON = 19;

  function CompactWriter() {
    this.buf = [];
    this.stack = [];
    this.lastId = 0;
  }
  CompactWriter.prototype.uvarint = function (n) {
    let v = typeof n === "bigint" ? n : BigInt(n);
    while (v >= 0x80n) { this.buf.push(Number((v & 0x7fn) | 0x80n)); v >>= 7n; }
    this.buf.push(Number(v));
  };
  CompactWriter.prototype.zigzag = function (n) {
    const v = BigInt(n);
    this.uvarint(v >= 0n ? v << 1n : ((-v) << 1n) - 1n);
  };
  CompactWriter.prototype.field = function (id, type) {
    const d = id - this.lastId;
    if (d > 0 && d <= 15) { this.buf.push((d << 4) | type); }
    else { this.buf.push(type); this.zigzag(id); }
    this.lastId = id;
  };
  CompactWriter.prototype.beginStruct = function () { this.stack.push(this.lastId); this.lastId = 0; };
  CompactWriter.prototype.endStruct = function () { this.buf.push(T_STOP); this.lastId = this.stack.pop(); };
  CompactWriter.prototype.bool = function (id, v) { this.field(id, v ? T_BOOL_TRUE : T_BOOL_FALSE); };
  CompactWriter.prototype.i32 = function (id, v) { this.field(id, T_I32); this.zigzag(v); };
  CompactWriter.prototype.i64 = function (id, v) { this.field(id, T_I64); this.zigzag(v); };
  CompactWriter.prototype.bin = function (id, bytes) {
    this.field(id, T_BIN);
    this.uvarint(bytes.length);
    for (let i = 0; i < bytes.length; i += 1) { this.buf.push(bytes[i]); }
  };
  CompactWriter.prototype.str = function (id, s) { this.bin(id, utf8Enc(s)); };
  CompactWriter.prototype.listHeader = function (id, elemType, len) {
    this.field(id, T_LIST);
    if (len <= 14) { this.buf.push((len << 4) | elemType); }
    else { this.buf.push(0xf0 | elemType); this.uvarint(len); }
  };
  CompactWriter.prototype.bytes = function () { return new Uint8Array(this.buf); };

  function CompactReader(bytes, offset) {
    this.bytes = bytes;
    this.pos = offset || 0;
  }
  CompactReader.prototype.u8 = function () { return this.bytes[this.pos++]; };
  CompactReader.prototype.uvarint = function () {
    let result = 0n, shift = 0n;
    while (true) {
      const b = BigInt(this.u8());
      result |= (b & 0x7fn) << shift;
      if ((b & 0x80n) === 0n) { return result; }
      shift += 7n;
    }
  };
  CompactReader.prototype.zigzag = function () {
    const n = this.uvarint();
    return (n & 1n) === 0n ? n >> 1n : -((n + 1n) >> 1n);
  };
  CompactReader.prototype.readBytes = function () {
    const len = Number(this.uvarint());
    const out = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  };
  CompactReader.prototype.skip = function (type) {
    if (type === T_BOOL_TRUE || type === T_BOOL_FALSE) { return; }
    if (type === T_BYTE) { this.pos += 1; return; }
    if (type === T_I16 || type === T_I32 || type === T_I64) { this.zigzag(); return; }
    if (type === T_DOUBLE) { this.pos += 8; return; }
    if (type === T_UUID) { this.pos += 16; return; }
    if (type === T_BIN) { const len = Number(this.uvarint()); this.pos += len; return; }
    if (type === T_STRUCT) { this.readStruct(function () { return false; }); return; }
    if (type === T_LIST || type === T_SET) {
      const h = this.u8();
      const elemType = h & 0x0f;
      const sz = (h >> 4) === 0x0f ? Number(this.uvarint()) : (h >> 4);
      for (let i = 0; i < sz; i += 1) { this.skip(elemType); }
      return;
    }
    if (type === T_MAP) {
      const sz = Number(this.uvarint());
      if (sz > 0) {
        const kv = this.u8();
        for (let i = 0; i < sz; i += 1) { this.skip(kv >> 4); this.skip(kv & 0x0f); }
      }
    }
  };
  CompactReader.prototype.readStruct = function (onField) {
    let lastId = 0;
    while (this.pos < this.bytes.length) {
      const h = this.u8();
      if (h === T_STOP) { break; }
      const type = h & 0x0f;
      const delta = h >> 4;
      const id = delta === 0 ? Number(this.zigzag()) : lastId + delta;
      lastId = id;
      const handled = onField(id, type, this);
      if (!handled) { this.skip(type); }
    }
  };

  function bitWidthForMax(maxVal) {
    if (maxVal <= 0) { return 0; }
    return 32 - Math.clz32(maxVal);
  }

  // Generic RLE / bit-packed hybrid decoder for any bitWidth 0..32
  function decodeRleBitPacked(bytes, start, end, bitWidth, count) {
    if (bitWidth === 0) {
      return { values: new Array(count).fill(0), nextOffset: start };
    }
    let pos = start;
    const values = [];
    const byteWidth = Math.ceil(bitWidth / 8);

    while (pos < end && values.length < count) {
      let hdr = 0;
      let shift = 0;
      while (pos < end) {
        const b = bytes[pos++];
        hdr |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) { break; }
        shift += 7;
      }
      if ((hdr & 1) === 1) {
        const numValues = (hdr >> 1) * 8;
        let bitPos = 0;
        const needBytes = Math.ceil((numValues * bitWidth) / 8);
        const startByte = pos;
        for (let i = 0; i < numValues && values.length < count; i += 1) {
          let v = 0;
          for (let b = 0; b < bitWidth; b += 1) {
            const absBit = bitPos + b;
            const byteIdx = startByte + (absBit >> 3);
            if (byteIdx < end && ((bytes[byteIdx] >> (absBit & 7)) & 1)) {
              v |= (1 << b);
            }
          }
          values.push(v >>> 0);
          bitPos += bitWidth;
        }
        pos = Math.min(end, startByte + needBytes);
      } else {
        const runLen = hdr >> 1;
        let val = 0;
        for (let b = 0; b < byteWidth; b += 1) {
          if (pos < end) { val |= bytes[pos++] << (b * 8); }
        }
        val = val >>> 0;
        for (let k = 0; k < runLen && values.length < count; k += 1) {
          values.push(val);
        }
      }
    }
    return { values: values, nextOffset: pos };
  }

  // DELTA_BINARY_PACKED decoder (Parquet encoding 5) for INT32 / INT64
  function decodeDeltaBinaryPacked(bytes, start, count, is64) {
    let pos = start;
    function readUleb() {
      let res = 0n, sh = 0n;
      while (true) {
        const b = BigInt(bytes[pos++]);
        res |= (b & 0x7fn) << sh;
        if ((b & 0x80n) === 0n) { return res; }
        sh += 7n;
      }
    }
    function readZigzag() {
      const n = readUleb();
      return (n & 1n) === 0n ? n >> 1n : -((n + 1n) >> 1n);
    }
    const blockSize = Number(readUleb());
    const miniblocksPerBlock = Number(readUleb());
    const totalValues = Number(readUleb());
    let firstVal = readZigzag();
    const vals = [];
    if (count > 0 && totalValues > 0) {
      vals.push(is64 ? firstVal : BigInt.asIntN(32, firstVal));
    }
    const valsPerMini = Math.floor(blockSize / miniblocksPerBlock);
    let lastVal = firstVal;

    while (vals.length < Math.min(count, totalValues)) {
      const minDelta = readZigzag();
      const bitWidths = [];
      for (let m = 0; m < miniblocksPerBlock; m += 1) { bitWidths.push(bytes[pos++]); }
      for (let m = 0; m < miniblocksPerBlock && vals.length < Math.min(count, totalValues); m += 1) {
        const bw = bitWidths[m];
        const blockBytes = (bw * valsPerMini) / 8;
        const blockStart = pos;
        let bitPos = 0;
        for (let k = 0; k < valsPerMini && vals.length < Math.min(count, totalValues); k += 1) {
          let delta = 0n;
          for (let b = 0; b < bw; b += 1) {
            const absBit = bitPos + b;
            if ((bytes[blockStart + (absBit >> 3)] >> (absBit & 7)) & 1) {
              delta |= 1n << BigInt(b);
            }
          }
          bitPos += bw;
          lastVal = lastVal + minDelta + delta;
          vals.push(is64 ? lastVal : BigInt.asIntN(32, lastVal));
        }
        pos += blockBytes;
      }
    }
    return { values: vals, nextOffset: pos };
  }

  function formatDecimalBigInt(unscaled, scale) {
    const neg = unscaled < 0n;
    const digits = (neg ? -unscaled : unscaled).toString();
    if (!scale || scale <= 0) { return (neg ? "-" : "") + digits; }
    if (digits.length <= scale) {
      return (neg ? "-" : "") + "0." + "0".repeat(scale - digits.length) + digits;
    }
    return (neg ? "-" : "") + digits.slice(0, digits.length - scale) + "." + digits.slice(digits.length - scale);
  }

  function bigEndianBytesToBigInt(arr) {
    if (!arr.length) { return 0n; }
    let res = 0n;
    const isNeg = (arr[0] & 0x80) !== 0;
    for (let i = 0; i < arr.length; i += 1) {
      res = (res << 8n) | BigInt(isNeg ? (arr[i] ^ 0xff) : arr[i]);
    }
    return isNeg ? -(res + 1n) : res;
  }

  function formatInt96Timestamp(bytes12) {
    const dv = new DataView(bytes12.buffer, bytes12.byteOffset, 12);
    const nanosOfDay = dv.getBigUint64(0, true);
    const julianDay = dv.getUint32(8, true);
    const unixMs = (BigInt(julianDay) - 2440588n) * 86400000n + (nanosOfDay / 1000000n);
    const d = new Date(Number(unixMs));
    return Number.isNaN(d.getTime()) ? String(julianDay) : d.toISOString();
  }

  function formatTimeMs(ms) {
    const total = Math.max(0, Number(ms));
    const h = Math.floor(total / 3600000);
    const m = Math.floor((total % 3600000) / 60000);
    const s = Math.floor((total % 60000) / 1000);
    const rem = total % 1000;
    const base = String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
    return rem ? base + "." + String(rem).padStart(3, "0") : base;
  }

  function formatLogicalValue(raw, colMeta) {
    if (raw === null || raw === undefined) { return null; }
    const ct = colMeta.converted;
    const lt = colMeta.logicalType;
    const phys = colMeta.type;

    if (phys === PQ_BOOL) { return Boolean(raw); }
    if (phys === PQ_INT96) { return formatInt96Timestamp(raw); }

    if (phys === PQ_FLOAT || phys === PQ_DOUBLE) {
      return Number.isFinite(raw) ? raw : String(raw);
    }

    if (phys === PQ_INT32 || phys === PQ_INT64) {
      const bi = BigInt(raw);
      if (ct === CONV_DATE || lt === "DATE") {
        const d = new Date(Number(bi) * 86400000);
        return Number.isNaN(d.getTime()) ? bi.toString() : d.toISOString().slice(0, 10);
      }
      if (ct === CONV_TIME_MILLIS || (lt === "TIME" && colMeta.timeUnit === "MILLIS")) {
        return formatTimeMs(bi);
      }
      if (ct === CONV_TIME_MICROS || (lt === "TIME" && colMeta.timeUnit === "MICROS")) {
        return formatTimeMs(bi / 1000n);
      }
      if (lt === "TIME" && colMeta.timeUnit === "NANOS") {
        return formatTimeMs(bi / 1000000n);
      }
      if (ct === CONV_TS_MILLIS || (lt === "TIMESTAMP" && colMeta.timeUnit === "MILLIS")) {
        const d = new Date(Number(bi));
        return Number.isNaN(d.getTime()) ? bi.toString() : d.toISOString();
      }
      if (ct === CONV_TS_MICROS || (lt === "TIMESTAMP" && colMeta.timeUnit === "MICROS")) {
        const d = new Date(Number(bi / 1000n));
        return Number.isNaN(d.getTime()) ? bi.toString() : d.toISOString();
      }
      if (lt === "TIMESTAMP" && colMeta.timeUnit === "NANOS") {
        const d = new Date(Number(bi / 1000000n));
        return Number.isNaN(d.getTime()) ? bi.toString() : d.toISOString();
      }
      if (ct === CONV_DECIMAL || lt === "DECIMAL") {
        return formatDecimalBigInt(bi, colMeta.scale || 0);
      }
      if (phys === PQ_INT32 && (ct === CONV_UINT8 || ct === CONV_UINT16 || ct === CONV_UINT32 || (lt === "INTEGER" && colMeta.isSigned === false))) {
        return Number(BigInt.asUintN(32, bi));
      }
      if (phys === PQ_INT64 && (ct === CONV_UINT64 || (lt === "INTEGER" && colMeta.isSigned === false))) {
        const u = BigInt.asUintN(64, bi);
        return u <= 9007199254740991n ? Number(u) : u.toString();
      }
      if (bi >= -9007199254740991n && bi <= 9007199254740991n) { return Number(bi); }
      return bi.toString();
    }

    // BYTE_ARRAY or FIXED_LEN_BYTE_ARRAY
    const b = raw;
    if ((lt === "UUID" || phys === PQ_FIXED_LEN) && b.length === 16 && lt === "UUID") {
      const hex = Array.from(b).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
      return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
    }
    if (ct === CONV_DECIMAL || lt === "DECIMAL") {
      return formatDecimalBigInt(bigEndianBytesToBigInt(b), colMeta.scale || 0);
    }
    if (ct === CONV_JSON || lt === "JSON") {
      const txt = utf8Dec(b);
      try { return JSON.parse(txt); } catch (_e) { return txt; }
    }
    if (ct === CONV_UTF8 || lt === "STRING" || ct === 4) {
      return utf8Dec(b);
    }
    const asText = utf8DecFatal(b);
    if (asText !== null) { return asText; }
    return "base64:" + bytesToBase64(b);
  }

  function decodePlainSlice(bytes, start, count, colMeta) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset);
    const out = [];
    let pos = start;
    if (colMeta.type === PQ_BOOL) {
      for (let i = 0; i < count; i += 1) {
        out.push(((bytes[pos + (i >> 3)] >> (i & 7)) & 1) === 1);
      }
      return { values: out, nextOffset: pos + Math.ceil(count / 8) };
    }
    if (colMeta.type === PQ_INT32) {
      for (let i = 0; i < count; i += 1) { out.push(dv.getInt32(pos, true)); pos += 4; }
    } else if (colMeta.type === PQ_INT64) {
      for (let i = 0; i < count; i += 1) { out.push(dv.getBigInt64(pos, true)); pos += 8; }
    } else if (colMeta.type === PQ_INT96) {
      for (let i = 0; i < count; i += 1) { out.push(bytes.subarray(pos, pos + 12)); pos += 12; }
    } else if (colMeta.type === PQ_FLOAT) {
      for (let i = 0; i < count; i += 1) { out.push(dv.getFloat32(pos, true)); pos += 4; }
    } else if (colMeta.type === PQ_DOUBLE) {
      for (let i = 0; i < count; i += 1) { out.push(dv.getFloat64(pos, true)); pos += 8; }
    } else if (colMeta.type === PQ_FIXED_LEN) {
      const fl = colMeta.typeLength || 0;
      for (let i = 0; i < count; i += 1) { out.push(bytes.subarray(pos, pos + fl)); pos += fl; }
    } else {
      for (let i = 0; i < count; i += 1) {
        const slen = dv.getUint32(pos, true); pos += 4;
        out.push(bytes.subarray(pos, pos + slen)); pos += slen;
      }
    }
    return { values: out, nextOffset: pos };
  }

  function decodeByteStreamSplit(bytes, start, count, colMeta) {
    const k = (colMeta.type === PQ_FLOAT || colMeta.type === PQ_INT32) ? 4 : 8;
    const out = [];
    const tmp = new Uint8Array(k);
    const dv = new DataView(tmp.buffer);
    for (let i = 0; i < count; i += 1) {
      for (let b = 0; b < k; b += 1) { tmp[b] = bytes[start + b * count + i]; }
      if (colMeta.type === PQ_FLOAT) { out.push(dv.getFloat32(0, true)); }
      else if (colMeta.type === PQ_DOUBLE) { out.push(dv.getFloat64(0, true)); }
      else if (colMeta.type === PQ_INT32) { out.push(dv.getInt32(0, true)); }
      else { out.push(dv.getBigInt64(0, true)); }
    }
    return out;
  }

  function buildLeafSchemas(schemaElements) {
    const leaves = [];
    let idx = 0;
    function walk(pathPrefix, maxDef, maxRep, isRoot) {
      const el = schemaElements[idx++];
      if (!el) { return; }
      const rep = el.rep === undefined ? PQ_REQ : el.rep;
      const myDef = isRoot ? maxDef : maxDef + (rep !== PQ_REQ ? 1 : 0);
      const myRep = isRoot ? maxRep : maxRep + (rep === PQ_REP ? 1 : 0);
      const path = isRoot ? "" : (pathPrefix ? pathPrefix + "." + el.name : el.name);
      if (el.numChildren !== undefined && el.numChildren > 0 && el.type === undefined) {
        for (let c = 0; c < el.numChildren; c += 1) { walk(path, myDef, myRep, false); }
      } else if (el.type !== undefined) {
        el.path = path;
        el.maxDef = myDef;
        el.maxRep = myRep;
        leaves.push(el);
      }
    }
    if (schemaElements.length) { walk("", 0, 0, true); }
    return leaves;
  }

  function parseParquetFooter(bytes) {
    if (bytes.length < 12) { throw new Error("File is too small to be a valid Parquet file."); }
    const startMagic = utf8Dec(bytes.subarray(0, 4));
    const endMagic = utf8Dec(bytes.subarray(bytes.length - 4));
    if (startMagic !== "PAR1" || endMagic !== "PAR1") {
      throw new Error("Invalid Parquet file (missing PAR1 magic bytes).");
    }
    const footerLen = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 8, 4).getUint32(0, true);
    const footerStart = bytes.length - 8 - footerLen;
    if (footerStart < 4 || footerStart >= bytes.length - 8) {
      throw new Error("Corrupt Parquet footer length.");
    }
    const r = new CompactReader(bytes, footerStart);
    const schema = [];
    let numRows = 0;
    let version = 1;
    let createdBy = "";
    const rowGroups = [];

    r.readStruct(function (id, _type, rd) {
      if (id === 1) { version = Number(rd.zigzag()); return true; }
      if (id === 6) { createdBy = utf8Dec(rd.readBytes()); return true; }
      if (id === 2) {
        const h = rd.u8();
        const sz = (h >> 4) === 0x0f ? Number(rd.uvarint()) : (h >> 4);
        for (let i = 0; i < sz; i += 1) {
          const se = {};
          rd.readStruct(function (sid, _st, srd) {
            if (sid === 1) { se.type = Number(srd.zigzag()); return true; }
            if (sid === 2) { se.typeLength = Number(srd.zigzag()); return true; }
            if (sid === 3) { se.rep = Number(srd.zigzag()); return true; }
            if (sid === 4) { se.name = utf8Dec(srd.readBytes()); return true; }
            if (sid === 5) { se.numChildren = Number(srd.zigzag()); return true; }
            if (sid === 6) { se.converted = Number(srd.zigzag()); return true; }
            if (sid === 7) { se.scale = Number(srd.zigzag()); return true; }
            if (sid === 8) { se.precision = Number(srd.zigzag()); return true; }
            if (sid === 10) {
              srd.readStruct(function (lid, _lt, lrd) {
                if (lid === 1) { se.logicalType = "STRING"; lrd.skip(T_STRUCT); return true; }
                if (lid === 5) {
                  se.logicalType = "DECIMAL";
                  lrd.readStruct(function (did, _dt, drd) {
                    if (did === 1) { se.scale = Number(drd.zigzag()); return true; }
                    if (did === 2) { se.precision = Number(drd.zigzag()); return true; }
                    return false;
                  });
                  return true;
                }
                if (lid === 6) { se.logicalType = "DATE"; lrd.skip(T_STRUCT); return true; }
                if (lid === 7 || lid === 8) {
                  se.logicalType = lid === 7 ? "TIME" : "TIMESTAMP";
                  lrd.readStruct(function (tid, _tt, trd) {
                    if (tid === 2) {
                      trd.readStruct(function (uid, _ut, urd) {
                        if (uid === 1) { se.timeUnit = "MILLIS"; }
                        else if (uid === 2) { se.timeUnit = "MICROS"; }
                        else if (uid === 3) { se.timeUnit = "NANOS"; }
                        urd.skip(T_STRUCT);
                        return true;
                      });
                      return true;
                    }
                    return false;
                  });
                  return true;
                }
                if (lid === 10) {
                  se.logicalType = "INTEGER";
                  lrd.readStruct(function (iid, itype, ird) {
                    if (iid === 1) { se.bitWidth = ird.u8(); return true; }
                    if (iid === 2) { se.isSigned = itype === T_BOOL_TRUE; return true; }
                    return false;
                  });
                  return true;
                }
                if (lid === 12) { se.logicalType = "JSON"; lrd.skip(T_STRUCT); return true; }
                if (lid === 14) { se.logicalType = "UUID"; lrd.skip(T_STRUCT); return true; }
                return false;
              });
              return true;
            }
            return false;
          });
          schema.push(se);
        }
        return true;
      }
      if (id === 3) { numRows = Number(rd.zigzag()); return true; }
      if (id === 4) {
        const h = rd.u8();
        const sz = (h >> 4) === 0x0f ? Number(rd.uvarint()) : (h >> 4);
        for (let i = 0; i < sz; i += 1) {
          const rg = { cols: [] };
          rd.readStruct(function (rid, _rt, rrd) {
            if (rid === 1) {
              const ch = rrd.u8();
              const csz = (ch >> 4) === 0x0f ? Number(rrd.uvarint()) : (ch >> 4);
              for (let j = 0; j < csz; j += 1) {
                const col = {};
                rrd.readStruct(function (cid, _ct, crd) {
                  if (cid === 3) {
                    crd.readStruct(function (mid, _mt, mrd) {
                      if (mid === 1) { col.type = Number(mrd.zigzag()); return true; }
                      if (mid === 2) {
                        const eh = mrd.u8();
                        const esz = (eh >> 4) === 0x0f ? Number(mrd.uvarint()) : (eh >> 4);
                        col.encodings = [];
                        for (let ek = 0; ek < esz; ek += 1) { col.encodings.push(Number(mrd.zigzag())); }
                        return true;
                      }
                      if (mid === 4) { col.codec = Number(mrd.zigzag()); return true; }
                      if (mid === 5) { col.numValues = Number(mrd.zigzag()); return true; }
                      if (mid === 6) { col.totalUncomp = Number(mrd.zigzag()); return true; }
                      if (mid === 7) { col.totalComp = Number(mrd.zigzag()); return true; }
                      if (mid === 9) { col.dataPageOffset = Number(mrd.zigzag()); return true; }
                      if (mid === 10) { col.legacyDataPageOffset = Number(mrd.zigzag()); return true; }
                      if (mid === 11) { col.dictPageOffset = Number(mrd.zigzag()); return true; }
                      if (mid === 12) {
                        mrd.readStruct(function (stid, _stt, strd) {
                          if (stid === 3) { col.nullCount = Number(strd.zigzag()); return true; }
                          return false;
                        });
                        return true;
                      }
                      return false;
                    });
                    return true;
                  }
                  return false;
                });
                if (col.dataPageOffset === undefined && col.legacyDataPageOffset !== undefined) {
                  col.dataPageOffset = col.legacyDataPageOffset;
                }
                rg.cols.push(col);
              }
              return true;
            }
            if (rid === 2) { rg.totalByteSize = Number(rrd.zigzag()); return true; }
            if (rid === 3) { rg.numRows = Number(rrd.zigzag()); return true; }
            return false;
          });
          rowGroups.push(rg);
        }
        return true;
      }
      return false;
    });

    return {
      leafCols: buildLeafSchemas(schema),
      numRows: numRows,
      rowGroups: rowGroups,
      version: version,
      createdBy: createdBy,
      fileSize: bytes.length
    };
  }

  function lz4RawDecompress(input, uncompSize) {
    const out = new Uint8Array(uncompSize);
    let ip = 0;
    let op = 0;
    const iLen = input.length;
    while (ip < iLen) {
      const token = input[ip++];
      let litLen = token >>> 4;
      if (litLen === 15) {
        while (ip < iLen) {
          const b = input[ip++];
          litLen += b;
          if (b !== 255) { break; }
        }
      }
      if (ip + litLen > iLen || op + litLen > uncompSize) {
        throw new Error("Corrupt LZ4_RAW literal length.");
      }
      out.set(input.subarray(ip, ip + litLen), op);
      ip += litLen;
      op += litLen;
      if (ip >= iLen) { break; }
      if (ip + 2 > iLen) { throw new Error("Corrupt LZ4_RAW offset."); }
      const offset = input[ip] | (input[ip + 1] << 8);
      ip += 2;
      if (offset === 0 || offset > op) { throw new Error("Corrupt LZ4_RAW match offset."); }
      let matchLen = (token & 0x0f) + 4;
      if ((token & 0x0f) === 15) {
        while (ip < iLen) {
          const b = input[ip++];
          matchLen += b;
          if (b !== 255) { break; }
        }
      }
      if (op + matchLen > uncompSize) { throw new Error("Corrupt LZ4_RAW match length."); }
      for (let k = 0; k < matchLen; k += 1) {
        out[op] = out[op - offset];
        op += 1;
      }
    }
    return op === uncompSize ? out : out.subarray(0, op);
  }

  function physTypeName(t) {
    return ({ 0: "BOOLEAN", 1: "INT32", 2: "INT64", 3: "INT96", 4: "FLOAT", 5: "DOUBLE", 6: "BYTE_ARRAY", 7: "FIXED_LEN_BYTE_ARRAY" })[t] || String(t);
  }

  function repTypeName(r) {
    return ({ 0: "REQUIRED", 1: "OPTIONAL", 2: "REPEATED" })[r === undefined ? 0 : r] || String(r);
  }

  function convTypeName(c) {
    return ({ 0: "UTF8", 1: "MAP", 3: "LIST", 4: "ENUM", 5: "DECIMAL", 6: "DATE", 7: "TIME_MILLIS", 8: "TIME_MICROS", 9: "TIMESTAMP_MILLIS", 10: "TIMESTAMP_MICROS", 11: "UINT_8", 12: "UINT_16", 13: "UINT_32", 14: "UINT_64", 15: "INT_8", 16: "INT_16", 17: "INT_32", 18: "INT_64", 19: "JSON", 20: "BSON" })[c] || "";
  }

  function inspectParquet(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const meta = parseParquetFooter(bytes);
    const columns = meta.leafCols.map(function (leaf, ci) {
      const codecs = new Set();
      const encodings = new Set();
      let totalComp = 0;
      let totalUncomp = 0;
      let nullCount = 0;
      let hasNullCount = false;
      meta.rowGroups.forEach(function (rg) {
        const col = rg.cols[ci];
        if (!col) { return; }
        codecs.add(codecName(col.codec));
        (col.encodings || []).forEach(function (e) { encodings.add(encName(e)); });
        totalComp += col.totalComp || 0;
        totalUncomp += col.totalUncomp || 0;
        if (col.nullCount !== undefined) { nullCount += col.nullCount; hasNullCount = true; }
      });
      let logical = leaf.logicalType || convTypeName(leaf.converted) || "";
      if (logical === "DECIMAL" && leaf.precision !== undefined) {
        logical = "DECIMAL(" + leaf.precision + "," + (leaf.scale || 0) + ")";
      } else if ((logical === "TIME" || logical === "TIMESTAMP") && leaf.timeUnit) {
        logical += "_" + leaf.timeUnit;
      }
      if (leaf.type === PQ_FIXED_LEN && leaf.typeLength) {
        logical = (logical ? logical + " " : "") + "[" + leaf.typeLength + "B]";
      }
      return {
        name: leaf.path,
        physicalType: physTypeName(leaf.type),
        logicalType: logical || "—",
        repetition: repTypeName(leaf.rep),
        codec: Array.from(codecs).join(", ") || "—",
        encodings: Array.from(encodings).join(", ") || "—",
        nullCount: hasNullCount ? nullCount : null,
        compressedBytes: totalComp,
        uncompressedBytes: totalUncomp
      };
    });
    return {
      version: meta.version,
      numRows: meta.numRows,
      numRowGroups: meta.rowGroups.length,
      fileSize: meta.fileSize,
      createdBy: meta.createdBy || "Unknown",
      columns: columns
    };
  }

  function codecName(c) {
    return ({ 0: "UNCOMPRESSED", 1: "SNAPPY", 2: "GZIP", 3: "LZO", 4: "BROTLI", 5: "LZ4", 6: "ZSTD", 7: "LZ4_RAW" })[c] || ("codec " + c);
  }

  function decompressPageSync(slice, codec, uncompSize) {
    if (codec === PQ_UNCOMPRESSED) { return slice; }
    if (codec === PQ_SNAPPY) { return snappyDecompress(slice); }
    if (codec === PQ_LZ4_RAW) { return lz4RawDecompress(slice, uncompSize); }
    if (codec === PQ_GZIP) {
      throw new Error("GZIP_ASYNC_NEEDED");
    }
    throw new Error("Parquet compression " + codecName(codec) + " is not supported offline (supported: UNCOMPRESSED, SNAPPY, GZIP, LZ4_RAW).");
  }

  async function decompressPageAsync(slice, codec, uncompSize) {
    if (codec === PQ_UNCOMPRESSED) { return slice; }
    if (codec === PQ_SNAPPY) { return snappyDecompress(slice); }
    if (codec === PQ_LZ4_RAW) { return lz4RawDecompress(slice, uncompSize); }
    if (codec === PQ_GZIP) { return await decompressGzip(slice); }
    throw new Error("Parquet compression " + codecName(codec) + " is not supported offline (supported: UNCOMPRESSED, SNAPPY, GZIP, LZ4_RAW).");
  }

  function decodeDataPageBody(pageBytes, ph, leaf, dict, colMeta) {
    const isV2 = ph.type === PQ_DATA_PAGE_V2;
    let pos = 0;
    let repLevels = null;
    let defLevels = null;
    const maxRep = leaf.maxRep || 0;
    const maxDef = leaf.maxDef || 0;
    const repBw = bitWidthForMax(maxRep);
    const defBw = bitWidthForMax(maxDef);

    if (isV2) {
      if (maxRep > 0 && ph.repLen > 0) {
        repLevels = decodeRleBitPacked(pageBytes, pos, pos + ph.repLen, repBw, ph.numValues).values;
        pos += ph.repLen;
      }
      if (maxDef > 0 && ph.defLen > 0) {
        defLevels = decodeRleBitPacked(pageBytes, pos, pos + ph.defLen, defBw, ph.numValues).values;
        pos += ph.defLen;
      }
    } else {
      const dv = new DataView(pageBytes.buffer, pageBytes.byteOffset);
      if (maxRep > 0) {
        const rl = dv.getUint32(pos, true);
        repLevels = decodeRleBitPacked(pageBytes, pos + 4, pos + 4 + rl, repBw, ph.numValues).values;
        pos += 4 + rl;
      }
      if (maxDef > 0) {
        const dl = dv.getUint32(pos, true);
        defLevels = decodeRleBitPacked(pageBytes, pos + 4, pos + 4 + dl, defBw, ph.numValues).values;
        pos += 4 + dl;
      }
    }

    let nonNullCount = 0;
    if (defLevels) {
      for (let i = 0; i < ph.numValues; i += 1) { if (defLevels[i] === maxDef) { nonNullCount += 1; } }
    } else {
      nonNullCount = ph.numValues;
    }

    let decodedNonNull = [];
    if (nonNullCount > 0) {
      if (ph.encoding === PQ_PLAIN) {
        decodedNonNull = decodePlainSlice(pageBytes, pos, nonNullCount, leaf).values;
      } else if (ph.encoding === PQ_PLAIN_DICT || ph.encoding === PQ_RLE_DICT) {
        if (!dict) { throw new Error("Dictionary-encoded Parquet page missing its dictionary page."); }
        const bw = pageBytes[pos++];
        const indices = decodeRleBitPacked(pageBytes, pos, pageBytes.length, bw, nonNullCount).values;
        decodedNonNull = indices.map(function (ix) { return dict[ix]; });
      } else if (ph.encoding === PQ_RLE && leaf.type === PQ_BOOL) {
        const dv = new DataView(pageBytes.buffer, pageBytes.byteOffset);
        const rleLen = dv.getUint32(pos, true);
        const rleVals = decodeRleBitPacked(pageBytes, pos + 4, pos + 4 + rleLen, 1, nonNullCount).values;
        decodedNonNull = rleVals.map(function (x) { return x === 1; });
      } else if (ph.encoding === PQ_DELTA_BP && (leaf.type === PQ_INT32 || leaf.type === PQ_INT64)) {
        const dVals = decodeDeltaBinaryPacked(pageBytes, pos, nonNullCount, leaf.type === PQ_INT64).values;
        decodedNonNull = dVals.map(function (b) { return leaf.type === PQ_INT32 ? Number(b) : b; });
      } else if (ph.encoding === PQ_BSS) {
        decodedNonNull = decodeByteStreamSplit(pageBytes, pos, nonNullCount, leaf);
      } else {
        throw new Error("Unsupported Parquet page encoding " + ph.encoding + " for column " + leaf.path + ".");
      }
    }

    const out = [];
    let ni = 0;
    for (let i = 0; i < ph.numValues; i += 1) {
      const def = defLevels ? defLevels[i] : maxDef;
      const rep = repLevels ? repLevels[i] : 0;
      const val = def === maxDef ? formatLogicalValue(decodedNonNull[ni++], leaf) : null;
      out.push({ val: val, rep: rep });
    }
    return out;
  }

  function parsePageHeader(bytes, offset) {
    const pr = new CompactReader(bytes, offset);
    const ph = { isCompressed: true };
    pr.readStruct(function (pid, _pt, prd) {
      if (pid === 1) { ph.type = Number(prd.zigzag()); return true; }
      if (pid === 2) { ph.uncompSize = Number(prd.zigzag()); return true; }
      if (pid === 3) { ph.compSize = Number(prd.zigzag()); return true; }
      if (pid === 5) {
        prd.readStruct(function (did, _dt, drd) {
          if (did === 1) { ph.numValues = Number(drd.zigzag()); return true; }
          if (did === 2) { ph.encoding = Number(drd.zigzag()); return true; }
          return false;
        });
        return true;
      }
      if (pid === 7) {
        prd.readStruct(function (did, _dt, drd) {
          if (did === 1) { ph.numValues = Number(drd.zigzag()); return true; }
          if (did === 2) { ph.encoding = Number(drd.zigzag()); return true; }
          return false;
        });
        return true;
      }
      if (pid === 8) {
        prd.readStruct(function (did, dtype, drd) {
          if (did === 1) { ph.numValues = Number(drd.zigzag()); return true; }
          if (did === 2) { ph.numNulls = Number(drd.zigzag()); return true; }
          if (did === 3) { ph.numRows = Number(drd.zigzag()); return true; }
          if (did === 4) { ph.encoding = Number(drd.zigzag()); return true; }
          if (did === 5) { ph.defLen = Number(drd.zigzag()); return true; }
          if (did === 6) { ph.repLen = Number(drd.zigzag()); return true; }
          if (did === 7) { ph.isCompressed = (dtype === T_BOOL_TRUE); return true; }
          return false;
        });
        return true;
      }
      return false;
    });
    return { ph: ph, nextPos: pr.pos };
  }

  function finalizeParquetRows(leafCols, colEntries, numRows, seenCodecs, seenEncodings) {
    const headers = dedupeHeaders(leafCols.map(function (s) { return s.path; }));
    const colRows = leafCols.map(function (leaf, ci) {
      const entries = colEntries[ci];
      if (!leaf.maxRep) {
        return entries.map(function (e) { return e.val; });
      }
      // Group repeated values into arrays per row (rep === 0 starts a new row)
      const grouped = [];
      let cur = null;
      entries.forEach(function (e) {
        if (e.rep === 0) {
          if (cur !== null) { grouped.push(cur); }
          cur = e.val === null ? [] : [e.val];
        } else if (cur !== null && e.val !== null) {
          cur.push(e.val);
        }
      });
      if (cur !== null) { grouped.push(cur); }
      return grouped;
    });

    const objects = [];
    const rows = [];
    for (let rIdx = 0; rIdx < numRows; rIdx += 1) {
      const obj = {};
      const row = [];
      headers.forEach(function (h, ci) {
        const v = colRows[ci][rIdx] !== undefined ? colRows[ci][rIdx] : null;
        obj[h] = v;
        row.push(cellToText(v));
      });
      objects.push(obj);
      rows.push(row);
    }
    const info = [];
    if (seenCodecs.size) { info.push("Parquet codec: " + Array.from(seenCodecs).join(", ")); }
    if (seenEncodings.size) { info.push("Encoding: " + Array.from(seenEncodings).join(", ")); }
    return { headers: headers, rows: rows, objects: objects, metaInfo: info };
  }

  function encName(e) {
    return ({ 0: "PLAIN", 2: "PLAIN_DICT", 3: "RLE", 5: "DELTA_BP", 8: "RLE_DICT", 9: "BYTE_STREAM_SPLIT" })[e] || ("ENC_" + e);
  }

  function readParquet(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const meta = parseParquetFooter(bytes);
    const leafCols = meta.leafCols;
    const colEntries = leafCols.map(function () { return []; });
    const seenCodecs = new Set();
    const seenEncodings = new Set();

    meta.rowGroups.forEach(function (rg) {
      rg.cols.forEach(function (col, ci) {
        const leaf = leafCols[ci];
        seenCodecs.add(codecName(col.codec));
        let pos = col.dictPageOffset !== undefined && col.dictPageOffset > 0 && col.dictPageOffset < col.dataPageOffset
          ? col.dictPageOffset
          : col.dataPageOffset;
        let dict = null;
        let readCount = 0;
        const target = col.numValues;

        while (readCount < target && pos < bytes.length) {
          const hRes = parsePageHeader(bytes, pos);
          const ph = hRes.ph;
          pos = hRes.nextPos;
          const rawSlice = bytes.subarray(pos, pos + ph.compSize);
          pos += ph.compSize;

          if (ph.type === PQ_DICT_PAGE) {
            const dBytes = decompressPageSync(rawSlice, col.codec, ph.uncompSize);
            dict = decodePlainSlice(dBytes, 0, ph.numValues, leaf).values;
            continue;
          }
          if (ph.type !== PQ_DATA_PAGE && ph.type !== PQ_DATA_PAGE_V2) { continue; }
          seenEncodings.add(encName(ph.encoding));

          let pageBytes;
          if (ph.type === PQ_DATA_PAGE_V2 && ph.isCompressed && col.codec !== PQ_UNCOMPRESSED) {
            const lvlLen = (ph.repLen || 0) + (ph.defLen || 0);
            const lvls = rawSlice.subarray(0, lvlLen);
            const dataPart = decompressPageSync(rawSlice.subarray(lvlLen), col.codec, ph.uncompSize - lvlLen);
            pageBytes = concatUint8([lvls, dataPart]);
          } else if (ph.type === PQ_DATA_PAGE_V2) {
            pageBytes = rawSlice;
          } else {
            pageBytes = decompressPageSync(rawSlice, col.codec, ph.uncompSize);
          }

          const items = decodeDataPageBody(pageBytes, ph, leaf, dict, col);
          for (let k = 0; k < items.length; k += 1) { colEntries[ci].push(items[k]); }
          readCount += ph.numValues;
        }
      });
    });

    return finalizeParquetRows(leafCols, colEntries, meta.numRows, seenCodecs, seenEncodings);
  }

  async function readParquetAsync(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const meta = parseParquetFooter(bytes);
    const leafCols = meta.leafCols;
    const colEntries = leafCols.map(function () { return []; });
    const seenCodecs = new Set();
    const seenEncodings = new Set();

    for (let rgi = 0; rgi < meta.rowGroups.length; rgi += 1) {
      const rg = meta.rowGroups[rgi];
      for (let ci = 0; ci < rg.cols.length; ci += 1) {
        const col = rg.cols[ci];
        const leaf = leafCols[ci];
        seenCodecs.add(codecName(col.codec));
        let pos = col.dictPageOffset !== undefined && col.dictPageOffset > 0 && col.dictPageOffset < col.dataPageOffset
          ? col.dictPageOffset
          : col.dataPageOffset;
        let dict = null;
        let readCount = 0;
        const target = col.numValues;

        while (readCount < target && pos < bytes.length) {
          const hRes = parsePageHeader(bytes, pos);
          const ph = hRes.ph;
          pos = hRes.nextPos;
          const rawSlice = bytes.subarray(pos, pos + ph.compSize);
          pos += ph.compSize;

          if (ph.type === PQ_DICT_PAGE) {
            const dBytes = await decompressPageAsync(rawSlice, col.codec, ph.uncompSize);
            dict = decodePlainSlice(dBytes, 0, ph.numValues, leaf).values;
            continue;
          }
          if (ph.type !== PQ_DATA_PAGE && ph.type !== PQ_DATA_PAGE_V2) { continue; }
          seenEncodings.add(encName(ph.encoding));

          let pageBytes;
          if (ph.type === PQ_DATA_PAGE_V2 && ph.isCompressed && col.codec !== PQ_UNCOMPRESSED) {
            const lvlLen = (ph.repLen || 0) + (ph.defLen || 0);
            const lvls = rawSlice.subarray(0, lvlLen);
            const dataPart = await decompressPageAsync(rawSlice.subarray(lvlLen), col.codec, ph.uncompSize - lvlLen);
            pageBytes = concatUint8([lvls, dataPart]);
          } else if (ph.type === PQ_DATA_PAGE_V2) {
            pageBytes = rawSlice;
          } else {
            pageBytes = await decompressPageAsync(rawSlice, col.codec, ph.uncompSize);
          }

          const items = decodeDataPageBody(pageBytes, ph, leaf, dict, col);
          for (let k = 0; k < items.length; k += 1) { colEntries[ci].push(items[k]); }
          readCount += ph.numValues;
        }
      }
    }

    return finalizeParquetRows(leafCols, colEntries, meta.numRows, seenCodecs, seenEncodings);
  }

  function inferParquetColumnType(values) {
    let has = false, allBool = true, allInt32 = true, allInt64 = true, allFloat = true, allDate = true, allTs = true, allJson = true;
    for (let i = 0; i < values.length; i += 1) {
      const v = values[i];
      if (v === null || v === undefined || v === "") { continue; }
      const s = typeof v === "object" ? JSON.stringify(v) : String(v).trim();
      has = true;
      if (s !== "true" && s !== "false") { allBool = false; }
      if (!INT_RE.test(s)) {
        allInt32 = false; allInt64 = false;
      } else {
        try {
          const b = BigInt(s);
          if (b < -2147483648n || b > 2147483647n) { allInt32 = false; }
          if (b < -9223372036854775808n || b > 9223372036854775807n) { allInt64 = false; }
        } catch (_e) { allInt32 = false; allInt64 = false; }
      }
      if (!NUM_RE.test(s) || !Number.isFinite(Number(s))) { allFloat = false; }
      if (!ISO_DATE_RE.test(s) || Number.isNaN(Date.parse(s + "T00:00:00Z"))) { allDate = false; }
      if (!ISO_TS_RE.test(s) || Number.isNaN(Date.parse(s.includes("T") ? s : s.replace(" ", "T") + "Z"))) { allTs = false; }
      if (!(typeof v === "object" || ((s.startsWith("{") && s.endsWith("}")) || (s.startsWith("[") && s.endsWith("]"))))) { allJson = false; }
    }
    if (!has) { return { type: PQ_BYTE_ARRAY, converted: CONV_UTF8, logical: "STRING" }; }
    if (allBool) { return { type: PQ_BOOL, converted: null, logical: null }; }
    if (allInt32) { return { type: PQ_INT32, converted: null, logical: null }; }
    if (allInt64) { return { type: PQ_INT64, converted: null, logical: null }; }
    if (allFloat) { return { type: PQ_DOUBLE, converted: null, logical: null }; }
    if (allDate) { return { type: PQ_INT32, converted: CONV_DATE, logical: "DATE" }; }
    if (allTs) { return { type: PQ_INT64, converted: CONV_TS_MICROS, logical: "TIMESTAMP" }; }
    if (allJson) { return { type: PQ_BYTE_ARRAY, converted: CONV_JSON, logical: "JSON" }; }
    return { type: PQ_BYTE_ARRAY, converted: CONV_UTF8, logical: "STRING" };
  }

  function encodeDefLevels(isPresent) {
    const n = isPresent.length;
    if (n === 0) { return new Uint8Array(4); }
    const totalGroups = Math.ceil(n / 8);
    const body = [];
    // Split into spec-friendly runs of at most 63 groups (504 values)
    let gDone = 0;
    while (gDone < totalGroups) {
      const groups = Math.min(63, totalGroups - gDone);
      body.push((groups << 1) | 1);
      for (let g = 0; g < groups; g += 1) {
        let byte = 0;
        for (let b = 0; b < 8; b += 1) {
          const idx = (gDone + g) * 8 + b;
          if (idx < n && isPresent[idx]) { byte |= (1 << b); }
        }
        body.push(byte);
      }
      gDone += groups;
    }
    const out = new Uint8Array(4 + body.length);
    new DataView(out.buffer).setUint32(0, body.length, true);
    out.set(body, 4);
    return out;
  }

  function encodePlainValues(values, isPresent, info) {
    const nonNull = [];
    for (let i = 0; i < values.length; i += 1) { if (isPresent[i]) { nonNull.push(values[i]); } }

    if (info.type === PQ_BOOL) {
      const out = new Uint8Array(Math.ceil(nonNull.length / 8));
      for (let i = 0; i < nonNull.length; i += 1) {
        if (String(nonNull[i]).trim() === "true") { out[i >> 3] |= (1 << (i & 7)); }
      }
      return out;
    }
    if (info.type === PQ_INT32) {
      const out = new Uint8Array(nonNull.length * 4);
      const dv = new DataView(out.buffer);
      for (let i = 0; i < nonNull.length; i += 1) {
        const s = String(nonNull[i]).trim();
        const val = info.logical === "DATE" ? Math.round(Date.parse(s + "T00:00:00Z") / 86400000) : Number(s);
        dv.setInt32(i * 4, val | 0, true);
      }
      return out;
    }
    if (info.type === PQ_INT64) {
      const out = new Uint8Array(nonNull.length * 8);
      const dv = new DataView(out.buffer);
      for (let i = 0; i < nonNull.length; i += 1) {
        const s = String(nonNull[i]).trim();
        if (info.logical === "TIMESTAMP") {
          const iso = s.includes("T") ? s : s.replace(" ", "T");
          const withTz = /(Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : iso + "Z";
          dv.setBigInt64(i * 8, BigInt(Date.parse(withTz)) * 1000n, true);
        } else {
          dv.setBigInt64(i * 8, BigInt(s), true);
        }
      }
      return out;
    }
    if (info.type === PQ_DOUBLE) {
      const out = new Uint8Array(nonNull.length * 8);
      const dv = new DataView(out.buffer);
      for (let i = 0; i < nonNull.length; i += 1) { dv.setFloat64(i * 8, Number(String(nonNull[i]).trim()), true); }
      return out;
    }
    const encoded = nonNull.map(function (v) { return utf8Enc(typeof v === "object" ? JSON.stringify(v) : String(v)); });
    const total = encoded.reduce(function (s, b) { return s + 4 + b.length; }, 0);
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    let pos = 0;
    encoded.forEach(function (b) {
      dv.setUint32(pos, b.length, true); pos += 4;
      out.set(b, pos); pos += b.length;
    });
    return out;
  }

  function writeParquet(table, opts) {
    const numRows = table.rows.length;
    const numCols = table.headers.length;
    const useSnappy = opts && opts.parquetCompression === "snappy";
    const codec = useSnappy ? PQ_SNAPPY : PQ_UNCOMPRESSED;
    const keepNulls = !opts || opts.keepNulls !== false;
    const rowGroupSize = Math.max(1, Number((opts && opts.rowGroupSize) || 10000));
    const magic = new Uint8Array([0x50, 0x41, 0x52, 0x31]);
    const chunks = [magic];
    let offset = 4;

    const colInfos = table.headers.map(function (_h, c) {
      return inferParquetColumnType(table.rows.map(function (r) { return r[c]; }));
    });

    const rowGroupMeta = [];
    const rgStarts = numRows === 0 ? [0] : [];
    for (let s = 0; s < numRows; s += rowGroupSize) { rgStarts.push(s); }

    rgStarts.forEach(function (rgStart) {
      const rgRows = numRows === 0 ? [] : table.rows.slice(rgStart, Math.min(numRows, rgStart + rowGroupSize));
      const rgCount = rgRows.length;
      const cols = [];
      let totalUncompRg = 0;

      for (let c = 0; c < numCols; c += 1) {
        const name = table.headers[c];
        const info = colInfos[c];
        const vals = rgRows.map(function (r) { return r[c]; });
        const isPresent = vals.map(function (v) {
          if (v === null || v === undefined) { return false; }
          if (v === "" && (!keepNulls || info.type !== PQ_BYTE_ARRAY)) { return false; }
          return true;
        });
        const nullCount = isPresent.filter(function (x) { return !x; }).length;

        const defBytes = encodeDefLevels(isPresent);
        const valBytes = encodePlainValues(vals, isPresent, info);
        const uncompData = concatUint8([defBytes, valBytes]);
        const compData = useSnappy ? snappyCompress(uncompData) : uncompData;

        const ph = new CompactWriter();
        ph.beginStruct();
        ph.i32(1, PQ_DATA_PAGE);
        ph.i32(2, uncompData.length);
        ph.i32(3, compData.length);
        ph.field(5, T_STRUCT);
        ph.beginStruct();
        ph.i32(1, rgCount);
        ph.i32(2, PQ_PLAIN);
        ph.i32(3, PQ_RLE);
        ph.i32(4, PQ_RLE);
        ph.endStruct();
        ph.endStruct();
        const phBytes = ph.bytes();

        const dataPageOffset = offset;
        const uncompChunk = phBytes.length + uncompData.length;
        const compChunk = phBytes.length + compData.length;
        chunks.push(phBytes, compData);
        offset += compChunk;
        totalUncompRg += uncompChunk;

        cols.push({
          name: name,
          info: info,
          dataPageOffset: dataPageOffset,
          totalUncomp: uncompChunk,
          totalComp: compChunk,
          numValues: rgCount,
          nullCount: nullCount
        });
      }
      rowGroupMeta.push({ cols: cols, totalByteSize: totalUncompRg, numRows: rgCount });
    });

    const fm = new CompactWriter();
    fm.beginStruct();
    fm.i32(1, 1);
    fm.listHeader(2, T_STRUCT, 1 + numCols);
    fm.beginStruct();
    fm.str(4, "schema");
    fm.i32(5, numCols);
    fm.endStruct();
    table.headers.forEach(function (name, c) {
      const info = colInfos[c];
      fm.beginStruct();
      fm.i32(1, info.type);
      fm.i32(3, PQ_OPT);
      fm.str(4, name);
      if (info.converted !== null) { fm.i32(6, info.converted); }
      if (info.logical) {
        fm.field(10, T_STRUCT);
        fm.beginStruct();
        if (info.logical === "STRING") { fm.field(1, T_STRUCT); fm.beginStruct(); fm.endStruct(); }
        else if (info.logical === "DATE") { fm.field(6, T_STRUCT); fm.beginStruct(); fm.endStruct(); }
        else if (info.logical === "TIMESTAMP") {
          fm.field(8, T_STRUCT);
          fm.beginStruct();
          fm.bool(1, true);
          fm.field(2, T_STRUCT);
          fm.beginStruct();
          fm.field(2, T_STRUCT); // MICROS
          fm.beginStruct(); fm.endStruct();
          fm.endStruct();
          fm.endStruct();
        } else if (info.logical === "JSON") { fm.field(12, T_STRUCT); fm.beginStruct(); fm.endStruct(); }
        fm.endStruct();
      }
      fm.endStruct();
    });
    fm.i64(3, numRows);
    fm.listHeader(4, T_STRUCT, rowGroupMeta.length);
    rowGroupMeta.forEach(function (rg) {
      fm.beginStruct();
      fm.listHeader(1, T_STRUCT, numCols);
      rg.cols.forEach(function (cm) {
        fm.beginStruct();
        fm.i64(2, cm.dataPageOffset);
        fm.field(3, T_STRUCT);
        fm.beginStruct();
        fm.i32(1, cm.info.type);
        fm.listHeader(2, T_I32, 2);
        fm.zigzag(PQ_RLE);
        fm.zigzag(PQ_PLAIN);
        fm.listHeader(3, T_BIN, 1);
        const nb = utf8Enc(cm.name);
        fm.uvarint(nb.length);
        for (let k = 0; k < nb.length; k += 1) { fm.buf.push(nb[k]); }
        fm.i32(4, codec);
        fm.i64(5, cm.numValues);
        fm.i64(6, cm.totalUncomp);
        fm.i64(7, cm.totalComp);
        fm.i64(9, cm.dataPageOffset); // spec-exact field 9!
        fm.field(12, T_STRUCT); // Statistics
        fm.beginStruct();
        fm.i64(3, cm.nullCount);
        fm.endStruct();
        fm.endStruct();
        fm.endStruct();
      });
      fm.i64(2, rg.totalByteSize);
      fm.i64(3, rg.numRows);
      fm.endStruct();
    });
    fm.str(6, "SimpleTools Parquet Writer v2");
    fm.endStruct();

    const footerBytes = fm.bytes();
    const lenBuf = new Uint8Array(4);
    new DataView(lenBuf.buffer).setUint32(0, footerBytes.length, true);
    chunks.push(footerBytes, lenBuf, magic);
    return concatUint8(chunks);
  }

  // ==========================================================
  // Unified Any-to-Any Conversion API (Sync & Async for GZIP)
  // ==========================================================
  function parseAny(input, format, opts) {
    if (format === "parquet") { return readParquet(input); }
    const text = typeof input === "string" ? input : utf8Dec(input);
    if (!stripBom(text).trim()) { throw new Error("Paste data or drop a file first."); }
    if (format === "csv") {
      const req = opts && opts.delimiter && opts.delimiter !== "auto" ? opts.delimiter : null;
      const delim = req || detectDelimiter(text);
      const info = [];
      if (!req && delim !== ",") { info.push("Auto-detected delimiter: " + (delim === "\t" ? "TAB" : "'" + delim + "'")); }
      return parseDelimited(text, delim, info);
    }
    if (format === "tsv") { return parseDelimited(text, "\t", []); }
    if (format === "json") { return parseJsonText(text); }
    if (format === "jsonl") { return parseJsonlText(text); }
    if (format === "xml") { return parseXml(text); }
    if (format === "yaml") { return parseYaml(text); }
    if (format === "sql") { return parseSqlInsert(text); }
    if (format === "markdown") { return parseMarkdown(text); }
    if (format === "html") { return parseHtmlTable(text); }
    throw new Error("Unsupported source format: " + format);
  }

  function getXlsx() {
    if (global.XlsxCore) { return global.XlsxCore; }
    if (typeof require === "function") { return require("./xlsx-core.js"); }
    throw new Error("Excel (.xlsx) module is not loaded.");
  }

  async function parseAnyAsync(input, format, opts) {
    if (format === "parquet") { return await readParquetAsync(input); }
    if (format === "xlsx") { return await getXlsx().readXlsxAsync(input, opts); }
    return parseAny(input, format, opts);
  }

  function writeAny(table, format, opts) {
    const outDelim = opts && opts.delimiter && opts.delimiter !== "auto" ? opts.delimiter : ",";
    if (format === "csv") { return writeDelimited(table, outDelim); }
    if (format === "tsv") { return writeDelimited(table, "\t"); }
    if (format === "json") { return JSON.stringify(tableToObjects(table, opts), null, 2); }
    if (format === "jsonl") { return tableToObjects(table, opts).map(function (o) { return JSON.stringify(o); }).join("\n"); }
    if (format === "parquet") { return writeParquet(table, opts); }
    if (format === "xlsx") { return getXlsx().writeXlsx(table, opts); }
    if (format === "xml") { return writeXml(table, opts); }
    if (format === "yaml") { return writeYaml(table, opts); }
    if (format === "sql") { return writeSql(table, opts); }
    if (format === "markdown") { return writeMarkdown(table); }
    if (format === "html") { return writeHtmlTable(table); }
    throw new Error("Unsupported target format: " + format);
  }

  function convertData(input, fromFmt, toFmt, opts) {
    try {
      const parsed = parseAny(input, fromFmt, opts);
      const table = applyNestedTransform(parsed, opts, toFmt);
      const output = writeAny(table, toFmt, opts);
      return { valid: true, table: table, output: output, meta: FORMAT_META[toFmt], info: table.metaInfo || [] };
    } catch (err) {
      return { valid: false, error: err.message || "Conversion failed." };
    }
  }

  async function convertDataAsync(input, fromFmt, toFmt, opts) {
    try {
      const parsed = await parseAnyAsync(input, fromFmt, opts);
      const table = applyNestedTransform(parsed, opts, toFmt);
      const output = writeAny(table, toFmt, opts);
      return {
        valid: true,
        table: table,
        output: output,
        meta: FORMAT_META[toFmt],
        info: table.metaInfo || [],
        sheets: parsed.sheets || null,
        activeSheet: parsed.activeSheet
      };
    } catch (err) {
      return { valid: false, error: err.message || "Conversion failed." };
    }
  }

  const api = {
    FORMAT_META: FORMAT_META,
    parseAny: parseAny,
    parseAnyAsync: parseAnyAsync,
    writeAny: writeAny,
    convertData: convertData,
    convertDataAsync: convertDataAsync,
    writeParquet: writeParquet,
    readParquet: readParquet,
    readParquetAsync: readParquetAsync,
    inspectParquet: inspectParquet,
    lz4RawDecompress: lz4RawDecompress,
    snappyCompress: snappyCompress,
    snappyDecompress: snappyDecompress,
    flattenObject: flattenObject,
    unflattenObject: unflattenObject
  };

  global.ConvertCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
