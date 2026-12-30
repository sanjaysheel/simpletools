(function (global) {
  "use strict";

  // ==========================================================
  // JSON Formatter, Validator, Key Sorter & Escape Helpers
  // ==========================================================
  function sortJsonValue(val) {
    if (Array.isArray(val)) {
      return val.map(sortJsonValue);
    }
    if (val !== null && typeof val === "object") {
      const sorted = {};
      Object.keys(val).sort().forEach(function (k) {
        sorted[k] = sortJsonValue(val[k]);
      });
      return sorted;
    }
    return val;
  }

  function extractJsonErrorPosition(msg, src) {
    const posMatch = /position\s+(\d+)/i.exec(msg || "");
    if (posMatch) {
      const pos = Number(posMatch[1]);
      let line = 1;
      let col = 1;
      for (let i = 0; i < pos && i < src.length; i += 1) {
        if (src[i] === "\n") {
          line += 1;
          col = 1;
        } else {
          col += 1;
        }
      }
      return { line: line, col: col };
    }
    const lcMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(msg || "");
    if (lcMatch) {
      return { line: Number(lcMatch[1]), col: Number(lcMatch[2]) };
    }
    return null;
  }

  function parseJsonSafe(raw) {
    const src = typeof raw === "string" ? raw : "";
    if (!src.trim()) {
      return { valid: false, error: "Paste JSON text to validate or format." };
    }
    try {
      const parsed = JSON.parse(src);
      return { valid: true, value: parsed };
    } catch (err) {
      const loc = extractJsonErrorPosition(err.message, src);
      const locText = loc ? " (line " + loc.line + ", col " + loc.col + ")" : "";
      return {
        valid: false,
        error: "Invalid JSON" + locText + ": " + err.message,
        line: loc ? loc.line : null,
        col: loc ? loc.col : null
      };
    }
  }

  function countJsonStats(val) {
    let keys = 0;
    let maxDepth = 0;
    function walk(node, depth) {
      if (depth > maxDepth) {
        maxDepth = depth;
      }
      if (Array.isArray(node)) {
        node.forEach(function (item) { walk(item, depth + 1); });
      } else if (node !== null && typeof node === "object") {
        const ks = Object.keys(node);
        keys += ks.length;
        ks.forEach(function (k) { walk(node[k], depth + 1); });
      }
    }
    walk(val, 1);
    return { keys: keys, depth: maxDepth, type: Array.isArray(val) ? "Array (" + val.length + ")" : val === null ? "null" : typeof val };
  }

  function formatJson(raw, options) {
    const opts = options || {};
    const parsed = parseJsonSafe(raw);
    if (!parsed.valid) {
      return parsed;
    }
    const target = opts.sortKeys ? sortJsonValue(parsed.value) : parsed.value;
    const indent = opts.minify ? 0 : opts.indent === "tab" ? "\t" : (Number(opts.indent) || 2);
    const output = JSON.stringify(target, null, indent);
    const stats = countJsonStats(target);
    return {
      valid: true,
      output: output,
      bytes: output.length,
      stats: stats
    };
  }

  function escapeJsonString(raw) {
    return JSON.stringify(String(raw));
  }

  function unescapeJsonString(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) {
      return { valid: false, error: "Paste an escaped JSON string to unescape." };
    }
    try {
      const candidate = trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : '"' + trimmed + '"';
      const out = JSON.parse(candidate);
      return { valid: true, output: typeof out === "string" ? out : JSON.stringify(out, null, 2) };
    } catch (err) {
      return { valid: false, error: "Could not unescape string: " + err.message };
    }
  }

  // ==========================================================
  // Semantic JSON Diff (recursive JSONPath structural compare)
  // ==========================================================
  function formatCompactVal(v) {
    if (v === undefined) {
      return "—";
    }
    const s = JSON.stringify(v);
    return s && s.length > 140 ? s.slice(0, 137) + "..." : s;
  }

  function diffJsonSemantic(leftRaw, rightRaw, options) {
    const opts = options || {};
    const leftParsed = parseJsonSafe(leftRaw);
    if (!leftParsed.valid) {
      return { valid: false, error: "Left JSON error — " + leftParsed.error };
    }
    const rightParsed = parseJsonSafe(rightRaw);
    if (!rightParsed.valid) {
      return { valid: false, error: "Right JSON error — " + rightParsed.error };
    }

    const changes = [];
    let unchanged = 0;

    function normArray(arr) {
      if (!opts.ignoreArrayOrder) {
        return arr;
      }
      return arr.slice().sort(function (a, b) {
        return JSON.stringify(sortJsonValue(a)).localeCompare(JSON.stringify(sortJsonValue(b)));
      });
    }

    function walk(a, b, path) {
      if (a === b) {
        unchanged += 1;
        return;
      }
      const aIsArr = Array.isArray(a);
      const bIsArr = Array.isArray(b);
      if (aIsArr && bIsArr) {
        const aa = normArray(a);
        const bb = normArray(b);
        const maxLen = Math.max(aa.length, bb.length);
        for (let i = 0; i < maxLen; i += 1) {
          if (i >= aa.length) {
            changes.push({ type: "added", path: path + "[" + i + "]", before: undefined, after: bb[i] });
          } else if (i >= bb.length) {
            changes.push({ type: "removed", path: path + "[" + i + "]", before: aa[i], after: undefined });
          } else {
            walk(aa[i], bb[i], path + "[" + i + "]");
          }
        }
        return;
      }

      const aIsObj = a !== null && typeof a === "object" && !aIsArr;
      const bIsObj = b !== null && typeof b === "object" && !bIsArr;
      if (aIsObj && bIsObj) {
        const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).sort();
        keys.forEach(function (k) {
          const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? "." + k : '["' + k + '"]';
          const nextPath = path + safeKey;
          const hasA = Object.prototype.hasOwnProperty.call(a, k);
          const hasB = Object.prototype.hasOwnProperty.call(b, k);
          if (!hasA && hasB) {
            changes.push({ type: "added", path: nextPath, before: undefined, after: b[k] });
          } else if (hasA && !hasB) {
            changes.push({ type: "removed", path: nextPath, before: a[k], after: undefined });
          } else {
            walk(a[k], b[k], nextPath);
          }
        });
        return;
      }

      changes.push({ type: "changed", path: path, before: a, after: b });
    }

    walk(leftParsed.value, rightParsed.value, "$");

    let added = 0;
    let removed = 0;
    let changed = 0;
    changes.forEach(function (c) {
      if (c.type === "added") { added += 1; }
      else if (c.type === "removed") { removed += 1; }
      else { changed += 1; }
    });

    return {
      valid: true,
      leftFormatted: JSON.stringify(sortJsonValue(leftParsed.value), null, 2),
      rightFormatted: JSON.stringify(sortJsonValue(rightParsed.value), null, 2),
      changes: changes,
      summary: { added: added, removed: removed, changed: changed, unchanged: unchanged }
    };
  }

  // ==========================================================
  // Tokenizer-Aware SQL Formatter & Minifier
  // ==========================================================
  const SQL_KEYWORDS = new Set([
    "SELECT", "DISTINCT", "ALL", "FROM", "WHERE", "AS", "AND", "OR", "NOT", "IN", "IS", "NULL",
    "LIKE", "ILIKE", "BETWEEN", "EXISTS", "CASE", "WHEN", "THEN", "ELSE", "END", "JOIN",
    "INNER", "LEFT", "RIGHT", "FULL", "OUTER", "CROSS", "NATURAL", "ON", "USING", "GROUP",
    "BY", "HAVING", "ORDER", "ASC", "DESC", "NULLS", "FIRST", "LAST", "LIMIT", "OFFSET",
    "FETCH", "NEXT", "ROWS", "ONLY", "UNION", "INTERSECT", "EXCEPT", "INSERT", "INTO",
    "VALUES", "UPDATE", "SET", "DELETE", "CREATE", "ALTER", "DROP", "TABLE", "INDEX", "VIEW",
    "PRIMARY", "KEY", "FOREIGN", "REFERENCES", "UNIQUE", "CHECK", "DEFAULT", "CONSTRAINT",
    "WITH", "RECURSIVE", "CAST", "COALESCE", "TRUE", "FALSE", "COUNT", "SUM", "AVG", "MIN", "MAX",
    "IF", "ADD", "COLUMN", "MODIFY", "TRUNCATE", "BEGIN", "COMMIT", "ROLLBACK"
  ]);

  const SQL_CLAUSE_MULTI = [
    "LEFT OUTER JOIN", "RIGHT OUTER JOIN", "FULL OUTER JOIN",
    "LEFT JOIN", "RIGHT JOIN", "INNER JOIN", "FULL JOIN", "CROSS JOIN", "NATURAL JOIN",
    "UNION ALL", "INSERT INTO", "DELETE FROM", "GROUP BY", "ORDER BY",
    "CREATE TABLE", "ALTER TABLE", "DROP TABLE", "CREATE VIEW", "CREATE INDEX"
  ];

  const SQL_CLAUSE_SINGLE = new Set([
    "SELECT", "FROM", "JOIN", "WHERE", "HAVING", "LIMIT", "OFFSET", "UNION",
    "INTERSECT", "EXCEPT", "VALUES", "UPDATE", "SET", "WITH", "RETURNING"
  ]);

  function tokenizeSql(sql) {
    const tokens = [];
    const src = String(sql || "");
    let i = 0;

    while (i < src.length) {
      const ch = src[i];
      const next = src[i + 1];

      if (/\s/.test(ch)) {
        let j = i + 1;
        while (j < src.length && /\s/.test(src[j])) { j += 1; }
        tokens.push({ type: "ws", value: src.slice(i, j) });
        i = j;
        continue;
      }
      if (ch === "-" && next === "-") {
        let j = i + 2;
        while (j < src.length && src[j] !== "\n") { j += 1; }
        tokens.push({ type: "line_comment", value: src.slice(i, j) });
        i = j;
        continue;
      }
      if (ch === "/" && next === "*") {
        const end = src.indexOf("*/", i + 2);
        const j = end === -1 ? src.length : end + 2;
        tokens.push({ type: "block_comment", value: src.slice(i, j) });
        i = j;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        const quote = ch;
        let j = i + 1;
        while (j < src.length) {
          if (src[j] === quote && src[j + 1] === quote) {
            j += 2;
            continue;
          }
          if (src[j] === "\\" && quote !== "`") {
            j += 2;
            continue;
          }
          if (src[j] === quote) {
            j += 1;
            break;
          }
          j += 1;
        }
        tokens.push({ type: "quoted", value: src.slice(i, j) });
        i = j;
        continue;
      }
      if ("(),;".includes(ch)) {
        tokens.push({ type: "punct", value: ch });
        i += 1;
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        let j = i + 1;
        while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) { j += 1; }
        const word = src.slice(i, j);
        const upper = word.toUpperCase();
        tokens.push({ type: SQL_KEYWORDS.has(upper) ? "kw" : "word", value: word, upper: upper });
        i = j;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        let j = i + 1;
        while (j < src.length && /[0-9._]/.test(src[j])) { j += 1; }
        tokens.push({ type: "word", value: src.slice(i, j) });
        i = j;
        continue;
      }
      // Operators
      if (ch === "<" || ch === ">" || ch === "!" || ch === "=" || ch === "|") {
        const two = src.slice(i, i + 2);
        if (["<=", ">=", "<>", "!=", "||"].includes(two)) {
          tokens.push({ type: "op", value: two });
          i += 2;
          continue;
        }
      }
      tokens.push({ type: "op", value: ch });
      i += 1;
    }

    return tokens;
  }

  function applyKwCase(tok, kwCase) {
    if (tok.type !== "kw") {
      return tok.value;
    }
    if (kwCase === "lower") {
      return tok.value.toLowerCase();
    }
    if (kwCase === "preserve") {
      return tok.value;
    }
    return tok.upper;
  }

  function stripSqlComments(sql) {
    return tokenizeSql(sql)
      .filter(function (t) { return t.type !== "line_comment" && t.type !== "block_comment"; })
      .map(function (t) { return t.value; })
      .join("");
  }

  function formatSql(sql, options) {
    const opts = options || {};
    const kwCase = opts.keywordCase || "upper";
    const indentUnit = opts.indent === "tab" ? "\t" : " ".repeat(Number(opts.indent) || 2);
    const rawTokens = tokenizeSql(sql).filter(function (t) { return t.type !== "ws"; });

    if (!rawTokens.length) {
      return "";
    }

    if (opts.minify) {
      const parts = [];
      let prevTok = null;
      for (let i = 0; i < rawTokens.length; i += 1) {
        const t = rawTokens[i];
        if (t.type === "line_comment" || t.type === "block_comment") {
          continue;
        }
        const txt = applyKwCase(t, kwCase);
        if (
          prevTok &&
          prevTok.value !== "(" &&
          prevTok.value !== "." &&
          t.value !== ")" &&
          t.value !== "," &&
          t.value !== ";" &&
          t.value !== "."
        ) {
          parts.push(" ");
        }
        parts.push(txt);
        prevTok = t;
      }
      return parts.join("").replace(/\s*,\s*/g, ", ").trim();
    }

    // Merge multi-word SQL clauses
    const tokens = [];
    for (let i = 0; i < rawTokens.length; i += 1) {
      const t0 = rawTokens[i];
      if (t0.type === "kw") {
        let matched = null;
        for (let m = 0; m < SQL_CLAUSE_MULTI.length; m += 1) {
          const words = SQL_CLAUSE_MULTI[m].split(" ");
          if (i + words.length <= rawTokens.length) {
            let ok = true;
            for (let k = 0; k < words.length; k += 1) {
              if (rawTokens[i + k].type !== "kw" || rawTokens[i + k].upper !== words[k]) {
                ok = false;
                break;
              }
            }
            if (ok) {
              matched = { count: words.length, upper: SQL_CLAUSE_MULTI[m] };
              break;
            }
          }
        }
        if (matched) {
          const orig = rawTokens.slice(i, i + matched.count).map(function (x) { return x.value; }).join(" ");
          tokens.push({
            type: "clause",
            upper: matched.upper,
            value: kwCase === "lower" ? matched.upper.toLowerCase() : kwCase === "preserve" ? orig : matched.upper
          });
          i += matched.count - 1;
          continue;
        }
      }
      tokens.push(t0);
    }

    let out = "";
    let depth = 0;
    let currentClause = "";
    let inSubqueryDepth = [];

    function newline(level) {
      out = out.replace(/[ \t]+$/, "");
      if (!out.endsWith("\n")) {
        out += "\n";
      }
      out += indentUnit.repeat(Math.max(0, level));
    }

    function appendSpaceIfNeeded(nextTok) {
      if (!out || out.endsWith("\n") || out.endsWith(" ") || out.endsWith("\t") || out.endsWith("(")) {
        return;
      }
      if (nextTok.value === "," || nextTok.value === ")" || nextTok.value === ";" || nextTok.value === ".") {
        return;
      }
      out += " ";
    }

    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i];
      const next = tokens[i + 1];

      if (t.type === "line_comment") {
        appendSpaceIfNeeded(t);
        out += t.value;
        if (next) { newline(depth); }
        continue;
      }
      if (t.type === "block_comment") {
        appendSpaceIfNeeded(t);
        out += t.value;
        continue;
      }
      if (t.type === "clause") {
        if (out) { newline(depth); }
        out += t.value;
        currentClause = t.upper;
        if (t.upper === "SELECT") {
          newline(depth + 1);
        }
        continue;
      }
      if (t.type === "kw" && SQL_CLAUSE_SINGLE.has(t.upper)) {
        if (out) { newline(depth); }
        out += applyKwCase(t, kwCase);
        currentClause = t.upper;
        if (t.upper === "SELECT" || t.upper === "SET") {
          newline(depth + 1);
        }
        continue;
      }
      if (t.type === "kw" && (t.upper === "AND" || t.upper === "OR")) {
        if (currentClause === "WHERE" || currentClause === "HAVING" || currentClause.includes("JOIN") || currentClause === "ON") {
          newline(depth + 1);
          out += applyKwCase(t, kwCase);
          continue;
        }
      }
      if (t.type === "kw" && t.upper === "ON" && currentClause.includes("JOIN")) {
        newline(depth + 1);
        out += applyKwCase(t, kwCase);
        currentClause = "ON";
        continue;
      }
      if (t.value === ",") {
        out = out.replace(/[ \t]+$/, "") + ",";
        if (currentClause === "SELECT" || currentClause === "SET" || currentClause === "CREATE TABLE") {
          newline(depth + 1);
        } else {
          out += " ";
        }
        continue;
      }
      if (t.value === "(") {
        const isSub = next && ((next.type === "kw" && (next.upper === "SELECT" || next.upper === "WITH")) || (next.type === "clause" && next.upper === "SELECT"));
        appendSpaceIfNeeded(t);
        out += "(";
        if (isSub) {
          depth += 1;
          inSubqueryDepth.push(depth);
          newline(depth);
        } else {
          inSubqueryDepth.push(null);
        }
        continue;
      }
      if (t.value === ")") {
        const mark = inSubqueryDepth.pop();
        if (mark !== null && mark !== undefined) {
          depth = Math.max(0, depth - 1);
          newline(depth);
        }
        out = out.replace(/[ \t]+$/, "") + ")";
        continue;
      }
      if (t.value === ";") {
        out = out.replace(/[ \t]+$/, "") + ";";
        currentClause = "";
        if (next) {
          out += "\n\n";
        }
        continue;
      }

      if (t.value === ".") {
        out = out.replace(/[ \t]+$/, "") + ".";
        continue;
      }

      if (out.endsWith(".")) {
        out += applyKwCase(t, kwCase);
        continue;
      }

      appendSpaceIfNeeded(t);
      out += applyKwCase(t, kwCase);
    }

    return out.trim();
  }

  // ==========================================================
  // LCS Line Diff + Intra-Line Word Diff (for Text & SQL Compare)
  // ==========================================================
  function diffLines(leftText, rightText, options) {
    const opts = options || {};
    function preprocess(text) {
      let lines = String(text || "").replace(/\r\n/g, "\n").split("\n");
      if (opts.trimBlank) {
        lines = lines.filter(function (l) { return l.trim().length > 0; });
      }
      return lines;
    }

    const a = preprocess(leftText);
    const b = preprocess(rightText);

    function normKey(line) {
      let s = line;
      if (opts.ignoreWhitespace) {
        s = s.trim().replace(/\s+/g, " ");
      }
      if (opts.ignoreCase) {
        s = s.toLowerCase();
      }
      return s;
    }

    const aKeys = a.map(normKey);
    const bKeys = b.map(normKey);
    const n = a.length;
    const m = b.length;

    // Guard for huge inputs: fallback to simple index diff above 1200 lines
    let ops = [];
    if (n * m <= 900000) {
      const dp = Array.from({ length: n + 1 }, function () { return new Uint32Array(m + 1); });
      for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
          if (aKeys[i] === bKeys[j]) {
            dp[i][j] = dp[i + 1][j + 1] + 1;
          } else {
            dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
          }
        }
      }
      let i = 0;
      let j = 0;
      while (i < n && j < m) {
        if (aKeys[i] === bKeys[j]) {
          ops.push({ type: "same", leftLine: i + 1, rightLine: j + 1, leftText: a[i], rightText: b[j] });
          i += 1;
          j += 1;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
          ops.push({ type: "removed", leftLine: i + 1, rightLine: null, leftText: a[i], rightText: null });
          i += 1;
        } else {
          ops.push({ type: "added", leftLine: null, rightLine: j + 1, leftText: null, rightText: b[j] });
          j += 1;
        }
      }
      while (i < n) {
        ops.push({ type: "removed", leftLine: i + 1, rightLine: null, leftText: a[i], rightText: null });
        i += 1;
      }
      while (j < m) {
        ops.push({ type: "added", leftLine: null, rightLine: j + 1, leftText: null, rightText: b[j] });
        j += 1;
      }
    } else {
      const maxLen = Math.max(n, m);
      for (let k = 0; k < maxLen; k += 1) {
        if (k < n && k < m && aKeys[k] === bKeys[k]) {
          ops.push({ type: "same", leftLine: k + 1, rightLine: k + 1, leftText: a[k], rightText: b[k] });
        } else {
          if (k < n) { ops.push({ type: "removed", leftLine: k + 1, rightLine: null, leftText: a[k], rightText: null }); }
          if (k < m) { ops.push({ type: "added", leftLine: null, rightLine: k + 1, leftText: null, rightText: b[k] }); }
        }
      }
    }

    let added = 0;
    let removed = 0;
    let same = 0;
    ops.forEach(function (o) {
      if (o.type === "added") { added += 1; }
      else if (o.type === "removed") { removed += 1; }
      else { same += 1; }
    });

    return {
      ops: ops,
      summary: { added: added, removed: removed, same: same },
      patchText: ops.map(function (o) {
        if (o.type === "added") { return "+ " + o.rightText; }
        if (o.type === "removed") { return "- " + o.leftText; }
        return "  " + o.leftText;
      }).join("\n")
    };
  }

  // Word-level inline highlight for paired removed+added lines
  function diffWords(oldLine, newLine) {
    const a = String(oldLine || "").split(/(\s+)/);
    const b = String(newLine || "").split(/(\s+)/);
    const n = a.length;
    const m = b.length;
    if (n * m > 10000) {
      return { leftParts: [{ text: oldLine, changed: true }], rightParts: [{ text: newLine, changed: true }] };
    }
    const dp = Array.from({ length: n + 1 }, function () { return new Uint16Array(m + 1); });
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const leftParts = [];
    const rightParts = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        leftParts.push({ text: a[i], changed: false });
        rightParts.push({ text: b[j], changed: false });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        leftParts.push({ text: a[i], changed: true });
        i += 1;
      } else {
        rightParts.push({ text: b[j], changed: true });
        j += 1;
      }
    }
    while (i < n) { leftParts.push({ text: a[i++], changed: true }); }
    while (j < m) { rightParts.push({ text: b[j++], changed: true }); }
    return { leftParts: leftParts, rightParts: rightParts };
  }

  function diffSql(leftSql, rightSql, options) {
    const opts = options || {};
    let a = String(leftSql || "");
    let b = String(rightSql || "");
    if (opts.ignoreComments) {
      a = stripSqlComments(a);
      b = stripSqlComments(b);
    }
    if (opts.normalize) {
      a = formatSql(a, { keywordCase: "upper", indent: 2 });
      b = formatSql(b, { keywordCase: "upper", indent: 2 });
    }
    return diffLines(a, b, {
      ignoreCase: Boolean(opts.ignoreCase),
      ignoreWhitespace: Boolean(opts.ignoreWhitespace),
      trimBlank: Boolean(opts.ignoreWhitespace)
    });
  }

  const api = {
    parseJsonSafe: parseJsonSafe,
    formatJson: formatJson,
    sortJsonValue: sortJsonValue,
    escapeJsonString: escapeJsonString,
    unescapeJsonString: unescapeJsonString,
    formatCompactVal: formatCompactVal,
    diffJsonSemantic: diffJsonSemantic,
    tokenizeSql: tokenizeSql,
    formatSql: formatSql,
    stripSqlComments: stripSqlComments,
    diffSql: diffSql,
    diffLines: diffLines,
    diffWords: diffWords
  };

  global.TextCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
