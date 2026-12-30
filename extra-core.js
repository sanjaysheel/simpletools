(function (global) {
  "use strict";

  // ==========================================================
  // JSON <-> CSV Converter (RFC-4180 compliant)
  // ==========================================================
  function csvCell(val) {
    if (val === null || val === undefined) {
      return "";
    }
    const s = typeof val === "object" ? JSON.stringify(val) : String(val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function jsonToCsv(raw) {
    const src = String(raw || "").trim();
    if (!src) {
      return { valid: false, error: "Paste JSON (a list of objects) to turn it into CSV." };
    }
    let parsed;
    try {
      parsed = JSON.parse(src);
    } catch (err) {
      return { valid: false, error: "Invalid JSON: " + err.message };
    }
    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (!list.length) {
      return { valid: false, error: "The JSON list is empty." };
    }

    const headerSet = [];
    const seen = new Set();
    const isObjects = list.every(function (x) { return x !== null && typeof x === "object" && !Array.isArray(x); });

    if (isObjects) {
      list.forEach(function (row) {
        Object.keys(row).forEach(function (k) {
          if (!seen.has(k)) {
            seen.add(k);
            headerSet.push(k);
          }
        });
      });
      const rows = list.map(function (row) {
        return headerSet.map(function (h) {
          const v = row[h];
          return v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
        });
      });
      const csv = [headerSet.map(csvCell).join(",")]
        .concat(rows.map(function (r) { return r.map(csvCell).join(","); }))
        .join("\n");
      return { valid: true, csv: csv, headers: headerSet, rows: rows };
    }

    // Fallback for array of primitives
    const headers = ["value"];
    const rows = list.map(function (v) { return [v === null || v === undefined ? "" : String(v)]; });
    const csv = ["value"].concat(rows.map(function (r) { return csvCell(r[0]); })).join("\n");
    return { valid: true, csv: csv, headers: headers, rows: rows };
  }

  function parseCsvRows(text) {
    const src = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(cell);
          cell = "";
        } else if (ch === "\n") {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = "";
        } else {
          cell += ch;
        }
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows.filter(function (r) { return r.some(function (c) { return c !== ""; }); });
  }

  function csvToJson(raw) {
    const src = String(raw || "").trim();
    if (!src) {
      return { valid: false, error: "Paste CSV rows (with a header line) to turn it into JSON." };
    }
    const matrix = parseCsvRows(src);
    if (matrix.length < 1) {
      return { valid: false, error: "No rows found in CSV." };
    }
    const headers = matrix[0].map(function (h, idx) { return h.trim() || "column_" + (idx + 1); });
    const dataRows = matrix.slice(1);
    const objs = dataRows.map(function (r) {
      const obj = {};
      headers.forEach(function (h, idx) {
        obj[h] = r[idx] !== undefined ? r[idx] : "";
      });
      return obj;
    });
    return {
      valid: true,
      json: JSON.stringify(objs, null, 2),
      headers: headers,
      rows: dataRows.map(function (r) { return headers.map(function (_h, idx) { return r[idx] !== undefined ? r[idx] : ""; }); })
    };
  }

  // ==========================================================
  // Word Counter & Text Cleaner
  // ==========================================================
  function textStats(text) {
    const s = String(text || "");
    const trimmed = s.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const chars = s.length;
    const charsNoSpaces = s.replace(/\s/g, "").length;
    const lines = s.length ? s.replace(/\r\n/g, "\n").split("\n").length : 0;
    const sentences = trimmed ? trimmed.split(/[.!?]+/).filter(function (p) { return p.trim().length > 0; }).length : 0;
    const readMin = Math.max(words ? 1 : 0, Math.ceil(words / 220));
    return {
      words: words,
      chars: chars,
      charsNoSpaces: charsNoSpaces,
      lines: lines,
      sentences: sentences,
      readTime: words === 0 ? "0 min" : readMin + " min"
    };
  }

  function cleanText(text, action) {
    const s = String(text || "");
    if (action === "upper") { return s.toUpperCase(); }
    if (action === "lower") { return s.toLowerCase(); }
    if (action === "title") {
      return s.toLowerCase().replace(/\b([a-z])/g, function (_m, ch) { return ch.toUpperCase(); });
    }
    if (action === "trim_spaces") {
      return s.replace(/\r\n/g, "\n").split("\n").map(function (l) { return l.trim().replace(/[ \t]+/g, " "); }).join("\n");
    }
    if (action === "remove_blank") {
      return s.replace(/\r\n/g, "\n").split("\n").filter(function (l) { return l.trim().length > 0; }).join("\n");
    }
    if (action === "sort_az") {
      return s.replace(/\r\n/g, "\n").split("\n").sort(function (a, b) { return a.localeCompare(b); }).join("\n");
    }
    if (action === "sort_za") {
      return s.replace(/\r\n/g, "\n").split("\n").sort(function (a, b) { return b.localeCompare(a); }).join("\n");
    }
    if (action === "dedup_lines") {
      const seen = new Set();
      return s.replace(/\r\n/g, "\n").split("\n").filter(function (l) {
        const key = l.trim().toLowerCase();
        if (seen.has(key)) { return false; }
        seen.add(key);
        return true;
      }).join("\n");
    }
    return s;
  }

  // ==========================================================
  // Date & Timestamp Converter
  // ==========================================================
  function formatRelative(ms, nowMs) {
    const diffSec = Math.round((ms - (nowMs !== undefined ? nowMs : Date.now())) / 1000);
    const abs = Math.abs(diffSec);
    const suffix = diffSec < 0 ? " ago" : " from now";
    if (abs < 5) { return "just now"; }
    if (abs < 60) { return abs + " second" + (abs === 1 ? "" : "s") + suffix; }
    const mins = Math.round(abs / 60);
    if (mins < 60) { return mins + " minute" + (mins === 1 ? "" : "s") + suffix; }
    const hrs = Math.round(mins / 60);
    if (hrs < 24) { return hrs + " hour" + (hrs === 1 ? "" : "s") + suffix; }
    const days = Math.round(hrs / 24);
    if (days < 365) { return days + " day" + (days === 1 ? "" : "s") + suffix; }
    const yrs = (days / 365.25).toFixed(1);
    return yrs + " years" + suffix;
  }

  function parseTimestampOrDate(raw, nowMs) {
    const s = String(raw || "").trim();
    if (!s) {
      return { valid: false, error: "Enter a number timestamp (like 1798642594) or a date (like 2026-12-30)." };
    }
    let ms;
    let detected;
    if (/^-?\d+$/.test(s)) {
      const n = Number(s);
      if (Math.abs(n) >= 1e11) {
        ms = n;
        detected = "Milliseconds timestamp";
      } else {
        ms = n * 1000;
        detected = "Seconds timestamp";
      }
    } else {
      ms = Date.parse(s);
      detected = "Date string";
    }
    const date = new Date(ms);
    if (!Number.isFinite(ms) || Number.isNaN(date.getTime())) {
      return { valid: false, error: "Could not read that timestamp or date. Try 1798642594 or 2026-12-30." };
    }
    return {
      valid: true,
      detected: detected,
      ms: ms,
      sec: Math.floor(ms / 1000),
      iso: date.toISOString(),
      utc: date.toUTCString(),
      local: date.toLocaleString(),
      relative: formatRelative(ms, nowMs)
    };
  }

  function dateDiff(aRaw, bRaw) {
    const a = Date.parse(aRaw);
    const b = Date.parse(bRaw);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      return { valid: false, error: "Pick both a start date and an end date." };
    }
    const diffMs = Math.abs(b - a);
    const totalDays = Math.floor(diffMs / 86400000);
    const remHours = Math.floor((diffMs % 86400000) / 3600000);
    const totalHours = Math.floor(diffMs / 3600000);
    const weeks = (diffMs / (86400000 * 7)).toFixed(1);
    return {
      valid: true,
      direction: b >= a ? "later" : "earlier",
      totalDays: totalDays,
      remHours: remHours,
      totalHours: totalHours,
      weeks: weeks
    };
  }

  const api = {
    jsonToCsv: jsonToCsv,
    csvToJson: csvToJson,
    parseCsvRows: parseCsvRows,
    textStats: textStats,
    cleanText: cleanText,
    parseTimestampOrDate: parseTimestampOrDate,
    dateDiff: dateDiff
  };

  global.ExtraCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
