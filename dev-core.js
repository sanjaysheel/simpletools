(function (global) {
  "use strict";

  const UuidCore = global.UuidCore || (typeof require === "function" ? require("./uuid-core.js") : null);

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

  function randomUint32() {
    const b = randomBytes(4);
    return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  }

  function randomInt(maxExclusive) {
    if (maxExclusive <= 1) {
      return 0;
    }
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
    let x;
    do {
      x = randomUint32();
    } while (x >= limit);
    return x % maxExclusive;
  }

  function bytesToHex(bytes) {
    let hex = "";
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, "0");
    }
    return hex;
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

  function bytesToUtf8(bytes) {
    if (typeof TextDecoder === "function") {
      return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return decodeURIComponent(escape(bin));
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

  function base64UrlToBytes(str) {
    const standard = str.replace(/-/g, "+").replace(/_/g, "/");
    const padded = standard + "=".repeat((4 - (standard.length % 4)) % 4);
    if (typeof atob === "function") {
      const bin = atob(padded);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    }
    return new Uint8Array(Buffer.from(padded, "base64"));
  }

  // ==========================================================
  // Snowflake 64-bit ID Generator & Decoder
  // ==========================================================
  const SNOWFLAKE_EPOCHS = {
    discord: { label: "Discord (2015-01-01)", ms: 1420070400000 },
    twitter: { label: "Twitter (2010-11-04)", ms: 1288834974657 },
    unix2020: { label: "Custom (2020-01-01)", ms: 1577836800000 }
  };

  let sfLastMs = 0n;
  let sfSeq = 0n;

  function generateSnowflake(epochMs, datacenterId, workerId) {
    const epoch = BigInt(Math.floor(Number(epochMs) || SNOWFLAKE_EPOCHS.discord.ms));
    const dc = BigInt(Math.max(0, Math.min(31, Math.floor(Number(datacenterId) || 0))));
    const wk = BigInt(Math.max(0, Math.min(31, Math.floor(Number(workerId) || 0))));

    let now = BigInt(Date.now());
    if (now < epoch) {
      now = epoch;
    }
    if (now === sfLastMs) {
      sfSeq = (sfSeq + 1n) & 0xfffn;
      if (sfSeq === 0n) {
        now = sfLastMs + 1n;
      }
    } else if (now > sfLastMs) {
      sfSeq = 0n;
    } else {
      // Clock rollback guard
      now = sfLastMs;
      sfSeq = (sfSeq + 1n) & 0xfffn;
      if (sfSeq === 0n) {
        now += 1n;
      }
    }
    sfLastMs = now;

    const id = ((now - epoch) << 22n) | (dc << 17n) | (wk << 12n) | sfSeq;
    return id.toString(10);
  }

  function parseSnowflake(raw, epochMs) {
    const cleaned = typeof raw === "string" ? raw.trim() : "";
    if (!/^\d{1,20}$/.test(cleaned)) {
      return { valid: false, error: "Snowflake ID must be a positive 64-bit decimal integer." };
    }
    try {
      const id = BigInt(cleaned);
      if (id < 0n || id > (1n << 63n) - 1n) {
        return { valid: false, error: "Snowflake ID is out of 63-bit positive range." };
      }
      const epoch = BigInt(Math.floor(Number(epochMs) || SNOWFLAKE_EPOCHS.discord.ms));
      const tsOffset = id >> 22n;
      const datacenterId = Number((id >> 17n) & 0x1fn);
      const workerId = Number((id >> 12n) & 0x1fn);
      const sequence = Number(id & 0xfffn);
      const timestampMs = Number(tsOffset + epoch);
      const date = new Date(timestampMs);
      const bin = id.toString(2).padStart(64, "0");

      return {
        valid: true,
        id: cleaned,
        epochMs: Number(epoch),
        timestampMs: timestampMs,
        timestampIso: Number.isFinite(date.getTime()) ? date.toISOString() : "Invalid date",
        timestampLocal: Number.isFinite(date.getTime()) ? date.toLocaleString() : "Invalid date",
        datacenterId: datacenterId,
        workerId: workerId,
        sequence: sequence,
        segments: [
          { role: "time-low", label: "timestamp (41b)", value: tsOffset.toString() },
          { role: "time-mid", label: "datacenter (5b)", value: String(datacenterId) },
          { role: "version", label: "worker (5b)", value: String(workerId) },
          { role: "node", label: "sequence (12b)", value: String(sequence) }
        ],
        binaryPreview: bin.slice(0, 1) + " " + bin.slice(1, 42) + " " + bin.slice(42, 47) + " " + bin.slice(47, 52) + " " + bin.slice(52)
      };
    } catch (_err) {
      return { valid: false, error: "Could not parse Snowflake ID." };
    }
  }

  // ==========================================================
  // API Key / Secret Token Generator
  // ==========================================================
  function generateApiKey(byteLength, format, prefix) {
    const len = Math.max(12, Math.min(96, Math.floor(Number(byteLength) || 32)));
    const fmt = format || "base64url";
    const pref = typeof prefix === "string" ? prefix : "";
    const bytes = randomBytes(len);
    let body;

    if (fmt === "hex") {
      body = bytesToHex(bytes);
    } else if (fmt === "base64") {
      body = bytesToBase64(bytes);
    } else if (fmt === "alnum") {
      const alpha = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
      const charsLen = Math.max(16, Math.round((len * 8) / Math.log2(alpha.length)));
      body = UuidCore ? UuidCore.generateNanoid(charsLen, alpha) : bytesToHex(bytes);
    } else {
      body = bytesToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }

    return pref + body;
  }

  // ==========================================================
  // Password & Passphrase Generator
  // ==========================================================
  const WORDLIST = [
    "anchor", "apple", "apron", "arbor", "arrow", "aspen", "atlas", "audio",
    "autumn", "badge", "bamboo", "banjo", "basin", "beacon", "berry", "birch",
    "bison", "blanket", "blossom", "boulder", "breeze", "bridge", "brook", "brush",
    "bubble", "bucket", "cabin", "cactus", "camel", "camera", "candle", "canyon",
    "canvas", "carbon", "carpet", "carrot", "castle", "cedar", "cellar", "chalk",
    "cherry", "chime", "cinder", "circle", "citrus", "clam", "cliff", "clock",
    "cloud", "clover", "cobalt", "coconut", "coffee", "comet", "compass", "copper",
    "coral", "corner", "cotton", "cradle", "creek", "crisp", "crown", "crystal",
    "cupcake", "current", "daisy", "dawn", "delta", "desert", "diamond", "dolphin",
    "dragon", "drift", "drizzle", "drum", "dune", "eagle", "echo", "ember",
    "emerald", "engine", "epoch", "falcon", "feather", "fennel", "ferry", "field",
    "fig", "finch", "fjord", "flame", "flint", "flora", "flute", "forest",
    "fossil", "fountain", "frost", "garden", "garnet", "geyser", "ginger", "glacier",
    "glass", "glider", "globe", "grain", "granite", "grape", "gravel", "grove",
    "guitar", "harbor", "harvest", "haven", "hazel", "hearth", "helmet", "heron",
    "hilltop", "hollow", "honey", "horizon", "igloo", "indigo", "ink", "island",
    "ivory", "jacket", "jade", "jasmine", "jasper", "jelly", "journey", "juniper",
    "kayak", "kettle", "kernel", "kestrel", "kite", "koala", "ladder", "lagoon",
    "lantern", "larch", "laurel", "lemon", "lichen", "lily", "linen", "lotus",
    "lumber", "lunar", "magnet", "mango", "maple", "marble", "meadow", "melon",
    "mesa", "meteor", "mint", "mirror", "mist", "mitten", "monarch", "moss",
    "muffin", "mulberry", "nebula", "nectar", "needle", "nest", "nickel", "nimbus",
    "nutmeg", "oasis", "ocean", "olive", "onyx", "opal", "orange", "orchid",
    "oriole", "osprey", "otter", "owl", "paddle", "panda", "paper", "parcel",
    "parchment", "parrot", "pebble", "pelican", "pencil", "pepper", "petal", "pewter",
    "phoenix", "piano", "picnic", "pillow", "pine", "planet", "plaza", "plover",
    "plum", "pocket", "poplar", "portal", "prism", "puffin", "pumpkin", "quartz",
    "quilt", "quiver", "rabbit", "radar", "radius", "rain", "raven", "reef",
    "ribbon", "ridge", "ripple", "river", "robin", "rocket", "rowan", "ruby",
    "saffron", "sail", "salmon", "sand", "sapphire", "saturn", "scarf", "sconce",
    "scroll", "shadow", "shell", "shingle", "sierra", "signal", "silver", "sketch",
    "sky", "slate", "snow", "socket", "solar", "sparrow", "spruce", "star"
  ];

  function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = randomInt(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function generatePassword(options) {
    const opts = options || {};
    const length = Math.max(8, Math.min(128, Math.floor(Number(opts.length) || 16)));
    const avoidAmb = Boolean(opts.avoidAmbiguous);

    const sets = [];
    if (opts.lower !== false) {
      sets.push(avoidAmb ? "abcdefghjkmnpqrstuvwxyz" : "abcdefghijklmnopqrstuvwxyz");
    }
    if (opts.upper !== false) {
      sets.push(avoidAmb ? "ABCDEFGHJKMNPQRSTUVWXYZ" : "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    }
    if (opts.digits !== false) {
      sets.push(avoidAmb ? "23456789" : "0123456789");
    }
    if (opts.symbols) {
      sets.push("!@#$%^&*()-_=+[]{}:;,.?");
    }
    if (!sets.length) {
      sets.push("abcdefghijklmnopqrstuvwxyz");
    }

    const pool = sets.join("");
    const chars = [];
    for (let i = 0; i < sets.length && chars.length < length; i += 1) {
      chars.push(sets[i][randomInt(sets[i].length)]);
    }
    while (chars.length < length) {
      chars.push(pool[randomInt(pool.length)]);
    }
    shuffleArray(chars);
    const value = chars.join("");
    const entropyBits = length * Math.log2(pool.length);
    return { value: value, entropyBits: entropyBits, strength: getStrengthLabel(entropyBits) };
  }

  function generatePassphrase(options) {
    const opts = options || {};
    const wordsCount = Math.max(3, Math.min(10, Math.floor(Number(opts.words) || 4)));
    const sep = typeof opts.separator === "string" ? opts.separator : "-";
    const capitalize = opts.capitalize !== false;
    const addNumber = Boolean(opts.addNumber);

    const chosen = [];
    for (let i = 0; i < wordsCount; i += 1) {
      let w = WORDLIST[randomInt(WORDLIST.length)];
      if (capitalize) {
        w = w.charAt(0).toUpperCase() + w.slice(1);
      }
      chosen.push(w);
    }
    let value = chosen.join(sep);
    let entropyBits = wordsCount * Math.log2(WORDLIST.length);
    if (addNumber) {
      value += sep + String(randomInt(100));
      entropyBits += Math.log2(100);
    }
    return { value: value, entropyBits: entropyBits, strength: getStrengthLabel(entropyBits) };
  }

  function getStrengthLabel(bits) {
    if (bits < 45) {
      return { label: "Weak", level: 1 };
    }
    if (bits < 65) {
      return { label: "Fair", level: 2 };
    }
    if (bits < 85) {
      return { label: "Strong", level: 3 };
    }
    return { label: "Very Strong", level: 4 };
  }

  // ==========================================================
  // Pure-JS MD5, SHA-1, SHA-256, SHA-512 (works offline & file://)
  // ==========================================================
  function rotr32(x, n) {
    return ((x >>> n) | (x << (32 - n))) >>> 0;
  }

  function rotl32(x, n) {
    return ((x << n) | (x >>> (32 - n))) >>> 0;
  }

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

  function md5Hex(input) {
    const data = utf8ToBytes(input);
    const bitLen = data.length * 8;
    const padLen = ((56 - ((data.length + 1) % 64)) + 64) % 64;
    const msg = new Uint8Array(data.length + 1 + padLen + 8);
    msg.set(data, 0);
    msg[data.length] = 0x80;
    const dv = new DataView(msg.buffer);
    dv.setUint32(msg.length - 8, bitLen >>> 0, true);
    dv.setUint32(msg.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;
    const M = new Uint32Array(16);

    for (let off = 0; off < msg.length; off += 64) {
      for (let i = 0; i < 16; i += 1) {
        M[i] = dv.getUint32(off + i * 4, true);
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
        B = (B + rotl32(F, MD5_S[i])) >>> 0;
      }
      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }
    const out = new Uint8Array(16);
    const outDv = new DataView(out.buffer);
    outDv.setUint32(0, a0, true);
    outDv.setUint32(4, b0, true);
    outDv.setUint32(8, c0, true);
    outDv.setUint32(12, d0, true);
    return bytesToHex(out);
  }

  function sha1Hex(input) {
    const data = utf8ToBytes(input);
    const bitLen = data.length * 8;
    const padLen = ((56 - ((data.length + 1) % 64)) + 64) % 64;
    const msg = new Uint8Array(data.length + 1 + padLen + 8);
    msg.set(data, 0);
    msg[data.length] = 0x80;
    const dv = new DataView(msg.buffer);
    dv.setUint32(msg.length - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);
    dv.setUint32(msg.length - 4, bitLen >>> 0, false);

    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;
    const W = new Uint32Array(80);

    for (let off = 0; off < msg.length; off += 64) {
      for (let i = 0; i < 16; i += 1) {
        W[i] = dv.getUint32(off + i * 4, false);
      }
      for (let i = 16; i < 80; i += 1) {
        W[i] = rotl32(W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16], 1);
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
        const temp = (rotl32(a, 5) + f + e + k + W[i]) >>> 0;
        e = d;
        d = c;
        c = rotl32(b, 30);
        b = a;
        a = temp;
      }
      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
    }
    const out = new Uint8Array(20);
    const outDv = new DataView(out.buffer);
    outDv.setUint32(0, h0, false);
    outDv.setUint32(4, h1, false);
    outDv.setUint32(8, h2, false);
    outDv.setUint32(12, h3, false);
    outDv.setUint32(16, h4, false);
    return bytesToHex(out);
  }

  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function sha256Hex(input) {
    const data = utf8ToBytes(input);
    const bitLen = data.length * 8;
    const padLen = ((56 - ((data.length + 1) % 64)) + 64) % 64;
    const msg = new Uint8Array(data.length + 1 + padLen + 8);
    msg.set(data, 0);
    msg[data.length] = 0x80;
    const dv = new DataView(msg.buffer);
    dv.setUint32(msg.length - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);
    dv.setUint32(msg.length - 4, bitLen >>> 0, false);

    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const W = new Uint32Array(64);

    for (let off = 0; off < msg.length; off += 64) {
      for (let i = 0; i < 16; i += 1) {
        W[i] = dv.getUint32(off + i * 4, false);
      }
      for (let i = 16; i < 64; i += 1) {
        const s0 = rotr32(W[i - 15], 7) ^ rotr32(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rotr32(W[i - 2], 17) ^ rotr32(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i += 1) {
        const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + SHA256_K[i] + W[i]) >>> 0;
        const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }

    const out = new Uint8Array(32);
    const outDv = new DataView(out.buffer);
    for (let i = 0; i < 8; i += 1) {
      outDv.setUint32(i * 4, H[i], false);
    }
    return bytesToHex(out);
  }

  const MASK64 = 0xffffffffffffffffn;
  const SHA512_K = [
    0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
    0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
    0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
    0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
    0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
    0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
    0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
    0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
    0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
    0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
    0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
    0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
    0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
    0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
    0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
    0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
    0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
    0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
    0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
    0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n
  ];

  function rotr64(x, n) {
    const bn = BigInt(n);
    return ((x >> bn) | (x << (64n - bn))) & MASK64;
  }

  function sha512Hex(input) {
    const data = utf8ToBytes(input);
    const bitLen = BigInt(data.length) * 8n;
    const padLen = ((112 - ((data.length + 1) % 128)) + 128) % 128;
    const msg = new Uint8Array(data.length + 1 + padLen + 16);
    msg.set(data, 0);
    msg[data.length] = 0x80;
    const dv = new DataView(msg.buffer);
    dv.setBigUint64(msg.length - 16, bitLen >> 64n, false);
    dv.setBigUint64(msg.length - 8, bitLen & MASK64, false);

    const H = [
      0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
      0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n
    ];
    const W = new Array(80);

    for (let off = 0; off < msg.length; off += 128) {
      for (let i = 0; i < 16; i += 1) {
        W[i] = dv.getBigUint64(off + i * 8, false);
      }
      for (let i = 16; i < 80; i += 1) {
        const s0 = rotr64(W[i - 15], 1) ^ rotr64(W[i - 15], 8) ^ (W[i - 15] >> 7n);
        const s1 = rotr64(W[i - 2], 19) ^ rotr64(W[i - 2], 61) ^ (W[i - 2] >> 6n);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) & MASK64;
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 80; i += 1) {
        const S1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
        const ch = (e & f) ^ ((~e & MASK64) & g);
        const temp1 = (h + S1 + ch + SHA512_K[i] + W[i]) & MASK64;
        const S0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) & MASK64;
        h = g; g = f; f = e; e = (d + temp1) & MASK64; d = c; c = b; b = a; a = (temp1 + temp2) & MASK64;
      }
      H[0] = (H[0] + a) & MASK64; H[1] = (H[1] + b) & MASK64; H[2] = (H[2] + c) & MASK64; H[3] = (H[3] + d) & MASK64;
      H[4] = (H[4] + e) & MASK64; H[5] = (H[5] + f) & MASK64; H[6] = (H[6] + g) & MASK64; H[7] = (H[7] + h) & MASK64;
    }

    return H.map(function (v) {
      return v.toString(16).padStart(16, "0");
    }).join("");
  }

  function computeHashes(text) {
    const s = String(text);
    return {
      md5: md5Hex(s),
      sha1: sha1Hex(s),
      sha256: sha256Hex(s),
      sha512: sha512Hex(s)
    };
  }

  // ==========================================================
  // Local JWT Decoder
  // ==========================================================
  function decodeJwt(raw) {
    const token = typeof raw === "string" ? raw.trim().replace(/^Bearer\s+/i, "") : "";
    if (!token) {
      return { valid: false, error: "Paste a JWT token (header.payload.signature) to decode locally." };
    }
    const parts = token.split(".");
    if (parts.length !== 3) {
      return { valid: false, error: "Invalid JWT structure. Expected 3 dot-separated Base64URL segments." };
    }
    try {
      const header = JSON.parse(bytesToUtf8(base64UrlToBytes(parts[0])));
      const payload = JSON.parse(bytesToUtf8(base64UrlToBytes(parts[1])));
      const nowSec = Math.floor(Date.now() / 1000);
      const claims = [];

      ["iat", "nbf", "exp"].forEach(function (key) {
        if (typeof payload[key] === "number" && Number.isFinite(payload[key])) {
          const d = new Date(payload[key] * 1000);
          const label = key === "iat" ? "Issued At (iat)" : key === "nbf" ? "Not Before (nbf)" : "Expires At (exp)";
          claims.push({ key: key, label: label, value: d.toISOString() + " (" + d.toLocaleString() + ")" });
        }
      });

      let status = { label: "No expiry claim (exp)", expired: false, notYetValid: false };
      if (typeof payload.exp === "number" && payload.exp < nowSec) {
        status = { label: "Expired (" + new Date(payload.exp * 1000).toLocaleString() + ")", expired: true, notYetValid: false };
      } else if (typeof payload.nbf === "number" && payload.nbf > nowSec) {
        status = { label: "Not yet valid (active at " + new Date(payload.nbf * 1000).toLocaleString() + ")", expired: false, notYetValid: true };
      } else if (typeof payload.exp === "number") {
        status = { label: "Within valid time window (expires " + new Date(payload.exp * 1000).toLocaleString() + ")", expired: false, notYetValid: false };
      }

      return {
        valid: true,
        header: header,
        payload: payload,
        signature: parts[2],
        alg: header.alg || "unknown",
        typ: header.typ || "JWT",
        claims: claims,
        status: status
      };
    } catch (_err) {
      return { valid: false, error: "Could not decode Base64URL JSON in JWT header or payload." };
    }
  }

  // ==========================================================
  // Bulk Deduplicator & Chronological Sorter
  // ==========================================================
  function analyzeIdList(rawText, sortMode) {
    const tokens = String(rawText || "")
      .split(/[\r\n,]+/)
      .map(function (s) {
        return s.trim().replace(/^["']|["']$/g, "");
      })
      .filter(Boolean);

    const seen = new Set();
    const uniqueEntries = [];
    let duplicates = 0;
    let invalid = 0;

    tokens.forEach(function (val, idx) {
      const key = val.toLowerCase();
      if (seen.has(key)) {
        duplicates += 1;
        return;
      }
      seen.add(key);

      let kind = "Other";
      let tsMs = null;
      let isValid = false;

      if (UuidCore) {
        const u = UuidCore.parseUuidDetails(val);
        if (u.valid) {
          isValid = true;
          kind = "UUID v" + u.version;
          tsMs = u.timestampIso ? Date.parse(u.timestampIso) : null;
        } else {
          const ul = UuidCore.parseUlid(val);
          if (ul.valid) {
            isValid = true;
            kind = "ULID";
            tsMs = Date.parse(ul.timestampIso);
          } else {
            const oid = UuidCore.parseObjectId(val);
            if (oid.valid) {
              isValid = true;
              kind = "ObjectID";
              tsMs = Date.parse(oid.timestampIso);
            }
          }
        }
      }

      if (!isValid && /^\d{15,20}$/.test(val)) {
        isValid = true;
        kind = "Snowflake";
        const sf = parseSnowflake(val, SNOWFLAKE_EPOCHS.discord.ms);
        if (sf.valid) {
          tsMs = sf.timestampMs;
        }
      }
      if (!isValid) {
        invalid += 1;
      }
      uniqueEntries.push({ value: val, kind: kind, tsMs: tsMs, valid: isValid, idx: idx });
    });

    const sorted = uniqueEntries.slice();
    if (sortMode === "asc") {
      sorted.sort(function (a, b) {
        return a.value.localeCompare(b.value);
      });
    } else if (sortMode === "desc") {
      sorted.sort(function (a, b) {
        return b.value.localeCompare(a.value);
      });
    } else if (sortMode === "chrono_asc") {
      sorted.sort(function (a, b) {
        if (a.tsMs !== null && b.tsMs !== null) {
          return a.tsMs - b.tsMs || a.value.localeCompare(b.value);
        }
        if (a.tsMs !== null) {
          return -1;
        }
        if (b.tsMs !== null) {
          return 1;
        }
        return a.value.localeCompare(b.value);
      });
    } else if (sortMode === "chrono_desc") {
      sorted.sort(function (a, b) {
        if (a.tsMs !== null && b.tsMs !== null) {
          return b.tsMs - a.tsMs || b.value.localeCompare(a.value);
        }
        if (a.tsMs !== null) {
          return -1;
        }
        if (b.tsMs !== null) {
          return 1;
        }
        return b.value.localeCompare(a.value);
      });
    }

    return {
      total: tokens.length,
      unique: uniqueEntries.length,
      duplicates: duplicates,
      invalid: invalid,
      entries: sorted,
      outputText: sorted.map(function (e) {
        return e.value;
      }).join("\n")
    };
  }

  const api = {
    SNOWFLAKE_EPOCHS: SNOWFLAKE_EPOCHS,
    generateSnowflake: generateSnowflake,
    parseSnowflake: parseSnowflake,
    generateApiKey: generateApiKey,
    generatePassword: generatePassword,
    generatePassphrase: generatePassphrase,
    md5Hex: md5Hex,
    sha1Hex: sha1Hex,
    sha256Hex: sha256Hex,
    sha512Hex: sha512Hex,
    computeHashes: computeHashes,
    decodeJwt: decodeJwt,
    analyzeIdList: analyzeIdList
  };

  global.DevCore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
