#!/usr/bin/env node
// Packs game asset trees into content-addressed buckets plus a manifest.
//
//   node scripts/build-data-buckets.js --out public/assets \
//     --add path/to/src/bin/Data@/Data --add path/to/src/bin/fonts@/fonts \
//     [--exclude "/fonts/NotoSansJP-*"] [--brotli]
//
// Each bucket is the plain concatenation of the files it holds, written as
// data-<sha256 prefix>.data. data-manifest.json lists every bucket with its
// full SHA256 and its file table; public/mu-data-loader.js mounts them into
// the Emscripten FS at the given paths.
//
// Bucket boundaries are content-defined at file granularity: files are sorted
// by path, and a bucket is closed after a file whose path hash hits a fixed
// pattern (once the bucket has reached --min-mb), or before it would exceed
// --max-mb. Editing a file therefore changes its own bucket; adding or
// resizing a file can also move the next boundary, but the split realigns at
// the following hash cut instead of shifting every later bucket.
//
// --exclude leaves out the files whose mounted path matches a pattern (* and ?
// wildcards, * stays within one path segment). --brotli writes a precompressed
// data-<hash>.data.br next to each bucket that lacks one, and records its size
// as the bucket's br_bytes in the manifest; src/web/static.js
// serves it to browsers that accept br, which cuts the transfer roughly in half.

const { precompressFile } = require("./precompress");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const MANIFEST_NAME = "data-manifest.json";
const BUCKET_PATTERN = /^data-[0-9a-f]{20}\.data(\.br)?$/;
const MB = 1024 * 1024;
const DEFAULTS = { minBytes: 20 * MB, maxBytes: 32 * MB, cutModulus: 64 };

function parseArgs(argv) {
  const options = { sources: [], out: null, minMb: null, maxMb: null, prune: true, exclude: [], brotli: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === "--add") {
      const value = next();
      const at = value.lastIndexOf("@");
      if (at <= 0) throw new Error(`--add expects <dir>@<mount>, got ${value}`);
      options.sources.push({ dir: value.slice(0, at), mount: value.slice(at + 1) });
    } else if (arg === "--out") {
      options.out = next();
    } else if (arg === "--min-mb") {
      options.minMb = Number(next());
    } else if (arg === "--max-mb") {
      options.maxMb = Number(next());
    } else if (arg === "--no-prune") {
      options.prune = false;
    } else if (arg === "--exclude") {
      options.exclude.push(next());
    } else if (arg === "--brotli") {
      options.brotli = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.out || options.sources.length === 0) {
    throw new Error("Usage: build-data-buckets.js --out <dir> --add <dir>@<mount> [--add ...] [--exclude <pattern> ...] [--min-mb 20] [--max-mb 32] [--no-prune] [--brotli]");
  }
  return options;
}

function normalizeMount(mount) {
  const clean = "/" + mount.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return clean === "/" ? "" : clean;
}

// "/fonts/Noto*" -> a RegExp over the whole mounted path.
function excludePattern(glob) {
  const body = glob
    .split("")
    .map((ch) => (ch === "*" ? "[^/]*" : ch === "?" ? "[^/]" : ch.replace(/[\\^$.|+()[\]{}]/g, "\\$&")))
    .join("");
  return new RegExp(`^${body}$`);
}

// Every regular file under the sources, as { source, target, size }, minus
// the ones matching an exclude pattern.
function collectFiles(sources, exclude = []) {
  const excluded = exclude.map(excludePattern);
  const files = [];
  const seen = new Map();
  for (const { dir, mount } of sources) {
    const root = path.resolve(dir);
    if (!fs.statSync(root).isDirectory()) throw new Error(`Not a directory: ${root}`);
    const base = normalizeMount(mount);
    const walk = (current, rel) => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        const relPath = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(full, relPath);
        } else if (entry.isFile()) {
          const target = `${base}/${relPath}`;
          if (excluded.some((pattern) => pattern.test(target))) continue;
          if (seen.has(target)) {
            throw new Error(`Two sources map to ${target}: ${seen.get(target)} and ${full}`);
          }
          seen.set(target, full);
          files.push({ source: full, target, size: fs.statSync(full).size });
        }
      }
    };
    walk(root, "");
  }
  files.sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : 0));
  return files;
}

function pathHash(target) {
  return crypto.createHash("sha256").update(target).digest().readUInt32BE(0);
}

// Groups sorted files into buckets. Pure: depends only on paths and sizes.
function planBuckets(files, { minBytes, maxBytes, cutModulus } = DEFAULTS) {
  const buckets = [];
  let current = [];
  let size = 0;
  const close = () => {
    if (current.length) buckets.push(current);
    current = [];
    size = 0;
  };
  for (const file of files) {
    if (current.length && size + file.size > maxBytes) close();
    current.push(file);
    size += file.size;
    if (size >= maxBytes || (size >= minBytes && pathHash(file.target) % cutModulus === 0)) {
      close();
    }
  }
  close();
  return buckets;
}

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function buildBuckets(options) {
  const minBytes = options.minMb != null ? options.minMb * MB : DEFAULTS.minBytes;
  const maxBytes = options.maxMb != null ? options.maxMb * MB : DEFAULTS.maxBytes;
  if (!(minBytes > 0 && maxBytes >= minBytes)) throw new Error("Need 0 < --min-mb <= --max-mb");

  const outDir = path.resolve(options.out);
  fs.mkdirSync(outDir, { recursive: true });

  const files = collectFiles(options.sources, options.exclude);
  const cutModulus = options.cutModulus || DEFAULTS.cutModulus;
  const plan = planBuckets(files, { minBytes, maxBytes, cutModulus });
  const manifest = { format: 1, total_bytes: 0, file_count: files.length, buckets: [] };
  let written = 0;

  for (const group of plan) {
    const data = Buffer.concat(group.map((file) => {
      const bytes = fs.readFileSync(file.source);
      if (bytes.length !== file.size) throw new Error(`File changed while packing: ${file.source}`);
      return bytes;
    }));
    const sha256 = crypto.createHash("sha256").update(data).digest("hex");
    const name = `data-${sha256.slice(0, 20)}.data`;
    const target = path.join(outDir, name);
    // Content-addressed: an existing file with this name already holds these
    // bytes. Leaving it untouched keeps its mtime, and so its ETag, stable.
    if (!fs.existsSync(target) || fs.statSync(target).size !== data.length) {
      // A precompressed copy of the old bytes would no longer match.
      fs.rmSync(`${target}.br`, { force: true });
      writeAtomic(target, data);
      written++;
    }
    manifest.buckets.push({
      file: name,
      sha256,
      bytes: data.length,
      files: group.map((file) => [file.target, file.size]),
    });
    manifest.total_bytes += data.length;
  }

  writeAtomic(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest));

  let removed = 0;
  if (options.prune) {
    const keep = new Set(manifest.buckets.map((bucket) => bucket.file));
    for (const entry of fs.readdirSync(outDir)) {
      if (BUCKET_PATTERN.test(entry) && !keep.has(entry.replace(/\.br$/, ""))) {
        fs.unlinkSync(path.join(outDir, entry));
        removed++;
      }
    }
  }

  return { manifest, written, removed, outDir };
}

// Writes data-<hash>.data.br for every bucket of the manifest that lacks one
// (a bucket's bytes never change, so an existing copy is current). Runs the
// compressions in parallel on the libuv thread pool.
async function compressBuckets(manifest, outDir, { concurrency = 4, quality } = {}) {
  const pending = manifest.buckets.filter((bucket) => !fs.existsSync(path.join(outDir, `${bucket.file}.br`)));
  let next = 0;
  const worker = async () => {
    while (next < pending.length) {
      const bucket = pending[next++];
      await precompressFile(path.join(outDir, bucket.file), { quality });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));

  // The loader counts progress in transferred bytes: record each .br size.
  for (const bucket of manifest.buckets) {
    bucket.br_bytes = fs.statSync(path.join(outDir, `${bucket.file}.br`)).size;
  }
  writeAtomic(path.join(outDir, MANIFEST_NAME), JSON.stringify(manifest));
  return { compressed: pending.length };
}

async function main() {
  const started = Date.now();
  const options = parseArgs(process.argv.slice(2));
  const { manifest, written, removed, outDir } = buildBuckets(options);
    const sizes = manifest.buckets.map((bucket) => bucket.bytes);
    console.log(
      `[buckets] ${manifest.file_count} files -> ${manifest.buckets.length} buckets, ` +
        `${(manifest.total_bytes / MB).toFixed(1)} MB ` +
        `(largest ${(Math.max(0, ...sizes) / MB).toFixed(1)} MB) in ${outDir}`,
    );
    console.log(
      `[buckets] ${written} written, ${manifest.buckets.length - written} unchanged, ` +
        `${removed} stale removed, ${((Date.now() - started) / 1000).toFixed(1)}s`,
  );
  if (options.brotli) {
    const brStarted = Date.now();
    const concurrency = Math.max(1, Number(process.env.UV_THREADPOOL_SIZE) || 4);
    const { compressed } = await compressBuckets(manifest, outDir, { concurrency });
    console.log(
      `[buckets] brotli: ${compressed} compressed, ${manifest.buckets.length - compressed} unchanged, ` +
        `${(manifest.buckets.reduce((sum, bucket) => sum + bucket.br_bytes, 0) / MB).toFixed(1)} MB over the wire, ` +
        `${((Date.now() - brStarted) / 1000).toFixed(1)}s`,
    );
  }
}

if (require.main === module) {
  // Brotli runs on the libuv thread pool (4 threads by default). It must be
  // sized before the first async operation uses it.
  if (!process.env.UV_THREADPOOL_SIZE) {
    process.env.UV_THREADPOOL_SIZE = String(Math.max(1, require("os").availableParallelism() - 1));
  }
  main().catch((error) => {
    console.error(`[buckets] ${error.message}`);
    process.exit(1);
  });
}

module.exports = {
  buildBuckets,
  compressBuckets,
  collectFiles,
  planBuckets,
  parseArgs,
  MANIFEST_NAME,
  DEFAULTS,
};
