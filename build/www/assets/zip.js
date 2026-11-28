/* ROM Shelf — small ZIP/GZ reader and extractor using the browser's DecompressionStream. */
(function () {
  "use strict";

  const SIG_EOCD = 0x06054b50;
  const SIG_CD = 0x02014b50;
  const SIG_LOCAL = 0x04034b50;
  const SIG_Z64_EOCD = 0x06064b50;
  const SIG_Z64_LOC = 0x07064b50;

  const utf8 = new TextDecoder("utf-8");

  function u16(view, offset) {
    return view.getUint16(offset, true);
  }

  function u32(view, offset) {
    return view.getUint32(offset, true);
  }

  function u64(view, offset) {
    const value = view.getBigUint64(offset, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("ZIP64 value is too large for this browser.");
    }
    return Number(value);
  }

  async function readAt(file, start, length) {
    if (length <= 0) return new Uint8Array(0);
    return new Uint8Array(await file.slice(start, start + length).arrayBuffer());
  }

  async function findEocd(file) {
    const tailLength = Math.min(file.size, 65557);
    const tailStart = file.size - tailLength;
    const tail = await readAt(file, tailStart, tailLength);
    const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

    for (let index = tail.length - 22; index >= 0; index -= 1) {
      if (u32(view, index) !== SIG_EOCD) continue;
      const commentLength = u16(view, index + 20);
      if (index + 22 + commentLength > tail.length) continue;

      const eocd = {
        offset: tailStart + index,
        entries: u16(view, index + 10),
        cdSize: u32(view, index + 12),
        cdOffset: u32(view, index + 16)
      };

      if (eocd.entries === 0xffff || eocd.cdSize === 0xffffffff || eocd.cdOffset === 0xffffffff) {
        const zip64 = await readZip64(file, eocd.offset);
        if (zip64) return zip64;
      }
      return eocd;
    }
    throw new Error("Not a ZIP archive.");
  }

  async function readZip64(file, eocdOffset) {
    if (eocdOffset < 20) return null;
    const locator = await readAt(file, eocdOffset - 20, 20);
    const locatorView = new DataView(locator.buffer, locator.byteOffset, locator.byteLength);
    if (u32(locatorView, 0) !== SIG_Z64_LOC) return null;

    const recordOffset = u64(locatorView, 8);
    const record = await readAt(file, recordOffset, 56);
    const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
    if (u32(view, 0) !== SIG_Z64_EOCD) return null;

    return {
      offset: recordOffset,
      entries: u64(view, 32),
      cdSize: u64(view, 40),
      cdOffset: u64(view, 48)
    };
  }

  function decodeName(bytes, flags) {
    const raw = utf8.decode(bytes).replace(/\u0000/g, "");
    // Bit 11 marks UTF-8. Non-flagged names are often ASCII; UTF-8 is the safest
    // fallback for the Arabic, Japanese and European file names this app sees.
    return raw;
  }

  function readZip64Extra(extra, view, base, entry) {
    let offset = 0;
    while (offset + 4 <= extra.length) {
      const id = u16(view, base + offset);
      const size = u16(view, base + offset + 2);
      if (id === 0x0001) {
        let cursor = base + offset + 4;
        if (entry.uncompressedSize === 0xffffffff) {
          entry.uncompressedSize = u64(view, cursor);
          cursor += 8;
        }
        if (entry.compressedSize === 0xffffffff) {
          entry.compressedSize = u64(view, cursor);
          cursor += 8;
        }
        if (entry.localOffset === 0xffffffff) {
          entry.localOffset = u64(view, cursor);
          cursor += 8;
        }
      }
      offset += 4 + size;
    }
  }

  async function list(file) {
    const eocd = await findEocd(file);
    if (!eocd.entries) return [];
    if (eocd.cdOffset + eocd.cdSize > file.size) {
      throw new Error("The ZIP central directory is outside the file.");
    }

    const cd = await readAt(file, eocd.cdOffset, eocd.cdSize);
    const view = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
    const entries = [];
    let offset = 0;

    while (offset + 46 <= cd.length && entries.length < eocd.entries) {
      if (u32(view, offset) !== SIG_CD) break;
      const flags = u16(view, offset + 8);
      const method = u16(view, offset + 10);
      const nameLength = u16(view, offset + 28);
      const extraLength = u16(view, offset + 30);
      const commentLength = u16(view, offset + 32);
      const nameStart = offset + 46;
      const extraStart = nameStart + nameLength;

      if (extraStart + extraLength + commentLength > cd.length) break;

      const name = decodeName(cd.subarray(nameStart, nameStart + nameLength), flags);
      const entry = {
        name,
        isDirectory: name.endsWith("/") || name.endsWith("\\"),
        method,
        flags,
        compressedSize: u32(view, offset + 20),
        uncompressedSize: u32(view, offset + 24),
        localOffset: u32(view, offset + 42)
      };

      readZip64Extra(cd.subarray(extraStart, extraStart + extraLength), view, extraStart, entry);
      entries.push(entry);
      offset = extraStart + extraLength + commentLength;
    }

    return entries;
  }

  function sanitizePath(name) {
    const parts = String(name || "")
      .replace(/\\/g, "/")
      .replace(/^[a-zA-Z]:/, "")
      .replace(/^\/+/, "")
      .split("/")
      .filter((part) => part && part !== "." && part !== ".." && part !== "__MACOSX");
    return parts.join("/");
  }

  async function ensureDirectory(root, parts) {
    let directory = root;
    for (const part of parts) {
      directory = await directory.getDirectoryHandle(part, { create: true });
    }
    return directory;
  }

  async function exists(directory, name) {
    try {
      await directory.getFileHandle(name, { create: false });
      return true;
    } catch (error) {
      if (error && error.name === "NotFoundError") return false;
      throw error;
    }
  }

  async function readEntry(file, entry) {
    const header = await readAt(file, entry.localOffset, 30);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    if (u32(view, 0) !== SIG_LOCAL) {
      throw new Error("Broken ZIP entry: " + entry.name);
    }
    const nameLength = u16(view, 26);
    const extraLength = u16(view, 28);
    const dataStart = entry.localOffset + 30 + nameLength + extraLength;
    return readAt(file, dataStart, entry.compressedSize);
  }

  async function writeEntry(file, entry, destination, overwrite) {
    const clean = sanitizePath(entry.name);
    if (!clean) return "skipped";
    if (entry.isDirectory) {
      await ensureDirectory(destination, clean.split("/").filter(Boolean));
      return "skipped";
    }

    const parts = clean.split("/");
    const filename = parts.pop();
    const parent = await ensureDirectory(destination, parts);

    if (!overwrite && (await exists(parent, filename))) return "skipped";

    const target = await parent.getFileHandle(filename, { create: true });
    const writable = await target.createWritable();
    try {
      if (entry.method === 0) {
        const data = await readEntry(file, entry);
        await writable.write(data);
        await writable.close();
      } else if (entry.method === 8) {
        if (typeof DecompressionStream !== "function") {
          throw new Error("This browser cannot decompress DEFLATE streams.");
        }
        const data = await readEntry(file, entry);
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        await stream.pipeTo(writable);
      } else {
        throw new Error("Unsupported compression method " + entry.method + " for " + entry.name);
      }
      return "extracted";
    } catch (error) {
      try {
        await writable.abort();
      } catch (_) {
        /* ignore */
      }
      throw error;
    }
  }

  async function extract(file, destination, options) {
    const opts = Object.assign({ overwrite: false, onProgress: null }, options || {});
    const entries = await list(file);
    const result = { extracted: 0, skipped: 0, errors: [] };
    let done = 0;

    for (const entry of entries) {
      done += 1;
      try {
        const status = await writeEntry(file, entry, destination, opts.overwrite);
        if (status === "extracted") result.extracted += 1;
        else result.skipped += 1;
      } catch (error) {
        result.errors.push({ name: entry.name, message: error.message || String(error) });
      }
      if (opts.onProgress) opts.onProgress(done, entries.length, entry.name, result);
    }

    return result;
  }

  async function extractGzip(file, destination, filename, overwrite) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This browser cannot decompress GZIP files.");
    }
    const targetName = filename || file.name.replace(/\.gz$/i, "") || "extracted";
    if (!overwrite && (await exists(destination, targetName))) {
      return { extracted: 0, skipped: 1, errors: [] };
    }
    const target = await destination.getFileHandle(targetName, { create: true });
    const writable = await target.createWritable();
    try {
      await file.stream().pipeThrough(new DecompressionStream("gzip")).pipeTo(writable);
      return { extracted: 1, skipped: 0, errors: [] };
    } catch (error) {
      try {
        await writable.abort();
      } catch (_) {
        /* ignore */
      }
      throw error;
    }
  }

  function detectSystem(entries) {
    if (!window.Systems) return null;
    const scores = new Map();
    entries.forEach((entry) => {
      if (entry.isDirectory) return;
      const ext = window.Systems.extensionOf(entry.name);
      const list = window.Systems.detectExtensionAny(ext);
      if (list.length === 1) {
        scores.set(list[0], (scores.get(list[0]) || 0) + 1);
      }
      const parts = entry.name.split(/[\\/]/).slice(0, -1);
      const byFolder = window.Systems.detectPath(parts, null);
      if (byFolder) scores.set(byFolder, (scores.get(byFolder) || 0) + 3);
    });
    let best = null;
    let bestScore = 0;
    scores.forEach((score, id) => {
      if (score > bestScore) {
        best = id;
        bestScore = score;
      }
    });
    return best;
  }

  function supported(filename) {
    const ext = String(filename || "").toLowerCase().split(".").pop();
    if (ext === "gz") return true;
    if (ext === "zip") return true;
    return false;
  }

  window.ZipKit = {
    list,
    extract,
    extractGzip,
    detectSystem,
    supported,
    sanitizePath
  };
})();
