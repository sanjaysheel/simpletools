(function (global) {
  "use strict";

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

  function concatUint8(list) {
    const total = list.reduce(function (s, a) { return s + a.length; }, 0);
    const out = new Uint8Array(total);
    let pos = 0;
    list.forEach(function (a) { out.set(a, pos); pos += a.length; });
    return out;
  }

  // ==========================================================
  // CRC-32 (IEEE 802.3) for ZIP files
  // ==========================================================
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) { c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  // ==========================================================
  // Minimal ZIP Writer (STORE method 0 — valid in Excel, Sheets, OpenPyXL)
  // ==========================================================
  function buildZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;

    entries.forEach(function (entry) {
      const nameBytes = utf8Enc(entry.name);
      const data = entry.data instanceof Uint8Array ? entry.data : utf8Enc(String(entry.data));
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true); // Local file header signature
      ldv.setUint16(4, 20, true);         // Version needed (2.0)
      ldv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
      ldv.setUint16(8, 0, true);          // Method: STORE
      ldv.setUint16(10, 0, true);         // Mod time
      ldv.setUint16(12, 0x5421, true);    // Mod date (2022-01-01)
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true); // Central dir signature
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, 0, true);
      cdv.setUint16(14, 0x5421, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);

      locals.push(lh, data);
      centrals.push(ch);
      offset += lh.length + data.length;
    });

    const cdBytes = concatUint8(centrals);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, entries.length, true);
    edv.setUint16(10, entries.length, true);
    edv.setUint32(12, cdBytes.length, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    return concatUint8(locals.concat([cdBytes, eocd]));
  }

  // ==========================================================
  // Async ZIP Reader (STORE + DEFLATE via DecompressionStream)
  // ==========================================================
  async function inflateRaw(bytes) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This environment does not support built-in DEFLATE decompression for .xlsx files.");
    }
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }

  async function readZipEntries(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Find End of Central Directory (PK\x05\x06) from end of file
    let eocdPos = -1;
    const minPos = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minPos; i -= 1) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocdPos = i; break; }
    }
    if (eocdPos === -1) { throw new Error("Invalid .xlsx file (not a valid ZIP archive)."); }

    const totalEntries = dv.getUint16(eocdPos + 10, true);
    let cdPos = dv.getUint32(eocdPos + 16, true);
    const map = Object.create(null);

    for (let e = 0; e < totalEntries; e += 1) {
      if (cdPos + 46 > bytes.length || dv.getUint32(cdPos, true) !== 0x02014b50) {
        throw new Error("Corrupt .xlsx ZIP central directory.");
      }
      const method = dv.getUint16(cdPos + 10, true);
      const compSize = dv.getUint32(cdPos + 20, true);
      const nameLen = dv.getUint16(cdPos + 28, true);
      const extraLen = dv.getUint16(cdPos + 30, true);
      const commentLen = dv.getUint16(cdPos + 32, true);
      const localOff = dv.getUint32(cdPos + 42, true);
      const name = utf8Dec(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen)).replace(/\\/g, "/");
      cdPos += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith("/")) { continue; }
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const compData = bytes.subarray(dataStart, dataStart + compSize);

      map[name.toLowerCase()] = { name: name, method: method, compData: compData };
    }

    return {
      has: function (p) { return Boolean(map[p.replace(/^\//, "").toLowerCase()]); },
      getText: async function (p) {
        const entry = map[p.replace(/^\//, "").toLowerCase()];
        if (!entry) { return null; }
        if (entry.method === 0) { return utf8Dec(entry.compData); }
        if (entry.method === 8) { return utf8Dec(await inflateRaw(entry.compData)); }
        throw new Error("Unsupported ZIP compression method " + entry.method + " in .xlsx file.");
      }
    };
  }

  // ==========================================================
  // XML Helpers & Excel Cell Reference Math
  // ==========================================================
  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

  function escapeXml(s) {
    return String(s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
  }

  function decodeXml(s) {
    return String(s)
      .replace(/_x([0-9a-fA-F]{4})_/g, function (_m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
      .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, function (m, e) {
        if (e[0] === "#") {
          const code = (e[1] === "x" || e[1] === "X") ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return Number.isFinite(code) ? String.fromCodePoint(code) : m;
        }
        return ENT[e] || m;
      });
  }

  function colIndexToLetters(idx) {
    let n = idx + 1;
    let out = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  function cellRefToCol(ref) {
    let col = 0;
    for (let i = 0; i < ref.length; i += 1) {
      const ch = ref.charCodeAt(i);
      if (ch >= 65 && ch <= 90) { col = col * 26 + (ch - 64); }
      else if (ch >= 97 && ch <= 122) { col = col * 26 + (ch - 96); }
      else { break; }
    }
    return Math.max(0, col - 1);
  }

  function getAttr(attrStr, name) {
    const re = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i");
    const m = re.exec(attrStr || "");
    return m ? decodeXml(m[1] !== undefined ? m[1] : m[2]) : null;
  }

  // Excel 1900 epoch (includes Excel's intentional 1900-02-29 leap bug)
  const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

  function isoDateToSerial(iso) {
    const ms = Date.parse(iso + "T00:00:00Z");
    if (Number.isNaN(ms)) { return null; }
    return Math.round((ms - EXCEL_EPOCH_MS) / 86400000);
  }

  function serialToIso(serial, hasTime) {
    const ms = EXCEL_EPOCH_MS + Math.round(serial * 86400000);
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) { return String(serial); }
    const frac = serial - Math.floor(serial);
    if (hasTime || Math.abs(frac) > 1e-6) {
      return d.toISOString();
    }
    return d.toISOString().slice(0, 10);
  }

  function isDateFormatCode(code) {
    if (!code) { return false; }
    // Strip quoted text and [color]/[condition] brackets
    const clean = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");
    return /[ymdhsYMDHS]/.test(clean) && !/^[0#.,%\sE+-]+$/.test(clean);
  }

  function parseDateStyleIndices(stylesXml) {
    const dateStyles = new Set();
    if (!stylesXml) { return dateStyles; }
    const customFmts = Object.create(null);
    const nfRe = /<numFmt\b([^>]*)\/?\s*>/gi;
    let m;
    while ((m = nfRe.exec(stylesXml)) !== null) {
      const id = parseInt(getAttr(m[1], "numFmtId") || "-1", 10);
      const code = getAttr(m[1], "formatCode") || "";
      if (id >= 0 && isDateFormatCode(code)) { customFmts[id] = true; }
    }
    const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i.exec(stylesXml);
    if (!cellXfsMatch) { return dateStyles; }
    const xfRe = /<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/gi;
    let idx = 0;
    while ((m = xfRe.exec(cellXfsMatch[1])) !== null) {
      const nfId = parseInt(getAttr(m[1], "numFmtId") || "0", 10);
      const isBuiltInDate = (nfId >= 14 && nfId <= 22) || (nfId >= 45 && nfId <= 47);
      if (isBuiltInDate || customFmts[nfId]) { dateStyles.add(idx); }
      idx += 1;
    }
    return dateStyles;
  }

  function parseSharedStrings(xml) {
    const list = [];
    if (!xml) { return list; }
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
    let m;
    while ((m = siRe.exec(xml)) !== null) {
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
      let tm;
      let text = "";
      while ((tm = tRe.exec(m[1])) !== null) { text += decodeXml(tm[1]); }
      list.push(text);
    }
    return list;
  }

  function dedupeHeaders(headers) {
    const counts = Object.create(null);
    return headers.map(function (h, i) {
      const base = String(h === null || h === undefined ? "" : h).trim() || ("col_" + (i + 1));
      if (counts[base] === undefined) { counts[base] = 1; return base; }
      counts[base] += 1;
      let cand = base + "_" + counts[base];
      while (counts[cand] !== undefined) { counts[base] += 1; cand = base + "_" + counts[base]; }
      counts[cand] = 1;
      return cand;
    });
  }

  // ==========================================================
  // Public XLSX Writer & Reader
  // ==========================================================
  const INT_RE = /^-?(0|[1-9]\d*)$/;
  const NUM_RE = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function writeXlsx(table, opts) {
    const sheetName = String((opts && opts.sheetName) || "Sheet1").replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Sheet1";
    const headers = table.headers || [];
    const rows = table.rows || [];

    const widths = headers.map(function (h, ci) {
      let maxLen = String(h || "").length;
      const sample = Math.min(rows.length, 200);
      for (let r = 0; r < sample; r += 1) {
        const v = rows[r][ci];
        if (v !== null && v !== undefined) {
          const s = typeof v === "object" ? JSON.stringify(v) : String(v);
          maxLen = Math.max(maxLen, Math.min(60, s.split("\n")[0].length));
        }
      }
      return Math.min(64, Math.max(10, maxLen + 3));
    });

    const colsXml = widths.length
      ? "<cols>" + widths.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join("") + "</cols>"
      : "";

    const rowParts = [];
    // Header row (style 1 = bold + soft teal fill)
    const hCells = headers.map(function (h, ci) {
      const ref = colIndexToLetters(ci) + "1";
      return '<c r="' + ref + '" s="1" t="inlineStr"><is><t xml:space="preserve">' + escapeXml(h) + "</t></is></c>";
    }).join("");
    rowParts.push('<row r="1">' + hCells + "</row>");

    for (let r = 0; r < rows.length; r += 1) {
      const excelRow = r + 2;
      const cells = [];
      for (let c = 0; c < headers.length; c += 1) {
        const raw = rows[r][c];
        if (raw === null || raw === undefined) { continue; }
        const ref = colIndexToLetters(c) + excelRow;
        if (typeof raw === "boolean" || raw === "true" || raw === "false") {
          cells.push('<c r="' + ref + '" t="b"><v>' + (raw === true || raw === "true" ? "1" : "0") + "</v></c>");
          continue;
        }
        const s = typeof raw === "object" ? JSON.stringify(raw) : String(raw);
        if (s === "") { continue; }
        if (ISO_DATE_RE.test(s)) {
          const serial = isoDateToSerial(s);
          if (serial !== null) {
            cells.push('<c r="' + ref + '" s="2"><v>' + serial + "</v></c>");
            continue;
          }
        }
        if (NUM_RE.test(s)) {
          let safeNum = false;
          if (INT_RE.test(s)) {
            try {
              const bi = BigInt(s);
              safeNum = bi >= -9007199254740991n && bi <= 9007199254740991n;
            } catch (_e) { safeNum = false; }
          } else {
            safeNum = Number.isFinite(Number(s));
          }
          if (safeNum) {
            cells.push('<c r="' + ref + '"><v>' + s + "</v></c>");
            continue;
          }
        }
        cells.push('<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + escapeXml(s) + "</t></is></c>");
      }
      rowParts.push('<row r="' + excelRow + '">' + cells.join("") + "</row>");
    }

    const contentTypes =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      "</Types>";

    const rels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      "</Relationships>";

    const workbook =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      "<sheets>" +
      '<sheet name="' + escapeXml(sheetName) + '" sheetId="1" r:id="rId1"/>' +
      "</sheets></workbook>";

    const wbRels =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      "</Relationships>";

    const styles =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF0F766E"/><name val="Calibri"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F4F2"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
      '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
      "</cellXfs></styleSheet>";

    const sheetXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      colsXml +
      "<sheetData>" + rowParts.join("") + "</sheetData>" +
      "</worksheet>";

    return buildZip([
      { name: "[Content_Types].xml", data: contentTypes },
      { name: "_rels/.rels", data: rels },
      { name: "xl/workbook.xml", data: workbook },
      { name: "xl/_rels/workbook.xml.rels", data: wbRels },
      { name: "xl/styles.xml", data: styles },
      { name: "xl/worksheets/sheet1.xml", data: sheetXml }
    ]);
  }

  async function readXlsxAsync(buffer, opts) {
    const zip = await readZipEntries(buffer);
    const wbXml = await zip.getText("xl/workbook.xml");
    if (!wbXml) { throw new Error("Invalid .xlsx file (missing xl/workbook.xml)."); }
    const wbRelsXml = await zip.getText("xl/_rels/workbook.xml.rels");
    const relMap = Object.create(null);
    if (wbRelsXml) {
      const rRe = /<Relationship\b([^>]*)\/?\s*>/gi;
      let rm;
      while ((rm = rRe.exec(wbRelsXml)) !== null) {
        const id = getAttr(rm[1], "Id");
        const target = getAttr(rm[1], "Target");
        if (id && target) {
          relMap[id] = target.startsWith("/") ? target.slice(1) : (target.startsWith("xl/") ? target : "xl/" + target);
        }
      }
    }

    const sheets = [];
    const sRe = /<sheet\b([^>]*)\/?\s*>/gi;
    let sm;
    while ((sm = sRe.exec(wbXml)) !== null) {
      const name = getAttr(sm[1], "name") || ("Sheet" + (sheets.length + 1));
      const rid = getAttr(sm[1], "r:id");
      const target = (rid && relMap[rid]) || ("xl/worksheets/sheet" + (sheets.length + 1) + ".xml");
      sheets.push({ name: name, path: target });
    }
    if (!sheets.length) { throw new Error("No worksheets found in .xlsx file."); }

    let activeIdx = 0;
    if (opts && opts.sheetName) {
      const found = sheets.findIndex(function (s) { return s.name === opts.sheetName; });
      if (found >= 0) { activeIdx = found; }
    } else if (opts && Number.isInteger(opts.sheetIndex) && opts.sheetIndex >= 0 && opts.sheetIndex < sheets.length) {
      activeIdx = opts.sheetIndex;
    }
    const active = sheets[activeIdx];
    const sheetXml = await zip.getText(active.path);
    if (!sheetXml) { throw new Error("Worksheet XML not found: " + active.path); }

    const sharedStrings = parseSharedStrings(await zip.getText("xl/sharedStrings.xml"));
    const dateStyles = parseDateStyleIndices(await zip.getText("xl/styles.xml"));

    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
    const rawRows = [];
    let maxCol = 0;
    let rm;
    while ((rm = rowRe.exec(sheetXml)) !== null) {
      const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gi;
      const row = [];
      let cm;
      let nextCol = 0;
      while ((cm = cellRe.exec(rm[1])) !== null) {
        const attrs = cm[1] || "";
        const body = cm[2] || "";
        const ref = getAttr(attrs, "r");
        const ci = ref ? cellRefToCol(ref) : nextCol;
        nextCol = ci + 1;
        maxCol = Math.max(maxCol, ci + 1);

        const type = getAttr(attrs, "t") || "n";
        const styleIdx = parseInt(getAttr(attrs, "s") || "-1", 10);
        let val = null;

        if (type === "inlineStr") {
          const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/gi;
          let tm;
          let txt = "";
          while ((tm = tRe.exec(body)) !== null) { txt += decodeXml(tm[1]); }
          val = txt;
        } else {
          const vm = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(body);
          if (vm) {
            const rawV = decodeXml(vm[1]);
            if (type === "s") {
              const sIdx = parseInt(rawV, 10);
              val = sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : "";
            } else if (type === "b") {
              val = rawV === "1" || rawV.toLowerCase() === "true" ? "true" : "false";
            } else if (type === "str" || type === "e") {
              val = rawV;
            } else {
              const num = Number(rawV);
              if (styleIdx >= 0 && dateStyles.has(styleIdx) && Number.isFinite(num)) {
                val = serialToIso(num, false);
              } else {
                val = rawV;
              }
            }
          }
        }
        row[ci] = val;
      }
      if (row.some(function (x) { return x !== null && x !== undefined && x !== ""; })) {
        rawRows.push(row);
      }
    }

    if (!rawRows.length) { throw new Error("Worksheet '" + active.name + "' is empty."); }
    const headerRaw = Array.from({ length: maxCol }, function (_x, i) {
      return rawRows[0][i] !== null && rawRows[0][i] !== undefined ? String(rawRows[0][i]) : ("col_" + (i + 1));
    });
    const headers = dedupeHeaders(headerRaw);
    const dataRows = rawRows.slice(1).map(function (r) {
      return headers.map(function (_h, i) { return r[i] !== undefined ? r[i] : null; });
    });

    const info = [];
    if (sheets.length > 1) {
      info.push("Excel sheet: " + active.name + " (" + (activeIdx + 1) + "/" + sheets.length + ")");
    }
    return {
      headers: headers,
      rows: dataRows,
      sheets: sheets.map(function (s) { return s.name; }),
      activeSheet: activeIdx,
      metaInfo: info
    };
  }

  const api = {
    writeXlsx: writeXlsx,
    readXlsxAsync: readXlsxAsync
  };

  global.XlsxCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
