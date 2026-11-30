(function installSkStdlib() {
  const READ_METHODS = ["GET", "HEAD", "OPTIONS"];
  const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"];

  function normalizeMethod(m) {
    return typeof m === "string" ? m.toUpperCase() : "";
  }

  function isMutating(method) {
    return WRITE_METHODS.indexOf(normalizeMethod(method)) !== -1;
  }

  function isSafe(method) {
    return READ_METHODS.indexOf(normalizeMethod(method)) !== -1;
  }

  function splitPath(path) {
    if (Array.isArray(path)) return path.slice();
    if (typeof path !== "string" || path.length === 0) return [];
    return path.split(".");
  }

  function get(obj, path, fallback) {
    const parts = splitPath(path);
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur === null || cur === undefined) return fallback;
      cur = cur[parts[i]];
    }
    return cur === undefined ? fallback : cur;
  }

  function has(obj, path) {
    const parts = splitPath(path);
    if (parts.length === 0) return false;
    let cur = obj;
    for (let i = 0; i < parts.length; i++) {
      if (cur === null || cur === undefined) return false;
      if (!Object.hasOwn(cur, parts[i])) return false;
      cur = cur[parts[i]];
    }
    return true;
  }

  function allow() {
    return { allow: true };
  }

  function deny(reason) {
    if (typeof reason !== "string" || reason.length === 0) {
      throw new TypeError("sk.deny(reason) requires a non-empty string reason");
    }
    return { allow: false, reason: reason };
  }

  function pick(obj, keys) {
    if (obj === null || typeof obj !== "object") return {};
    if (!Array.isArray(keys)) return {};
    const out = {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (Object.hasOwn(obj, k)) {
        out[k] = obj[k];
      }
    }
    return out;
  }

  function omit(obj, keys) {
    if (obj === null || typeof obj !== "object") return {};
    if (!Array.isArray(keys)) return Object.assign({}, obj);
    const drop = {};
    for (let i = 0; i < keys.length; i++) drop[keys[i]] = true;
    const out = {};
    const names = Object.keys(obj);
    for (let j = 0; j < names.length; j++) {
      const n = names[j];
      if (!drop[n]) out[n] = obj[n];
    }
    return out;
  }

  function pluck(arr, key) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (let i = 0; i < arr.length; i++) {
      const el = arr[i];
      out.push(el !== null && typeof el === "object" ? el[key] : undefined);
    }
    return out;
  }

  function groupBy(arr, keyOrFn) {
    if (!Array.isArray(arr)) return {};
    const out = {};
    const fn =
      typeof keyOrFn === "function"
        ? keyOrFn
        : (item) => (item !== null && typeof item === "object" ? item[keyOrFn] : undefined);
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      const k = fn(item);
      const key = k === undefined || k === null ? "" : String(k);
      if (!Object.hasOwn(out, key)) out[key] = [];
      out[key].push(item);
    }
    return out;
  }

  function uniq(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    const seen = {};
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      const type = v === null ? "null" : typeof v;
      if (type !== "string" && type !== "number" && type !== "boolean" && type !== "null") {
        out.push(v);
        continue;
      }
      const token = `${type}:${String(v)}`;
      if (!seen[token]) {
        seen[token] = true;
        out.push(v);
      }
    }
    return out;
  }

  const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

  function stringInput(input) {
    return typeof input === "string" ? input : String(input);
  }

  function binaryBytes(str) {
    const bytes = [];
    for (let i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i) & 0xff);
    return bytes;
  }

  function utf8Bytes(str) {
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      let codePoint = str.charCodeAt(i);
      if (codePoint >= 0xd800 && codePoint <= 0xdbff) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          codePoint = 0x10000 + ((codePoint - 0xd800) << 10) + (next - 0xdc00);
          i += 1;
        } else {
          codePoint = 0xfffd;
        }
      } else if (codePoint >= 0xdc00 && codePoint <= 0xdfff) {
        codePoint = 0xfffd;
      }

      if (codePoint <= 0x7f) {
        bytes.push(codePoint);
      } else if (codePoint <= 0x7ff) {
        bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
      } else if (codePoint <= 0xffff) {
        bytes.push(
          0xe0 | (codePoint >> 12),
          0x80 | ((codePoint >> 6) & 0x3f),
          0x80 | (codePoint & 0x3f),
        );
      } else {
        bytes.push(
          0xf0 | (codePoint >> 18),
          0x80 | ((codePoint >> 12) & 0x3f),
          0x80 | ((codePoint >> 6) & 0x3f),
          0x80 | (codePoint & 0x3f),
        );
      }
    }
    return bytes;
  }

  function bytesToBase64(bytes) {
    let out = "";
    const len = bytes.length;
    for (let i = 0; i < len; i += 3) {
      const b0 = bytes[i];
      const b1 = i + 1 < len ? bytes[i + 1] : 0;
      const b2 = i + 2 < len ? bytes[i + 2] : 0;
      out += B64_ALPHABET[b0 >> 2];
      out += B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
      out += i + 1 < len ? B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] : "=";
      out += i + 2 < len ? B64_ALPHABET[b2 & 63] : "=";
    }
    return out;
  }

  function base64Encode(input) {
    return bytesToBase64(binaryBytes(stringInput(input)));
  }

  function base64EncodeUtf8(input) {
    return bytesToBase64(utf8Bytes(stringInput(input)));
  }

  function base64UrlEncode(input) {
    return base64Encode(input).replace(/\+/g, "-").replace(/\//g, "_");
  }

  function base64UrlEncodeUtf8(input) {
    return base64EncodeUtf8(input).replace(/\+/g, "-").replace(/\//g, "_");
  }

  const B64_LOOKUP = (function buildLookup() {
    const table = {};
    for (let i = 0; i < B64_ALPHABET.length; i++) table[B64_ALPHABET[i]] = i;
    table["-"] = 62;
    table._ = 63;
    return table;
  })();

  function base64ToBytes(input) {
    const str = stringInput(input).replace(/[\s=]/g, "");
    const bytes = [];
    let acc = 0;
    let bits = 0;
    for (let i = 0; i < str.length; i++) {
      const v = B64_LOOKUP[str[i]];
      if (v === undefined) throw new Error(`base64Decode: invalid character at index ${i}`);
      acc = (acc << 6) | v;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((acc >> bits) & 0xff);
      }
    }
    return bytes;
  }

  function base64Decode(input) {
    const bytes = base64ToBytes(input);
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  function base64DecodeUtf8(input) {
    const bytes = base64ToBytes(input);
    let out = "";
    let i = 0;
    while (i < bytes.length) {
      const b0 = bytes[i++];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
      } else if (b0 >= 0xc0 && b0 < 0xe0) {
        const b1 = bytes[i++] & 0x3f;
        out += String.fromCharCode(((b0 & 0x1f) << 6) | b1);
      } else if (b0 >= 0xe0 && b0 < 0xf0) {
        const b1 = bytes[i++] & 0x3f;
        const b2 = bytes[i++] & 0x3f;
        out += String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2);
      } else {
        const b1 = bytes[i++] & 0x3f;
        const b2 = bytes[i++] & 0x3f;
        const b3 = bytes[i++] & 0x3f;
        let cp = ((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3;
        cp -= 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return out;
  }

  const HEX = "0123456789abcdef";

  function hexEncode(input) {
    const bytes = binaryBytes(stringInput(input));
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      out += HEX[(bytes[i] >> 4) & 15] + HEX[bytes[i] & 15];
    }
    return out;
  }

  function hexDecode(input) {
    const str = stringInput(input).replace(/\s/g, "");
    if (str.length % 2 !== 0) throw new Error("hexDecode: odd-length input");
    let out = "";
    for (let i = 0; i < str.length; i += 2) {
      const byte = parseInt(str.substr(i, 2), 16);
      if (Number.isNaN(byte)) {
        throw new Error(`hexDecode: invalid hex at index ${i}`);
      }
      out += String.fromCharCode(byte);
    }
    return out;
  }

  function isAsciiPrintable(str) {
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x20 || c > 0x7e) return false;
    }
    return true;
  }

  function mimeEncodeHeaderValue(input) {
    const s = stringInput(input);
    if (isAsciiPrintable(s)) return s;
    const bytes = utf8Bytes(s);
    const words = [];
    let start = 0;
    while (start < bytes.length) {
      let end = Math.min(start + 45, bytes.length);
      while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
      words.push(`=?UTF-8?B?${bytesToBase64(bytes.slice(start, end))}?=`);
      start = end;
    }
    return words.join("\r\n ");
  }

  function mimeBodyBase64(content) {
    const b64 = bytesToBase64(utf8Bytes(content));
    let out = "";
    for (let i = 0; i < b64.length; i += 76) {
      if (i > 0) out += "\r\n";
      out += b64.slice(i, i + 76);
    }
    return out;
  }

  function mimeAddressList(value, field) {
    const joined = Array.isArray(value) ? value.join(", ") : stringInput(value);
    if (!isAsciiPrintable(joined)) {
      throw new Error(`buildMimeMessage: ${field} must be ASCII`);
    }
    return joined;
  }

  function mimeTextPart(type, content) {
    return [
      `Content-Type: ${type}; charset=UTF-8`,
      "Content-Transfer-Encoding: base64",
      "",
      mimeBodyBase64(content),
    ];
  }

  function buildMimeMessage(opts) {
    if (!opts || typeof opts !== "object" || Array.isArray(opts)) {
      throw new Error("buildMimeMessage: options object required");
    }
    if (!opts.from || !opts.to) throw new Error("buildMimeMessage: from and to are required");
    const html = opts.html === undefined || opts.html === null ? null : stringInput(opts.html);
    const text = opts.text === undefined || opts.text === null ? null : stringInput(opts.text);
    if (html === null && text === null) {
      throw new Error("buildMimeMessage: provide html and/or text");
    }
    const lines = [`From: ${mimeAddressList(opts.from, "from")}`];
    lines.push(`To: ${mimeAddressList(opts.to, "to")}`);
    if (opts.cc !== undefined && opts.cc !== null)
      lines.push(`Cc: ${mimeAddressList(opts.cc, "cc")}`);
    if (opts.bcc !== undefined && opts.bcc !== null) {
      lines.push(`Bcc: ${mimeAddressList(opts.bcc, "bcc")}`);
    }
    if (opts.replyTo !== undefined && opts.replyTo !== null) {
      lines.push(`Reply-To: ${mimeAddressList(opts.replyTo, "replyTo")}`);
    }
    lines.push(`Subject: ${mimeEncodeHeaderValue(opts.subject === undefined ? "" : opts.subject)}`);
    if (opts.headers && typeof opts.headers === "object" && !Array.isArray(opts.headers)) {
      for (const key in opts.headers) {
        if (!Object.hasOwn(opts.headers, key)) continue;
        lines.push(`${key}: ${mimeEncodeHeaderValue(opts.headers[key])}`);
      }
    }
    lines.push("MIME-Version: 1.0");

    let body;
    if (html !== null && text !== null) {
      const boundary = `sk-mime-${sha256(`${html} ${text}`).slice(0, 24)}`;
      body = [
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        ...mimeTextPart("text/plain", text),
        `--${boundary}`,
        ...mimeTextPart("text/html", html),
        `--${boundary}--`,
        "",
      ];
    } else if (html !== null) {
      body = mimeTextPart("text/html", html);
    } else {
      body = mimeTextPart("text/plain", text);
    }

    const mime = lines.concat(body).join("\r\n");
    return { raw: base64UrlEncodeUtf8(mime), mime: mime };
  }

  function gmailPayloadTreeBody(message) {
    const payload = isObject(message.payload) ? message.payload : message;
    const found = { text: null, html: null };

    function decodeBody(body) {
      if (!isObject(body) || typeof body.data !== "string" || body.data.length === 0) return null;
      return base64DecodeUtf8(body.data);
    }

    function walk(part) {
      if (!isObject(part)) return;
      const mime = typeof part.mimeType === "string" ? part.mimeType.toLowerCase() : "";
      if (mime === "text/plain" && found.text === null) {
        const decoded = decodeBody(part.body);
        if (decoded !== null) found.text = decoded;
      } else if (mime === "text/html" && found.html === null) {
        const decoded = decodeBody(part.body);
        if (decoded !== null) found.html = decoded;
      }
      if (Array.isArray(part.parts)) {
        for (let i = 0; i < part.parts.length; i++) walk(part.parts[i]);
      }
    }

    walk(payload);
    if (found.text === null && found.html === null) {
      const decoded = decodeBody(payload.body);
      if (decoded !== null) found.text = decoded;
    }
    return found;
  }

  function emailBody(message) {
    if (!isObject(message)) {
      throw new Error("emailBody: email message object (or its payload) required");
    }
    const preDecoded = message.body;
    if (
      isObject(preDecoded) &&
      typeof preDecoded.content === "string" &&
      typeof preDecoded.contentType === "string"
    ) {
      return preDecoded.contentType.toLowerCase() === "html"
        ? { text: null, html: preDecoded.content }
        : { text: preDecoded.content, html: null };
    }
    return gmailPayloadTreeBody(message);
  }

  function rfc3339Parts(input) {
    const s = stringInput(input);
    const m =
      /^(\d{4}-\d{2}-\d{2})(?:[Tt ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)([Zz]|[+-]\d{2}:\d{2})?)?$/.exec(
        s,
      );
    if (!m) throw new Error(`rfc3339Parts: not an RFC 3339 date or date-time: ${s}`);
    const date = m[1];
    const time = m[2] === undefined ? null : m[2];
    const offset = m[3] === undefined ? null : m[3] === "z" ? "Z" : m[3];
    const wall = time === null ? date : `${date} ${time.slice(0, 5)}`;
    return { date: date, time: time, offset: offset, wall: wall };
  }

  function notionRichTextToMarkdown(richText) {
    if (!Array.isArray(richText)) return "";
    let out = "";
    for (let i = 0; i < richText.length; i++) {
      const span = richText[i];
      if (!isObject(span)) continue;
      let text =
        typeof span.plain_text === "string"
          ? span.plain_text
          : isObject(span.text) && typeof span.text.content === "string"
            ? span.text.content
            : "";
      if (text === "") continue;
      const ann = isObject(span.annotations) ? span.annotations : {};
      if (ann.code) text = `\`${text}\``;
      if (ann.bold) text = `**${text}**`;
      if (ann.italic) text = `_${text}_`;
      if (ann.strikethrough) text = `~~${text}~~`;
      const href =
        typeof span.href === "string" && span.href !== ""
          ? span.href
          : isObject(span.text) &&
              isObject(span.text.link) &&
              typeof span.text.link.url === "string"
            ? span.text.link.url
            : null;
      if (href !== null) text = `[${text}](${href})`;
      out += text;
    }
    return out;
  }

  function notionBlocksToMarkdown(blocks) {
    const list = Array.isArray(blocks)
      ? blocks
      : isObject(blocks) && Array.isArray(blocks.results)
        ? blocks.results
        : null;
    if (list === null) {
      throw new Error("documentToMarkdown: block/rich-text array (or { results: [...] }) required");
    }
    const lines = [];
    let numbered = 0;
    for (let i = 0; i < list.length; i++) {
      const block = list[i];
      if (!isObject(block)) continue;
      const type = typeof block.type === "string" ? block.type : "";
      const data = type !== "" && isObject(block[type]) ? block[type] : {};
      const text = notionRichTextToMarkdown(data.rich_text);
      if (type !== "numbered_list_item") numbered = 0;
      if (type === "paragraph") {
        if (text !== "") lines.push(text);
      } else if (type === "heading_1") {
        lines.push(`# ${text}`);
      } else if (type === "heading_2") {
        lines.push(`## ${text}`);
      } else if (type === "heading_3") {
        lines.push(`### ${text}`);
      } else if (type === "bulleted_list_item") {
        lines.push(`- ${text}`);
      } else if (type === "numbered_list_item") {
        numbered += 1;
        lines.push(`${numbered}. ${text}`);
      } else if (type === "to_do") {
        lines.push(`- [${data.checked ? "x" : " "}] ${text}`);
      } else if (type === "quote") {
        lines.push(`> ${text}`);
      } else if (type === "code") {
        const lang = typeof data.language === "string" ? data.language : "";
        lines.push(`\`\`\`${lang}\n${text}\n\`\`\``);
      } else if (type === "divider") {
        lines.push("---");
      } else if (text !== "") {
        lines.push(text);
      }
    }
    return lines.join("\n\n");
  }

  function documentToMarkdown(value) {
    if (isObject(value) && Array.isArray(value.results)) {
      return notionBlocksToMarkdown(value);
    }
    if (Array.isArray(value)) {
      let probe = null;
      for (let i = 0; i < value.length; i++) {
        if (isObject(value[i])) {
          probe = value[i];
          break;
        }
      }
      if (probe === null) return "";
      if (typeof probe.plain_text === "string" || isObject(probe.annotations)) {
        return notionRichTextToMarkdown(value);
      }
      return notionBlocksToMarkdown(value);
    }
    throw new Error("documentToMarkdown: block/rich-text array (or { results: [...] }) required");
  }

  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  function rotr(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256Bytes(bytes) {
    const h = [
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
      0x5be0cd19,
    ];
    const len = bytes.length;
    const bitLen = len * 8;
    const padded = bytes.slice();
    padded.push(0x80);
    while (padded.length % 64 !== 56) padded.push(0);
    padded.push(0, 0, 0, 0);
    padded.push(
      (bitLen >>> 24) & 0xff,
      (bitLen >>> 16) & 0xff,
      (bitLen >>> 8) & 0xff,
      bitLen & 0xff,
    );

    const w = new Array(64);
    for (let i = 0; i < padded.length; i += 64) {
      for (let t = 0; t < 16; t++) {
        const j = i + t * 4;
        w[t] =
          ((padded[j] << 24) | (padded[j + 1] << 16) | (padded[j + 2] << 8) | padded[j + 3]) >>> 0;
      }
      for (let t = 16; t < 64; t++) {
        const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      let a = h[0],
        b = h[1],
        c = h[2],
        d = h[3],
        e = h[4],
        f = h[5],
        g = h[6],
        hh = h[7];
      for (let t = 0; t < 64; t++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (hh + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        hh = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }
      h[0] = (h[0] + a) >>> 0;
      h[1] = (h[1] + b) >>> 0;
      h[2] = (h[2] + c) >>> 0;
      h[3] = (h[3] + d) >>> 0;
      h[4] = (h[4] + e) >>> 0;
      h[5] = (h[5] + f) >>> 0;
      h[6] = (h[6] + g) >>> 0;
      h[7] = (h[7] + hh) >>> 0;
    }
    const out = [];
    for (let i = 0; i < 8; i++) {
      out.push((h[i] >>> 24) & 0xff, (h[i] >>> 16) & 0xff, (h[i] >>> 8) & 0xff, h[i] & 0xff);
    }
    return out;
  }

  function bytesToHex(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += HEX[(bytes[i] >> 4) & 15] + HEX[bytes[i] & 15];
    return out;
  }

  function sha256(input) {
    return bytesToHex(sha256Bytes(utf8Bytes(stringInput(input))));
  }

  function hmacSha256(key, msg) {
    const blockSize = 64;
    let keyBytes = utf8Bytes(stringInput(key));
    if (keyBytes.length > blockSize) keyBytes = sha256Bytes(keyBytes);
    while (keyBytes.length < blockSize) keyBytes.push(0);
    const oKeyPad = [];
    const iKeyPad = [];
    for (let i = 0; i < blockSize; i++) {
      oKeyPad.push(keyBytes[i] ^ 0x5c);
      iKeyPad.push(keyBytes[i] ^ 0x36);
    }
    const inner = sha256Bytes(iKeyPad.concat(utf8Bytes(stringInput(msg))));
    return bytesToHex(sha256Bytes(oKeyPad.concat(inner)));
  }

  const __CAPTURED_NOW = (function captureNow() {
    const n = globalThis.__sandbox_now__;
    return typeof n === "number" && Number.isFinite(n) ? n : 0;
  })();
  const __CAPTURED_SEED = (function captureSeed() {
    const s = globalThis.__sandbox_seed__;
    return typeof s === "string" && s.length > 0 ? s : "sk-stdlib";
  })();
  try {
    delete globalThis.__sandbox_now__;
  } catch (_e) {}
  try {
    delete globalThis.__sandbox_seed__;
  } catch (_e) {}

  function injectedNow() {
    return __CAPTURED_NOW;
  }

  function injectedSeed() {
    return __CAPTURED_SEED;
  }

  function now() {
    return injectedNow();
  }

  function nowIso() {
    return new Date(injectedNow()).toISOString();
  }

  let __uuidCounter = 0;

  function uuid() {
    const digest = sha256Bytes(utf8Bytes(`${injectedSeed()}:${String(__uuidCounter)}`));
    __uuidCounter += 1;
    const b = digest.slice(0, 16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const hex = bytesToHex(b);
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

  function isString(v) {
    return typeof v === "string";
  }
  function isNumber(v) {
    return typeof v === "number" && !Number.isNaN(v);
  }
  function isArray(v) {
    return Array.isArray(v);
  }
  function isObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function isNil(v) {
    return v === null || v === undefined;
  }

  const http = Object.freeze({
    isMutating: isMutating,
    isSafe: isSafe,
    METHODS: Object.freeze({
      READ: Object.freeze(READ_METHODS.slice()),
      WRITE: Object.freeze(WRITE_METHODS.slice()),
    }),
  });

  const SEPARATORS = {
    de: { group: ".", decimal: "," },
    en: { group: ",", decimal: "." },
  };

  function groupDigits(digits, sep) {
    let out = "";
    for (let i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 === 0) out += sep;
      out += digits[i];
    }
    return out;
  }

  function fmtNumber(value, options) {
    const opts = options || {};
    const locale = String(opts.locale || "en")
      .slice(0, 2)
      .toLowerCase();
    const sep = SEPARATORS[locale];
    if (!sep) {
      throw new Error(
        'sk.fmt.number: unsupported locale "' +
          opts.locale +
          '" — known: ' +
          Object.keys(SEPARATORS).join(", "),
      );
    }
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error("sk.fmt.number: value is not a finite number");
    const digits = opts.digits === undefined || opts.digits === null ? 0 : Number(opts.digits);
    if (!(digits >= 0 && digits <= 20)) throw new Error("sk.fmt.number: digits must be 0..20");
    const grouping = opts.grouping !== false;
    const magnitude = Math.abs(n);
    const shifted = Number(`${magnitude}e${digits}`);
    const rounded = Number.isFinite(shifted)
      ? Number(`${Math.round(shifted)}e-${digits}`)
      : magnitude;
    const fixed = (Number.isFinite(rounded) ? rounded : magnitude).toFixed(digits);
    const parts = fixed.split(".");
    const whole = grouping ? groupDigits(parts[0], sep.group) : parts[0];
    return (n < 0 ? "-" : "") + whole + (digits > 0 ? sep.decimal + parts[1] : "");
  }

  const DATE_NAMES = {
    de: [
      "Januar,Februar,März,April,Mai,Juni,Juli,August,September,Oktober,November,Dezember",
      "Jan.,Feb.,März,Apr.,Mai,Juni,Juli,Aug.,Sept.,Okt.,Nov.,Dez.",
      "Sonntag,Montag,Dienstag,Mittwoch,Donnerstag,Freitag,Samstag",
      "So.,Mo.,Di.,Mi.,Do.,Fr.,Sa.",
    ],
    en: [
      "January,February,March,April,May,June,July,August,September,October,November,December",
      "Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec",
      "Sunday,Monday,Tuesday,Wednesday,Thursday,Friday,Saturday",
      "Sun,Mon,Tue,Wed,Thu,Fri,Sat",
    ],
  };
  const HOUR_MS = 3600000;
  const EU_RULE_FIRST_YEAR = 1996;

  function lastSundayUtc(year, month) {
    const day = 31 - new Date(Date.UTC(year, month, 31)).getUTCDay();
    return Date.UTC(year, month, day, 1);
  }

  const DATE_ZONES = {
    UTC: function utcOffset() {
      return 0;
    },
    "Europe/Berlin": function berlinOffset(epochMs) {
      const year = new Date(epochMs).getUTCFullYear();
      if (year < EU_RULE_FIRST_YEAR) {
        throw new Error(
          "sk.fmt.date: Europe/Berlin is supported from " +
            EU_RULE_FIRST_YEAR +
            " on; use sk.date.format for earlier instants",
        );
      }
      const summer = epochMs >= lastSundayUtc(year, 2) && epochMs < lastSundayUtc(year, 9);
      return summer ? 2 * HOUR_MS : HOUR_MS;
    },
  };

  const ISO_DATE_TIME =
    /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:([Zz])|([+-])(\d{2}):?(\d{2}))?)?$/;

  function utcFields(epochMs) {
    const d = new Date(epochMs);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      day: d.getUTCDate(),
      weekday: d.getUTCDay(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    };
  }

  function invalidDate(value) {
    return new Error(
      "sk.fmt.date: expected epoch milliseconds or an ISO 8601 string with Z or an offset " +
        '(or a date-only "yyyy-MM-dd"), got ' +
        (typeof value === "string" ? JSON.stringify(value) : typeof value),
    );
  }

  function parseDateValue(value) {
    if (typeof value === "number") {
      if (Number.isNaN(new Date(value).getTime())) throw invalidDate(value);
      return { epochMs: value, dateOnly: false };
    }
    if (value instanceof Date) {
      const t = value.getTime();
      if (Number.isNaN(t)) throw invalidDate(value);
      return { epochMs: t, dateOnly: false };
    }
    if (typeof value !== "string") throw invalidDate(value);
    const m = ISO_DATE_TIME.exec(value.trim());
    if (!m) throw invalidDate(value);
    const hasTime = m[4] !== undefined;
    if (hasTime && m[8] === undefined && m[9] === undefined) throw invalidDate(value);
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    const hour = hasTime ? Number(m[4]) : 0;
    const minute = hasTime ? Number(m[5]) : 0;
    const second = m[6] === undefined ? 0 : Number(m[6]);
    const millis = m[7] === undefined ? 0 : Number(`${m[7]}00`.slice(0, 3));
    const base = new Date(Date.UTC(2000, month, day, hour, minute, second, millis));
    base.setUTCFullYear(year);
    const f = utcFields(base.getTime());
    if (
      f.year !== year ||
      f.month !== month ||
      f.day !== day ||
      f.hour !== hour ||
      f.minute !== minute ||
      f.second !== second
    ) {
      throw invalidDate(value);
    }
    let offsetMs = 0;
    if (m[9] !== undefined) {
      const oh = Number(m[10]);
      const om = Number(m[11]);
      if (oh > 23 || om > 59) throw invalidDate(value);
      offsetMs = (m[9] === "-" ? -1 : 1) * (oh * HOUR_MS + om * 60000);
    }
    return { epochMs: base.getTime() - offsetMs, dateOnly: !hasTime };
  }

  function pad(n, width) {
    let s = String(n);
    while (s.length < width) s = `0${s}`;
    return s;
  }

  function formatOffset(offsetMs) {
    if (offsetMs === 0) return "Z";
    const total = Math.abs(offsetMs) / 60000;
    return `${(offsetMs < 0 ? "-" : "+") + pad(Math.floor(total / 60), 2)}:${pad(total % 60, 2)}`;
  }

  const DATE_TOKENS = [
    "yyyy",
    "MMMM",
    "MMM",
    "MM",
    "M",
    "dd",
    "d",
    "EEEE",
    "EEE",
    "HH",
    "H",
    "mm",
    "ss",
    "XXX",
  ];
  const TIME_TOKENS = ["HH", "H", "mm", "ss", "XXX"];

  function fmtDate(value, options) {
    const opts = options || {};
    const known = Object.keys(DATE_ZONES).join(", ");
    if (opts.tz === undefined || opts.tz === null) {
      throw new Error(`sk.fmt.date: options.tz is required; known: ${known}`);
    }
    const zoneOffset = Object.hasOwn(DATE_ZONES, opts.tz) ? DATE_ZONES[opts.tz] : null;
    if (!zoneOffset) {
      throw new Error(
        'sk.fmt.date: unsupported tz "' +
          opts.tz +
          '"; known: ' +
          known +
          " (sk.date.format covers every IANA zone)",
      );
    }
    const locale = String(opts.locale || "en")
      .slice(0, 2)
      .toLowerCase();
    const table = DATE_NAMES[locale];
    if (!table) {
      throw new Error(
        'sk.fmt.date: unsupported locale "' +
          opts.locale +
          '"; known: ' +
          Object.keys(DATE_NAMES).join(", "),
      );
    }
    const parsed = parseDateValue(value);
    const pattern =
      opts.pattern !== undefined && opts.pattern !== null
        ? String(opts.pattern)
        : parsed.dateOnly
          ? "yyyy-MM-dd"
          : "yyyy-MM-dd'T'HH:mm:ssXXX";
    const offsetMs = parsed.dateOnly ? 0 : zoneOffset(parsed.epochMs);
    const f = utcFields(parsed.epochMs + offsetMs);
    if (f.year < 0 || f.year > 9999) throw new Error("sk.fmt.date: year must be 0..9999");
    const values = {
      yyyy: pad(f.year, 4),
      MMMM: table[0].split(",")[f.month],
      MMM: table[1].split(",")[f.month],
      MM: pad(f.month + 1, 2),
      M: String(f.month + 1),
      dd: pad(f.day, 2),
      d: String(f.day),
      EEEE: table[2].split(",")[f.weekday],
      EEE: table[3].split(",")[f.weekday],
      HH: pad(f.hour, 2),
      H: String(f.hour),
      mm: pad(f.minute, 2),
      ss: pad(f.second, 2),
      XXX: formatOffset(offsetMs),
    };
    let out = "";
    let i = 0;
    while (i < pattern.length) {
      const ch = pattern[i];
      if (ch === "'") {
        const close = pattern.indexOf("'", i + 1);
        if (close === -1) throw new Error("sk.fmt.date: unterminated quote in pattern");
        out += close === i + 1 ? "'" : pattern.slice(i + 1, close);
        i = close + 1;
        continue;
      }
      if (!/[A-Za-z]/.test(ch)) {
        out += ch;
        i += 1;
        continue;
      }
      let run = ch;
      while (pattern[i + run.length] === ch) run += ch;
      if (DATE_TOKENS.indexOf(run) === -1) {
        throw new Error(
          'sk.fmt.date: unsupported pattern token "' +
            run +
            '"; known: ' +
            DATE_TOKENS.join(", ") +
            ". Quote literal text, e.g. 'Uhr'",
        );
      }
      if (parsed.dateOnly && TIME_TOKENS.indexOf(run) !== -1) {
        throw new Error(`sk.fmt.date: a date-only value has no time for token "${run}"`);
      }
      out += values[run];
      i += run.length;
    }
    return out;
  }

  const fmt = Object.freeze({
    number: fmtNumber,
    date: fmtDate,
    de: function de(value, digits) {
      return fmtNumber(value, { locale: "de", digits: digits === undefined ? 0 : digits });
    },
  });
  const sk = {
    http: http,
    get: get,
    has: has,
    allow: allow,
    deny: deny,
    pick: pick,
    omit: omit,
    pluck: pluck,
    groupBy: groupBy,
    uniq: uniq,
    base64Encode: base64Encode,
    base64UrlEncode: base64UrlEncode,
    base64EncodeUtf8: base64EncodeUtf8,
    base64UrlEncodeUtf8: base64UrlEncodeUtf8,
    base64Decode: base64Decode,
    base64DecodeUtf8: base64DecodeUtf8,
    hexEncode: hexEncode,
    hexDecode: hexDecode,
    mimeEncodeHeaderValue: mimeEncodeHeaderValue,
    buildMimeMessage: buildMimeMessage,
    emailBody: emailBody,
    rfc3339Parts: rfc3339Parts,
    documentToMarkdown: documentToMarkdown,
    sha256: sha256,
    hmacSha256: hmacSha256,
    now: now,
    nowIso: nowIso,
    uuid: uuid,
    isString: isString,
    isNumber: isNumber,
    isArray: isArray,
    isObject: isObject,
    isNil: isNil,
    fmt: fmt,
    version: "1.8.0",
  };
  Object.defineProperties(sk, Object.getOwnPropertyDescriptors(globalThis.__sk_tools__));
  Object.freeze(sk);

  delete globalThis.__sk_tools__;
  Object.defineProperty(globalThis, "sk", {
    value: sk,
    writable: false,
    configurable: false,
    enumerable: false,
  });

  Object.defineProperty(globalThis, "btoa", {
    value: function btoa(input) {
      const s = stringInput(input);
      for (let i = 0; i < s.length; i++) {
        if (s.charCodeAt(i) > 0xff) {
          throw new Error(
            "btoa: string contains a code point > 255 — use sk.base64EncodeUtf8() for Unicode",
          );
        }
      }
      return base64Encode(s);
    },
    writable: false,
    configurable: false,
    enumerable: false,
  });

  Object.defineProperty(globalThis, "atob", {
    value: function atob(input) {
      return base64Decode(input);
    },
    writable: false,
    configurable: false,
    enumerable: false,
  });

  function installLocaleGuard(proto, name) {
    const original = proto[name];
    Object.defineProperty(proto, name, {
      value: function guardedToLocaleString(locales, options) {
        if (locales !== undefined || options !== undefined) {
          throw new Error(
            name +
              "(locale, options) is not supported: this sandbox has no Intl/ECMA-402, so " +
              "both would be ignored and the result would be wrong. Use sk.fmt.number(value, " +
              '{ locale: "de", digits: 1 }) for numbers, sk.fmt.date(value, { tz: "Europe/Berlin", ' +
              'pattern: "dd.MM.yyyy HH:mm" }) for dates, or format upstream.',
          );
        }
        return original.apply(this, []);
      },
      writable: false,
      configurable: false,
      enumerable: false,
    });
  }
  installLocaleGuard(Number.prototype, "toLocaleString");
  installLocaleGuard(Date.prototype, "toLocaleString");
  installLocaleGuard(Date.prototype, "toLocaleDateString");
  installLocaleGuard(Date.prototype, "toLocaleTimeString");
})();
