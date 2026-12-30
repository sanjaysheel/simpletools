(function (global) {
  "use strict";

  const GREGORIAN_EPOCH_OFFSET_100NS = 122192928000000000n;
  const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const HEX32_REGEX = /^[0-9a-f]{32}$/i;
  const NIL_UUID = "00000000-0000-0000-0000-000000000000";
  const MAX_UUID = "ffffffff-ffff-ffff-ffff-ffffffffffff";
  const STATE_KEY = "uuid_studio_v1_state_v1";

  const NAMESPACES = {
    DNS: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
    URL: "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
    OID: "6ba7b812-9dad-11d1-80b4-00c04fd430c8",
    X500: "6ba7b814-9dad-11d1-80b4-00c04fd430c8"
  };

  function storageGet(key) {
    try {
      return global.localStorage ? global.localStorage.getItem(key) : null;
    } catch (_err) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(key, value);
      }
    } catch (_err) {
      // Ignore storage errors gracefully
    }
  }

  function randomBytes(length) {
    const out = new Uint8Array(length);
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      global.crypto.getRandomValues(out);
    } else {
      for (let i = 0; i < length; i += 1) {
        out[i] = Math.floor(Math.random() * 256);
      }
    }
    return out;
  }

  function bytesToHex(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, "0");
    }
    return hex;
  }

  function hexToHyphenated(hex) {
    return (
      hex.slice(0, 8) +
      "-" +
      hex.slice(8, 12) +
      "-" +
      hex.slice(12, 16) +
      "-" +
      hex.slice(16, 20) +
      "-" +
      hex.slice(20, 32)
    );
  }

  function bytesToUuid(bytes) {
    return hexToHyphenated(bytesToHex(bytes));
  }

  function uuidToBytes(uuid) {
    const compact = uuid.replace(/-/g, "").toLowerCase();
    const out = new Uint8Array(16);
    for (let i = 0; i < 16; i += 1) {
      out[i] = parseInt(compact.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function utf8ToBytes(str) {
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(str);
    }
    const encoded = unescape(encodeURIComponent(str));
    const out = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i += 1) {
      out[i] = encoded.charCodeAt(i);
    }
    return out;
  }

  function concatBytes(a, b) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  }

  function isValidUuid(str) {
    return typeof str === "string" && UUID_REGEX.test(str);
  }

  function getUuidVersion(str) {
    if (!isValidUuid(str)) {
      return null;
    }
    return parseInt(str.toLowerCase().charAt(14), 16);
  }

  function normalizeUuidInput(raw) {
    if (typeof raw !== "string") {
      return null;
    }
    let cleaned = raw.trim();
    const original = cleaned;
    const notes = [];

    if (!cleaned) {
      return null;
    }
    if (
      (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
      (cleaned.startsWith("'") && cleaned.endsWith("'"))
    ) {
      cleaned = cleaned.slice(1, -1).trim();
      notes.push("quotes stripped");
    }
    if (/^urn:uuid:/i.test(cleaned)) {
      cleaned = cleaned.slice(9).trim();
      notes.push("URN prefix stripped");
    }
    if (cleaned.startsWith("{") && cleaned.endsWith("}")) {
      cleaned = cleaned.slice(1, -1).trim();
      notes.push("braces stripped");
    }

    if (UUID_REGEX.test(cleaned)) {
      const canonical = cleaned.toLowerCase();
      if (cleaned !== canonical) {
        notes.push("normalized to lowercase");
      }
      return {
        canonical: canonical,
        original: original,
        normalizedFrom: notes.length ? notes.join(", ") : null
      };
    }

    if (HEX32_REGEX.test(cleaned)) {
      const canonical = hexToHyphenated(cleaned.toLowerCase());
      notes.push("hyphens inserted");
      return {
        canonical: canonical,
        original: original,
        normalizedFrom: notes.join(", ")
      };
    }

    return null;
  }

  // RFC-4122 UUID v1 (time-based with Gregorian epoch)
  let uuidV1State = null;

  function getUuidV1State() {
    if (uuidV1State) {
      return uuidV1State;
    }
    const raw = storageGet(STATE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (
          typeof parsed.nodeHex === "string" &&
          /^[0-9a-f]{12}$/.test(parsed.nodeHex) &&
          Number.isInteger(parsed.clockSeq) &&
          parsed.clockSeq >= 0 &&
          parsed.clockSeq <= 0x3fff
        ) {
          uuidV1State = {
            nodeHex: parsed.nodeHex,
            clockSeq: parsed.clockSeq,
            lastMs: 0,
            subMs: 0
          };
          return uuidV1State;
        }
      } catch (_err) {
        // Fall through to generate fresh node/clockSeq
      }
    }

    const node = randomBytes(6);
    node[0] |= 0x01; // RFC-4122 Section 4.5 multicast bit
    const seqBytes = randomBytes(2);
    const clockSeq = ((seqBytes[0] << 8) | seqBytes[1]) & 0x3fff;

    uuidV1State = {
      nodeHex: bytesToHex(node),
      clockSeq: clockSeq,
      lastMs: 0,
      subMs: 0
    };
    storageSet(
      STATE_KEY,
      JSON.stringify({ nodeHex: uuidV1State.nodeHex, clockSeq: uuidV1State.clockSeq })
    );
    return uuidV1State;
  }

  function generateUuidV1() {
    const state = getUuidV1State();
    const nowMs = Date.now();

    if (nowMs > state.lastMs) {
      state.lastMs = nowMs;
      state.subMs = 0;
    } else if (nowMs === state.lastMs) {
      state.subMs += 1;
      if (state.subMs >= 10000) {
        state.clockSeq = (state.clockSeq + 1) & 0x3fff;
        state.subMs = 0;
        storageSet(
          STATE_KEY,
          JSON.stringify({ nodeHex: state.nodeHex, clockSeq: state.clockSeq })
        );
      }
    } else {
      state.clockSeq = (state.clockSeq + 1) & 0x3fff;
      state.lastMs = nowMs;
      state.subMs = 0;
      storageSet(
        STATE_KEY,
        JSON.stringify({ nodeHex: state.nodeHex, clockSeq: state.clockSeq })
      );
    }

    const timestamp =
      BigInt(state.lastMs) * 10000n +
      BigInt(state.subMs) +
      GREGORIAN_EPOCH_OFFSET_100NS;

    const timeLow = (timestamp & 0xffffffffn).toString(16).padStart(8, "0");
    const timeMid = ((timestamp >> 32n) & 0xffffn).toString(16).padStart(4, "0");
    const timeHiAndVersion = (((timestamp >> 48n) & 0x0fffn) | 0x1000n)
      .toString(16)
      .padStart(4, "0");
    const clockSeqHiAndReserved = (((state.clockSeq >> 8) & 0x3f) | 0x80)
      .toString(16)
      .padStart(2, "0");
    const clockSeqLow = (state.clockSeq & 0xff).toString(16).padStart(2, "0");

    return (
      timeLow +
      "-" +
      timeMid +
      "-" +
      timeHiAndVersion +
      "-" +
      clockSeqHiAndReserved +
      clockSeqLow +
      "-" +
      state.nodeHex
    );
  }

  // RFC-4122 UUID v4 (cryptographically random)
  function generateUuidV4() {
    const bytes = randomBytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return bytesToUuid(bytes);
  }

  // RFC-9562 UUID v7 (Unix epoch millisecond time-ordered, monotonic within same ms)
  let v7LastMs = 0;
  let v7Seq = 0;

  function generateUuidV7() {
    const nowMs = Date.now();
    if (nowMs > v7LastMs) {
      v7LastMs = nowMs;
      const seed = randomBytes(2);
      // Keep top bit clear so bursts inside the same ms stay strictly monotonic
      v7Seq = ((seed[0] & 0x07) << 8) | seed[1];
    } else {
      v7Seq = (v7Seq + 1) & 0x0fff;
      if (v7Seq === 0) {
        v7LastMs += 1;
      }
    }

    const bytes = randomBytes(16);
    let ts = BigInt(v7LastMs);
    for (let i = 5; i >= 0; i -= 1) {
      bytes[i] = Number(ts & 0xffn);
      ts >>= 8n;
    }
    bytes[6] = 0x70 | ((v7Seq >> 8) & 0x0f);
    bytes[7] = v7Seq & 0xff;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    return bytesToUuid(bytes);
  }

  // RFC-1321 MD5
  const MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ];
  const MD5_K = new Uint32Array(64);
  for (let i = 0; i < 64; i += 1) {
    MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  function rotl(x, n) {
    return ((x << n) | (x >>> (32 - n))) >>> 0;
  }

  function md5Bytes(input) {
    const origLen = input.length;
    const bitLen = origLen * 8;
    const padLen = ((56 - ((origLen + 1) % 64)) + 64) % 64;
    const msg = new Uint8Array(origLen + 1 + padLen + 8);
    msg.set(input, 0);
    msg[origLen] = 0x80;

    const view = new DataView(msg.buffer);
    view.setUint32(msg.length - 8, bitLen >>> 0, true);
    view.setUint32(msg.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    const M = new Uint32Array(16);
    for (let offset = 0; offset < msg.length; offset += 64) {
      for (let i = 0; i < 16; i += 1) {
        M[i] = view.getUint32(offset + i * 4, true);
      }
      let A = a0;
      let B = b0;
      let C = c0;
      let D = d0;

      for (let i = 0; i < 64; i += 1) {
        let F;
        let g;
        if (i < 16) {
          F = (B & C) | (~B & D);
          g = i;
        } else if (i < 32) {
          F = (D & B) | (~D & C);
          g = (5 * i + 1) % 16;
        } else if (i < 48) {
          F = B ^ C ^ D;
          g = (3 * i + 5) % 16;
        } else {
          F = C ^ (B | ~D);
          g = (7 * i) % 16;
        }
        F = (F + A + MD5_K[i] + M[g]) >>> 0;
        A = D;
        D = C;
        C = B;
        B = (B + rotl(F, MD5_S[i])) >>> 0;
      }

      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }

    const digest = new Uint8Array(16);
    const dv = new DataView(digest.buffer);
    dv.setUint32(0, a0, true);
    dv.setUint32(4, b0, true);
    dv.setUint32(8, c0, true);
    dv.setUint32(12, d0, true);
    return digest;
  }

  // FIPS 180-4 SHA-1
  function sha1Bytes(input) {
    const origLen = input.length;
    const bitLen = origLen * 8;
    const padLen = ((56 - ((origLen + 1) % 64)) + 64) % 64;
    const msg = new Uint8Array(origLen + 1 + padLen + 8);
    msg.set(input, 0);
    msg[origLen] = 0x80;

    const view = new DataView(msg.buffer);
    view.setUint32(msg.length - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);
    view.setUint32(msg.length - 4, bitLen >>> 0, false);

    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;

    const W = new Uint32Array(80);
    for (let offset = 0; offset < msg.length; offset += 64) {
      for (let i = 0; i < 16; i += 1) {
        W[i] = view.getUint32(offset + i * 4, false);
      }
      for (let i = 16; i < 80; i += 1) {
        W[i] = rotl(W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16], 1);
      }

      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;

      for (let i = 0; i < 80; i += 1) {
        let f;
        let k;
        if (i < 20) {
          f = (b & c) | (~b & d);
          k = 0x5a827999;
        } else if (i < 40) {
          f = b ^ c ^ d;
          k = 0x6ed9eba1;
        } else if (i < 60) {
          f = (b & c) | (b & d) | (c & d);
          k = 0x8f1bbcdc;
        } else {
          f = b ^ c ^ d;
          k = 0xca62c1d6;
        }

        const temp = (rotl(a, 5) + f + e + k + W[i]) >>> 0;
        e = d;
        d = c;
        c = rotl(b, 30);
        b = a;
        a = temp;
      }

      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
    }

    const digest = new Uint8Array(20);
    const dv = new DataView(digest.buffer);
    dv.setUint32(0, h0, false);
    dv.setUint32(4, h1, false);
    dv.setUint32(8, h2, false);
    dv.setUint32(12, h3, false);
    dv.setUint32(16, h4, false);
    return digest;
  }

  // RFC-4122 UUID v3 (MD5 name-based)
  function generateUuidV3(namespaceUuid, name) {
    const normalized = normalizeUuidInput(namespaceUuid);
    if (!normalized) {
      throw new Error("Invalid namespace UUID");
    }
    const hash = md5Bytes(concatBytes(uuidToBytes(normalized.canonical), utf8ToBytes(String(name))));
    hash[6] = (hash[6] & 0x0f) | 0x30;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    return bytesToUuid(hash);
  }

  // RFC-4122 UUID v5 (SHA-1 name-based)
  function generateUuidV5(namespaceUuid, name) {
    const normalized = normalizeUuidInput(namespaceUuid);
    if (!normalized) {
      throw new Error("Invalid namespace UUID");
    }
    const hash = sha1Bytes(concatBytes(uuidToBytes(normalized.canonical), utf8ToBytes(String(name))));
    const out = hash.slice(0, 16);
    out[6] = (out[6] & 0x0f) | 0x50;
    out[8] = (out[8] & 0x3f) | 0x80;
    return bytesToUuid(out);
  }

  function formatUuid(canonicalUuid, options) {
    const opts = options || {};
    let out = canonicalUuid.toLowerCase();

    if (opts.urn) {
      out = "urn:uuid:" + out;
    } else {
      if (opts.hyphens === false) {
        out = out.replace(/-/g, "");
      }
      if (opts.braces) {
        out = "{" + out + "}";
      }
    }

    if (opts.uppercase) {
      out = out.toUpperCase();
    }
    if (opts.quotes) {
      out = '"' + out + '"';
    }
    return out;
  }

  function getVariantName(canonical) {
    const nibble = parseInt(canonical.charAt(19), 16);
    if (nibble <= 7) {
      return "NCS backward compatibility";
    }
    if (nibble <= 11) {
      return "RFC 4122 / RFC 9562";
    }
    if (nibble <= 13) {
      return "Microsoft GUID";
    }
    return "Future / Reserved";
  }

  function getVersionLabel(version, canonical) {
    if (canonical === NIL_UUID) {
      return "Nil UUID (Version 0)";
    }
    if (canonical === MAX_UUID) {
      return "Max UUID (RFC 9562)";
    }
    const labels = {
      0: "Version 0 (Non-standard / Nil-like)",
      1: "Version 1 — Time-based (Gregorian epoch + node)",
      2: "Version 2 — DCE Security",
      3: "Version 3 — Name-based (MD5)",
      4: "Version 4 — Random",
      5: "Version 5 — Name-based (SHA-1)",
      6: "Version 6 — Reordered time-based (RFC 9562)",
      7: "Version 7 — Unix Epoch time-ordered (RFC 9562)",
      8: "Version 8 — Custom (RFC 9562)"
    };
    return labels[version] || "Version " + version + " (Unknown / Custom)";
  }

  function decodeTimestamp(canonical, version) {
    try {
      const parts = canonical.split("-");
      if (version === 1) {
        const ts100ns = BigInt("0x" + parts[2].slice(1) + parts[1] + parts[0]);
        const ms = Number((ts100ns - GREGORIAN_EPOCH_OFFSET_100NS) / 10000n);
        if (Number.isFinite(ms) && Math.abs(ms) < 8.64e15) {
          return new Date(ms);
        }
      } else if (version === 6) {
        const ts100ns = BigInt("0x" + parts[0] + parts[1] + parts[2].slice(1));
        const ms = Number((ts100ns - GREGORIAN_EPOCH_OFFSET_100NS) / 10000n);
        if (Number.isFinite(ms) && Math.abs(ms) < 8.64e15) {
          return new Date(ms);
        }
      } else if (version === 7) {
        const ms = Number(BigInt("0x" + parts[0] + parts[1]));
        if (Number.isFinite(ms) && Math.abs(ms) < 8.64e15) {
          return new Date(ms);
        }
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function getUuidSegments(canonical, version) {
    const parts = canonical.split("-");
    if (version === 1) {
      return [
        { role: "time-low", label: "time_low", value: parts[0] },
        { role: "time-mid", label: "time_mid", value: parts[1] },
        { role: "version", label: "ver + time_hi", value: parts[2] },
        { role: "variant", label: "clock_seq", value: parts[3] },
        { role: "node", label: "node (48-bit)", value: parts[4] }
      ];
    }
    if (version === 7) {
      return [
        { role: "time-low", label: "unix_ts_ms (hi)", value: parts[0] },
        { role: "time-mid", label: "unix_ts_ms (lo)", value: parts[1] },
        { role: "version", label: "ver + rand_a", value: parts[2] },
        { role: "variant", label: "var + rand_b", value: parts[3] },
        { role: "node", label: "rand_b", value: parts[4] }
      ];
    }
    if (version === 3 || version === 5) {
      const alg = version === 3 ? "MD5" : "SHA-1";
      return [
        { role: "time-low", label: alg + " hash", value: parts[0] },
        { role: "time-mid", label: alg + " hash", value: parts[1] },
        { role: "version", label: "ver + hash", value: parts[2] },
        { role: "variant", label: "var + hash", value: parts[3] },
        { role: "node", label: alg + " hash", value: parts[4] }
      ];
    }
    return [
      { role: "time-low", label: "random", value: parts[0] },
      { role: "time-mid", label: "random", value: parts[1] },
      { role: "version", label: "ver + random", value: parts[2] },
      { role: "variant", label: "var + random", value: parts[3] },
      { role: "node", label: "random", value: parts[4] }
    ];
  }

  function parseUuidDetails(raw) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) {
      return { valid: false, raw: "", error: "Please enter a UUID to inspect." };
    }

    const normalized = normalizeUuidInput(trimmed);
    if (!normalized) {
      const message =
        trimmed.length === 36
          ? "The UUID - " + trimmed.toLowerCase() + " is not valid."
          : "Invalid UUID format. Expected 36-character 8-4-4-4-12 hex (32-char hex, braces, or urn:uuid: also accepted).";
      return {
        valid: false,
        raw: trimmed,
        message: message,
        error: message
      };
    }

    const canonical = normalized.canonical;
    const isNil = canonical === NIL_UUID;
    const isMax = canonical === MAX_UUID;
    const version = isNil ? 0 : getUuidVersion(canonical);
    const variant = getVariantName(canonical);
    const parts = canonical.split("-");
    const decodedDate = !isNil && !isMax ? decodeTimestamp(canonical, version) : null;

    let clockSeq = null;
    let node = null;
    let nodeMulticast = null;
    if (version === 1) {
      const csVal = ((parseInt(parts[3].slice(0, 2), 16) & 0x3f) << 8) | parseInt(parts[3].slice(2, 4), 16);
      clockSeq = csVal;
      node = parts[4].match(/.{2}/g).join(":");
      nodeMulticast = (parseInt(parts[4].slice(0, 2), 16) & 1) === 1;
    }

    return {
      valid: true,
      raw: trimmed,
      canonical: canonical,
      normalizedFrom: normalized.normalizedFrom,
      isNil: isNil,
      isMax: isMax,
      version: version,
      versionLabel: getVersionLabel(version, canonical),
      variant: variant,
      timestampIso: decodedDate ? decodedDate.toISOString() : null,
      timestampLocal: decodedDate ? decodedDate.toLocaleString() : null,
      clockSeq: clockSeq,
      node: node,
      nodeRaw: version === 1 ? parts[4] : null,
      nodeMulticast: nodeMulticast,
      segments: getUuidSegments(canonical, version),
      validateMessage: "The UUID - " + canonical + " is valid and its version is " + version,
      versionMessage: "The version of UUID - " + canonical + " is " + version
    };
  }

  function validateUuidMessage(input) {
    const trimmed = typeof input === "string" ? input.trim() : "";
    const normalized = trimmed.toLowerCase();
    if (!isValidUuid(normalized)) {
      return "The UUID - " + normalized + " is not valid.";
    }
    return "The UUID - " + normalized + " is valid and its version is " + getUuidVersion(normalized);
  }

  function uuidVersionMessage(input) {
    const trimmed = typeof input === "string" ? input.trim() : "";
    const normalized = trimmed.toLowerCase();
    if (!isValidUuid(normalized)) {
      return "The UUID - " + normalized + " is not valid.";
    }
    return "The version of UUID - " + normalized + " is " + getUuidVersion(normalized);
  }

  // ==========================================================
  // ULID (Crockford Base32, 48-bit Unix ms + 80-bit random)
  // ==========================================================
  const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const ULID_REGEX = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/i;
  let ulidLastMs = 0;
  let ulidLastRand = new Uint8Array(10);

  function encodeBase32Bytes(bytes, charsCount) {
    let bits = 0n;
    for (let i = 0; i < bytes.length; i += 1) {
      bits = (bits << 8n) | BigInt(bytes[i]);
    }
    let out = "";
    for (let i = 0; i < charsCount; i += 1) {
      out = CROCKFORD[Number(bits & 31n)] + out;
      bits >>= 5n;
    }
    return out;
  }

  function decodeCrockford(str) {
    let bits = 0n;
    const upper = str.toUpperCase();
    for (let i = 0; i < upper.length; i += 1) {
      const idx = CROCKFORD.indexOf(upper[i]);
      if (idx === -1) {
        return null;
      }
      bits = (bits << 5n) | BigInt(idx);
    }
    return bits;
  }

  function generateUlid() {
    const nowMs = Date.now();
    let randBytes;
    if (nowMs > ulidLastMs) {
      ulidLastMs = nowMs;
      randBytes = randomBytes(10);
      // Reserve top bit cleared slightly only when rolling; pure random is fine for monotonic carry
      ulidLastRand = randBytes;
    } else {
      randBytes = ulidLastRand.slice();
      let carry = 1;
      for (let i = 9; i >= 0 && carry; i -= 1) {
        const sum = randBytes[i] + carry;
        randBytes[i] = sum & 0xff;
        carry = sum >> 8;
      }
      if (carry) {
        ulidLastMs += 1;
      }
      ulidLastRand = randBytes;
    }

    let ts = BigInt(ulidLastMs);
    let tsChars = "";
    for (let i = 0; i < 10; i += 1) {
      tsChars = CROCKFORD[Number(ts & 31n)] + tsChars;
      ts >>= 5n;
    }
    return tsChars + encodeBase32Bytes(randBytes, 16);
  }

  function parseUlid(raw) {
    const cleaned = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    if (!ULID_REGEX.test(cleaned)) {
      return { valid: false, raw: raw };
    }
    const tsVal = decodeCrockford(cleaned.slice(0, 10));
    const date = new Date(Number(tsVal));
    return {
      valid: true,
      kind: "ULID",
      canonical: cleaned,
      timestampPart: cleaned.slice(0, 10),
      randomPart: cleaned.slice(10),
      timestampIso: date.toISOString(),
      timestampLocal: date.toLocaleString(),
      segments: [
        { role: "time-low", label: "timestamp (48-bit)", value: cleaned.slice(0, 10) },
        { role: "node", label: "randomness (80-bit)", value: cleaned.slice(10) }
      ]
    };
  }

  // ==========================================================
  // NanoID (Unbiased bitmask rejection sampling + collision math)
  // ==========================================================
  const NANOID_ALPHABETS = {
    url: { label: "URL-safe (64)", value: "_-0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    alnum: { label: "Alphanumeric (62)", value: "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    lower: { label: "Lower + Digits (36)", value: "0123456789abcdefghijklmnopqrstuvwxyz" },
    hex: { label: "Hex (16)", value: "0123456789abcdef" },
    digits: { label: "Digits (10)", value: "0123456789" },
    clean: { label: "No Lookalikes (49)", value: "346789ABCDEFGHJKLMNPQRTUVWXYabcdefghijkmnpqrtwxyz" }
  };

  function generateNanoid(length, alphabet) {
    const size = Math.max(4, Math.min(128, Math.floor(Number(length) || 21)));
    const chars = typeof alphabet === "string" && alphabet.length >= 2
      ? Array.from(new Set(alphabet)).join("")
      : NANOID_ALPHABETS.url.value;
    if (chars.length < 2) {
      throw new Error("Alphabet must contain at least 2 unique characters");
    }

    const mask = (2 << Math.floor(Math.log(chars.length - 1) / Math.LN2)) - 1;
    const step = Math.ceil((1.6 * mask * size) / chars.length);
    let id = "";
    while (id.length < size) {
      const bytes = randomBytes(step);
      for (let i = 0; i < bytes.length && id.length < size; i += 1) {
        const idx = bytes[i] & mask;
        if (idx < chars.length) {
          id += chars[idx];
        }
      }
    }
    return id;
  }

  function formatDurationSeconds(sec) {
    if (!Number.isFinite(sec) || sec <= 0) {
      return "< 1 second";
    }
    if (sec < 60) {
      return sec.toFixed(sec < 10 ? 1 : 0) + " seconds";
    }
    const mins = sec / 60;
    if (mins < 60) {
      return mins.toFixed(0) + " minutes";
    }
    const hours = mins / 60;
    if (hours < 24) {
      return hours.toFixed(0) + " hours";
    }
    const days = hours / 24;
    if (days < 365.25) {
      return days.toFixed(0) + " days";
    }
    const years = days / 365.25;
    if (years < 1e3) {
      return years.toFixed(0) + " years";
    }
    if (years < 1e6) {
      return (years / 1e3).toFixed(1) + " thousand years";
    }
    if (years < 1e9) {
      return (years / 1e6).toFixed(1) + " million years";
    }
    if (years < 1e12) {
      return (years / 1e9).toFixed(1) + " billion years";
    }
    return years.toExponential(1) + " years";
  }

  function estimateCollision(length, alphabetLength, ratePerSec) {
    const size = Math.max(1, Number(length) || 21);
    const alpha = Math.max(2, Number(alphabetLength) || 64);
    const rate = Math.max(1, Number(ratePerSec) || 1000);
    const entropyBits = size * Math.log2(alpha);
    // Approximate IDs for 1% collision probability: sqrt(2 * N * -ln(0.99))
    const lnFactor = Math.sqrt(2 * -Math.log(0.99));
    const log10Ids = Math.log10(lnFactor) + (entropyBits * Math.LN2) / (2 * Math.LN10);
    const log10Sec = log10Ids - Math.log10(rate);
    const seconds = log10Sec > 300 ? Infinity : Math.pow(10, log10Sec);
    return {
      entropyBits: entropyBits,
      durationLabel: seconds === Infinity ? "> 10^290 years" : formatDurationSeconds(seconds),
      idsForOnePercent: log10Ids > 21 ? "~10^" + Math.round(log10Ids) : "~" + Math.round(Math.pow(10, log10Ids)).toLocaleString()
    };
  }

  // ==========================================================
  // MongoDB-style ObjectID (12 bytes = 24 hex chars)
  // ==========================================================
  const OBJECTID_REGEX = /^[0-9a-f]{24}$/i;
  const oidRandom = randomBytes(5);
  let oidCounter = ((randomBytes(1)[0] << 16) | (randomBytes(1)[0] << 8) | randomBytes(1)[0]) & 0xffffff;

  function generateObjectId() {
    const bytes = new Uint8Array(12);
    const sec = Math.floor(Date.now() / 1000) >>> 0;
    bytes[0] = (sec >>> 24) & 0xff;
    bytes[1] = (sec >>> 16) & 0xff;
    bytes[2] = (sec >>> 8) & 0xff;
    bytes[3] = sec & 0xff;
    bytes.set(oidRandom, 4);
    oidCounter = (oidCounter + 1) & 0xffffff;
    bytes[9] = (oidCounter >>> 16) & 0xff;
    bytes[10] = (oidCounter >>> 8) & 0xff;
    bytes[11] = oidCounter & 0xff;
    return bytesToHex(bytes);
  }

  function parseObjectId(raw) {
    const cleaned = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!OBJECTID_REGEX.test(cleaned)) {
      return { valid: false, raw: raw };
    }
    const sec = parseInt(cleaned.slice(0, 8), 16);
    const randHex = cleaned.slice(8, 18);
    const counter = parseInt(cleaned.slice(18, 24), 16);
    const date = new Date(sec * 1000);
    return {
      valid: true,
      kind: "ObjectID",
      canonical: cleaned,
      timestampSec: sec,
      timestampIso: date.toISOString(),
      timestampLocal: date.toLocaleString(),
      randomHex: randHex,
      counter: counter,
      segments: [
        { role: "time-low", label: "timestamp (4B)", value: cleaned.slice(0, 8) },
        { role: "variant", label: "random (5B)", value: randHex },
        { role: "node", label: "counter (3B)", value: cleaned.slice(18, 24) }
      ]
    };
  }

  // ==========================================================
  // Base58 / Base64 / Decimal Bidirectional UUID Converter
  // ==========================================================
  const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

  function bytesToBase58(bytes) {
    let leadingZeros = 0;
    while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
      leadingZeros += 1;
    }
    let val = 0n;
    for (let i = 0; i < bytes.length; i += 1) {
      val = (val << 8n) | BigInt(bytes[i]);
    }
    let encoded = "";
    while (val > 0n) {
      encoded = BASE58_ALPHABET[Number(val % 58n)] + encoded;
      val /= 58n;
    }
    return "1".repeat(leadingZeros) + encoded;
  }

  function base58ToBytes(str) {
    let leadingOnes = 0;
    while (leadingOnes < str.length && str[leadingOnes] === "1") {
      leadingOnes += 1;
    }
    let val = 0n;
    for (let i = leadingOnes; i < str.length; i += 1) {
      const idx = BASE58_ALPHABET.indexOf(str[i]);
      if (idx === -1) {
        return null;
      }
      val = val * 58n + BigInt(idx);
    }
    const hexBody = val === 0n ? "" : val.toString(16);
    const paddedHex = hexBody.length % 2 ? "0" + hexBody : hexBody;
    const totalLen = leadingOnes + paddedHex.length / 2;
    if (totalLen !== 16) {
      return null;
    }
    const out = new Uint8Array(16);
    for (let i = 0; i < paddedHex.length / 2; i += 1) {
      out[leadingOnes + i] = parseInt(paddedHex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    if (typeof btoa === "function") {
      let bin = "";
      for (let i = 0; i < bytes.length; i += 1) {
        bin += String.fromCharCode(bytes[i]);
      }
      return btoa(bin);
    }
    return Buffer.from(bytes).toString("base64");
  }

  function base64ToBytes(str) {
    try {
      const standard = str.replace(/-/g, "+").replace(/_/g, "/");
      const padded = standard + "=".repeat((4 - (standard.length % 4)) % 4);
      let bin;
      if (typeof atob === "function") {
        bin = atob(padded);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) {
          out[i] = bin.charCodeAt(i);
        }
        return out;
      }
      return new Uint8Array(Buffer.from(padded, "base64"));
    } catch (_err) {
      return null;
    }
  }

  function decodeAnyUuidFormat(raw, formatHint) {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) {
      return null;
    }
    const hint = formatHint || "auto";

    if (hint === "uuid") {
      const direct = normalizeUuidInput(trimmed);
      return direct ? { canonical: direct.canonical, sourceFormat: direct.normalizedFrom || "Canonical UUID" } : null;
    }
    if (hint === "base64") {
      const b = base64ToBytes(trimmed);
      return b && b.length === 16 ? { canonical: bytesToUuid(b), sourceFormat: "Base64 / Base64URL" } : null;
    }
    if (hint === "base58") {
      const b = base58ToBytes(trimmed);
      return b && b.length === 16 ? { canonical: bytesToUuid(b), sourceFormat: "Base58" } : null;
    }
    if (hint === "decimal") {
      if (!/^\d+$/.test(trimmed)) {
        return null;
      }
      try {
        const val = BigInt(trimmed);
        if (val >= 0n && val <= (1n << 128n) - 1n) {
          return { canonical: hexToHyphenated(val.toString(16).padStart(32, "0")), sourceFormat: "Decimal (128-bit integer)" };
        }
      } catch (_err) {
        return null;
      }
      return null;
    }

    const direct = normalizeUuidInput(trimmed);
    if (direct) {
      return { canonical: direct.canonical, sourceFormat: direct.normalizedFrom || "Canonical UUID" };
    }
    // 128-bit Decimal BigInt
    if (/^\d+$/.test(trimmed)) {
      try {
        const val = BigInt(trimmed);
        if (val >= 0n && val <= (1n << 128n) - 1n) {
          const hex = val.toString(16).padStart(32, "0");
          return { canonical: hexToHyphenated(hex), sourceFormat: "Decimal (128-bit integer)" };
        }
      } catch (_err) {
        return null;
      }
    }
    // Base64 (24 chars with padding) or Base64URL (22 chars whose last char is A, Q, g, or w)
    const looksLikeBase64 =
      /^[A-Za-z0-9+/]{22}==$/.test(trimmed) ||
      (/^[A-Za-z0-9+/_-]{22}$/.test(trimmed) && (
        /[+/_-]/.test(trimmed) || /[AQgw]/.test(trimmed.charAt(21))
      ));
    if (looksLikeBase64) {
      const b = base64ToBytes(trimmed);
      if (b && b.length === 16) {
        return { canonical: bytesToUuid(b), sourceFormat: "Base64 / Base64URL" };
      }
    }
    // Base58 (16-22 chars)
    if (/^[1-9A-HJ-NP-Za-km-z]{16,22}$/.test(trimmed)) {
      const b = base58ToBytes(trimmed);
      if (b && b.length === 16) {
        return { canonical: bytesToUuid(b), sourceFormat: "Base58" };
      }
    }
    // Final fallback for unpadded non-canonical Base64
    if (/^[A-Za-z0-9+/=_-]{22,24}$/.test(trimmed)) {
      const b = base64ToBytes(trimmed);
      if (b && b.length === 16) {
        return { canonical: bytesToUuid(b), sourceFormat: "Base64 / Base64URL" };
      }
    }
    return null;
  }

  function convertUuidFormats(raw, formatHint) {
    const decoded = decodeAnyUuidFormat(raw, formatHint);
    if (!decoded) {
      return { valid: false, error: "Enter a valid UUID (canonical, 32-hex, {braced}, urn:uuid:, Base64, Base64URL, Base58, or 128-bit decimal)." };
    }
    const canonical = decoded.canonical;
    const compact = canonical.replace(/-/g, "");
    const bytes = uuidToBytes(canonical);
    const b64 = bytesToBase64(bytes);
    const b64Url = b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const b58 = bytesToBase58(bytes);
    const decimal = BigInt("0x" + compact).toString(10);
    const binary = Array.from(bytes, function (b) {
      return b.toString(2).padStart(8, "0");
    }).join(" ");
    const byteArray = "[" + Array.from(bytes, function (b) {
      return "0x" + b.toString(16).padStart(2, "0");
    }).join(", ") + "]";

    return {
      valid: true,
      sourceFormat: decoded.sourceFormat,
      canonical: canonical,
      formats: [
        { label: "Canonical (RFC 4122)", value: canonical },
        { label: "Uppercase", value: canonical.toUpperCase() },
        { label: "Compact Hex (32)", value: compact },
        { label: "Braced GUID", value: "{" + canonical + "}" },
        { label: "URN", value: "urn:uuid:" + canonical },
        { label: "Base64", value: b64 },
        { label: "Base64URL (22 chars)", value: b64Url },
        { label: "Base58 (ShortUUID)", value: b58 },
        { label: "Decimal (128-bit BigInt)", value: decimal },
        { label: "Byte Array (Hex)", value: byteArray },
        { label: "SQL (MySQL UNHEX)", value: "UNHEX('" + compact + "')" },
        { label: "SQL (PostgreSQL)", value: "'" + canonical + "'::uuid" },
        { label: "Binary (128-bit)", value: binary, wide: true }
      ]
    };
  }

  const api = {
    NAMESPACES: NAMESPACES,
    NANOID_ALPHABETS: NANOID_ALPHABETS,
    NIL_UUID: NIL_UUID,
    MAX_UUID: MAX_UUID,
    isValidUuid: isValidUuid,
    normalizeUuidInput: normalizeUuidInput,
    getUuidVersion: getUuidVersion,
    generateUuidV1: generateUuidV1,
    generateUuidV3: generateUuidV3,
    generateUuidV4: generateUuidV4,
    generateUuidV5: generateUuidV5,
    generateUuidV7: generateUuidV7,
    generateUlid: generateUlid,
    parseUlid: parseUlid,
    generateNanoid: generateNanoid,
    estimateCollision: estimateCollision,
    generateObjectId: generateObjectId,
    parseObjectId: parseObjectId,
    convertUuidFormats: convertUuidFormats,
    decodeAnyUuidFormat: decodeAnyUuidFormat,
    formatUuid: formatUuid,
    getUuidSegments: getUuidSegments,
    parseUuidDetails: parseUuidDetails,
    validateUuidMessage: validateUuidMessage,
    uuidVersionMessage: uuidVersionMessage
  };

  global.UuidCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
