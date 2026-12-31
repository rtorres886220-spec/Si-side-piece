/**
 * Sidekick - Local On-Device Document Parser (Manifest V3 Safe, Zero Dependencies)
 * Parses TXT, MD, CSV, TSV, JSON, HTML, PDF (uncompressed + FlateDecode), DOCX, and Images.
 * Never loads external CDN scripts; uses native browser DecompressionStream when available.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    const exp = factory();
    root.SidekickDocParser = exp;
    if (typeof globalThis !== "undefined") {
      globalThis.SidekickDocParser = exp;
    }
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
  const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
  const MAX_EXTRACTED_CHARS = 120000;

  function decodeXmlEntities(str) {
    return String(str || "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => {
        const code = Number(n);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
        const code = parseInt(h, 16);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
      });
  }

  function stripHtmlToText(html) {
    const raw = String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<(?:br|p|div|li|tr|h[1-6]|section|article|header|footer)[^>]*>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article)>/gi, "\n")
      .replace(/<t[dh][^>]*>/gi, " | ")
      .replace(/<[^>]+>/g, " ");
    return decodeXmlEntities(raw)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  }

  function parseCsvRows(text) {
    const rows = [];
    const input = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    let row = [];
    let field = "";
    let inQuotes = false;
    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      if (inQuotes) {
        if (ch === '"' && input[i + 1] === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field.trim());
          field = "";
        } else if (ch === "\n") {
          row.push(field.trim());
          if (row.some((c) => c.length > 0)) rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
    }
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
    return rows;
  }

  function formatDelimitedAsMarkdown(text, isTsv = false) {
    const normalized = isTsv ? String(text || "").replace(/\t/g, ",") : String(text || "");
    const rows = parseCsvRows(normalized);
    if (rows.length === 0) return { text: "", rowCount: 0, tables: [] };
    const headers = rows[0];
    const body = rows.slice(1);
    const mdLines = [
      `| ${headers.join(" | ")} |`,
      `| ${headers.map(() => "---").join(" | ")} |`,
      ...body.slice(0, 250).map((r) => `| ${r.join(" | ")} |`)
    ];
    if (body.length > 250) {
      mdLines.push(`\n... (${body.length - 250} additional rows truncated for prompt budget)`);
    }
    return {
      text: mdLines.join("\n"),
      rowCount: body.length,
      tables: [{ caption: isTsv ? "TSV Data" : "CSV Data", headers, rows: body.slice(0, 200) }]
    };
  }

  async function inflateBytes(uint8, format = "deflate") {
    if (typeof DecompressionStream !== "undefined") {
      try {
        const ds = new DecompressionStream(format);
        const writer = ds.writable.getWriter();
        const writePromise = writer.write(uint8).then(() => writer.close());
        const reader = ds.readable.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.length;
          if (total > 15 * 1024 * 1024) break;
        }
        await writePromise.catch(() => {});
        const out = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          out.set(chunk, offset);
          offset += chunk.length;
        }
        return out;
      } catch {
        // Fallback to alternate format handled by caller
      }
    }
    if (typeof require === "function") {
      try {
        const zlib = require("zlib");
        const buf = format === "deflate-raw"
          ? zlib.inflateRawSync(Buffer.from(uint8))
          : zlib.inflateSync(Buffer.from(uint8));
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      } catch {
        return null;
      }
    }
    return null;
  }

  function decodePdfLiteralString(raw) {
    let out = "";
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === "\\" && i + 1 < raw.length) {
        const next = raw[++i];
        if (next === "n") out += "\n";
        else if (next === "r") out += "\r";
        else if (next === "t") out += "\t";
        else if (next === "b") out += "\b";
        else if (next === "f") out += "\f";
        else if (next === "(" || next === ")" || next === "\\") out += next;
        else if (/[0-7]/.test(next)) {
          let oct = next;
          while (oct.length < 3 && i + 1 < raw.length && /[0-7]/.test(raw[i + 1])) {
            oct += raw[++i];
          }
          out += String.fromCharCode(parseInt(oct, 8));
        } else if (next === "\n" || next === "\r") {
          if (next === "\r" && raw[i + 1] === "\n") i++;
        } else {
          out += next;
        }
      } else {
        out += ch;
      }
    }
    return out;
  }

  function decodePdfHexString(hex) {
    const clean = hex.replace(/[^0-9a-fA-F]/g, "");
    const padded = clean.length % 2 === 1 ? clean + "0" : clean;
    const bytes = new Uint8Array(padded.length / 2);
    for (let i = 0; i < padded.length; i += 2) {
      bytes[i / 2] = parseInt(padded.slice(i, i + 2), 16);
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let s = "";
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      return s;
    }
    let s = "";
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] >= 32 && bytes[i] <= 126) s += String.fromCharCode(bytes[i]);
      else if (bytes[i] === 10 || bytes[i] === 13 || bytes[i] === 9) s += " ";
    }
    return s;
  }

  function extractTextFromPdfOperators(streamText) {
    const pieces = [];
    const btRegex = /BT\s([\s\S]*?)ET/g;
    let m;
    while ((m = btRegex.exec(streamText)) !== null) {
      const block = m[1];
      let blockText = "";
      // Parse TJ arrays and Tj/'/" operators
      let i = 0;
      while (i < block.length) {
        const ch = block[i];
        if (ch === "(") {
          let depth = 1;
          let j = i + 1;
          let buf = "";
          while (j < block.length && depth > 0) {
            if (block[j] === "\\" && j + 1 < block.length) {
              buf += block[j] + block[j + 1];
              j += 2;
              continue;
            }
            if (block[j] === "(") depth++;
            else if (block[j] === ")") {
              depth--;
              if (depth === 0) break;
            }
            buf += block[j++];
          }
          blockText += decodePdfLiteralString(buf);
          i = j + 1;
          continue;
        }
        if (ch === "<" && block[i + 1] !== "<") {
          const end = block.indexOf(">", i + 1);
          if (end > i) {
            blockText += decodePdfHexString(block.slice(i + 1, end));
            i = end + 1;
            continue;
          }
        }
        if (ch === "T" && (block[i + 1] === "d" || block[i + 1] === "D" || block[i + 1] === "*")) {
          blockText += "\n";
          i += 2;
          continue;
        }
        if (ch === "-" && /[0-9]/.test(block[i + 1] || "")) {
          const numMatch = block.slice(i).match(/^-(\d+)/);
          if (numMatch && Number(numMatch[1]) > 180) {
            blockText += " ";
          }
          if (numMatch) {
            i += numMatch[0].length;
            continue;
          }
        }
        i++;
      }
      const cleaned = blockText.replace(/[ \t]{2,}/g, " ").trim();
      if (cleaned) pieces.push(cleaned);
    }
    return pieces.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }

  function bytesToLatin1(bytes) {
    let out = "";
    const step = 32768;
    for (let i = 0; i < bytes.length; i += step) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + step)));
    }
    return out;
  }

  async function extractPdfText(arrayBuffer) {
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    if (bytes.length < 5) {
      throw new Error("PDF file is empty or corrupted.");
    }
    const header = bytesToLatin1(bytes.subarray(0, Math.min(16, bytes.length)));
    if (!header.includes("%PDF-")) {
      throw new Error("File does not appear to be a valid PDF.");
    }
    const latin = bytesToLatin1(bytes);
    if (/\/Encrypt\b/.test(latin)) {
      throw new Error("Encrypted/password-protected PDFs cannot be parsed locally.");
    }

    const chunks = [];
    let pos = 0;
    let streamCount = 0;
    while (pos < latin.length && streamCount < 400) {
      const sIdx = latin.indexOf("stream", pos);
      if (sIdx === -1) break;
      const eIdx = latin.indexOf("endstream", sIdx + 6);
      if (eIdx === -1) break;
      streamCount++;

      const dictStart = Math.max(0, latin.lastIndexOf("<<", sIdx));
      const dict = latin.slice(dictStart, sIdx);
      let dataStart = sIdx + 6;
      if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") dataStart += 2;
      else if (latin[dataStart] === "\n" || latin[dataStart] === "\r") dataStart += 1;
      let dataEnd = eIdx;
      if (latin[dataEnd - 1] === "\n") dataEnd--;
      if (latin[dataEnd - 1] === "\r") dataEnd--;

      const rawSlice = bytes.subarray(dataStart, Math.max(dataStart, dataEnd));
      let streamStr = "";
      if (/\/FlateDecode\b/.test(dict)) {
        const inflated = (await inflateBytes(rawSlice, "deflate")) || (await inflateBytes(rawSlice, "deflate-raw"));
        if (inflated) {
          streamStr = bytesToLatin1(inflated);
        }
      } else {
        streamStr = bytesToLatin1(rawSlice);
      }

      if (streamStr && streamStr.includes("BT") && streamStr.includes("ET")) {
        const extracted = extractTextFromPdfOperators(streamStr);
        if (extracted) chunks.push(extracted);
      }
      pos = eIdx + 9;
    }

    const finalText = chunks.join("\n\n").trim();
    if (!finalText) {
      throw new Error("No extractable text found in this PDF (it may be scanned images; try uploading a screenshot for vision analysis).");
    }
    return finalText.slice(0, MAX_EXTRACTED_CHARS);
  }

  function readUint16LE(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
  }

  function readUint32LE(bytes, offset) {
    return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
  }

  async function extractZipEntry(arrayBuffer, targetEntryName) {
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    // Find End of Central Directory signature (0x06054b50)
    let eocdOffset = -1;
    const minSearch = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minSearch; i--) {
      if (readUint32LE(bytes, i) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error("Invalid ZIP/DOCX archive structure.");
    }
    const cdOffset = readUint32LE(bytes, eocdOffset + 16);
    const cdCount = readUint16LE(bytes, eocdOffset + 10);
    const decoder = new TextDecoder("utf-8");

    let ptr = cdOffset;
    for (let n = 0; n < cdCount && ptr + 46 <= bytes.length; n++) {
      if (readUint32LE(bytes, ptr) !== 0x02014b50) break;
      const method = readUint16LE(bytes, ptr + 10);
      const compSize = readUint32LE(bytes, ptr + 20);
      const nameLen = readUint16LE(bytes, ptr + 28);
      const extraLen = readUint16LE(bytes, ptr + 30);
      const commentLen = readUint16LE(bytes, ptr + 32);
      const localHeaderOffset = readUint32LE(bytes, ptr + 42);
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

      if (name === targetEntryName) {
        const lhNameLen = readUint16LE(bytes, localHeaderOffset + 26);
        const lhExtraLen = readUint16LE(bytes, localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const compressed = bytes.subarray(dataStart, dataStart + compSize);
        if (method === 0) {
          return decoder.decode(compressed);
        }
        if (method === 8) {
          const inflated = await inflateBytes(compressed, "deflate-raw");
          if (!inflated) throw new Error("Unable to decompress DOCX entry.");
          return decoder.decode(inflated);
        }
        throw new Error(`Unsupported ZIP compression method: ${method}`);
      }
      ptr += 46 + nameLen + extraLen + commentLen;
    }
    throw new Error(`Entry "${targetEntryName}" not found inside DOCX archive.`);
  }

  async function extractDocxText(arrayBuffer) {
    const xml = await extractZipEntry(arrayBuffer, "word/document.xml");
    const text = xml
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tr>/g, "\n")
      .replace(/<\/w:tc>/g, " | ")
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br\/>/g, "\n")
      .replace(/<[^>]+>/g, "");
    const cleaned = decodeXmlEntities(text)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    if (!cleaned) {
      throw new Error("DOCX file contained no readable text.");
    }
    return cleaned.slice(0, MAX_EXTRACTED_CHARS);
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(bytes).toString("base64");
    }
    let binary = "";
    const step = 32768;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + step)));
    }
    return btoa(binary);
  }

  async function parseLocalFile(file) {
    if (!file) throw new Error("No file selected.");
    const name = String(file.name || "attachment");
    const lower = name.toLowerCase();
    const mime = String(file.type || "").toLowerCase();
    const size = Number(file.size || 0);

    const isImage = mime.startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(lower);
    if (isImage) {
      if (size > MAX_IMAGE_BYTES) {
        throw new Error(`Image "${name}" exceeds the 4 MB local attachment limit.`);
      }
      const buf = new Uint8Array(await file.arrayBuffer());
      const effectiveMime = mime || (lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg");
      return {
        kind: "image",
        name,
        mimeType: effectiveMime,
        size,
        dataUrl: `data:${effectiveMime};base64,${bytesToBase64(buf)}`,
        text: ""
      };
    }

    if (size > MAX_DOC_BYTES) {
      throw new Error(`Document "${name}" exceeds the 10 MB local parser limit.`);
    }

    if (lower.endsWith(".pdf") || mime === "application/pdf") {
      const buf = await file.arrayBuffer();
      const text = await extractPdfText(buf);
      return { kind: "pdf", name, mimeType: "application/pdf", size, text, charCount: text.length };
    }

    if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) {
      const buf = await file.arrayBuffer();
      const text = await extractDocxText(buf);
      return { kind: "docx", name, mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size, text, charCount: text.length };
    }

    if (lower.endsWith(".csv") || lower.endsWith(".tsv") || mime === "text/csv") {
      const raw = await file.text();
      const parsed = formatDelimitedAsMarkdown(raw, lower.endsWith(".tsv"));
      return { kind: "table", name, mimeType: "text/csv", size, text: parsed.text.slice(0, MAX_EXTRACTED_CHARS), tables: parsed.tables, rowCount: parsed.rowCount };
    }

    if (lower.endsWith(".json") || mime === "application/json") {
      const raw = await file.text();
      let pretty = raw;
      try { pretty = JSON.stringify(JSON.parse(raw), null, 2); } catch {}
      return { kind: "json", name, mimeType: "application/json", size, text: pretty.slice(0, MAX_EXTRACTED_CHARS) };
    }

    if (lower.endsWith(".html") || lower.endsWith(".htm") || mime === "text/html") {
      const raw = await file.text();
      const text = stripHtmlToText(raw);
      return { kind: "html", name, mimeType: "text/html", size, text: text.slice(0, MAX_EXTRACTED_CHARS) };
    }

    if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".log") || mime.startsWith("text/")) {
      const raw = await file.text();
      return { kind: "text", name, mimeType: "text/plain", size, text: raw.slice(0, MAX_EXTRACTED_CHARS) };
    }

    throw new Error(`Unsupported file type "${name}". Supported: PDF, DOCX, CSV, TSV, JSON, TXT, MD, HTML, PNG, JPG, WEBP.`);
  }

  return {
    MAX_DOC_BYTES,
    MAX_IMAGE_BYTES,
    decodeXmlEntities,
    stripHtmlToText,
    parseCsvRows,
    formatDelimitedAsMarkdown,
    extractPdfText,
    extractDocxText,
    parseLocalFile
  };
});
