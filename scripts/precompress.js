#!/usr/bin/env node
// Writes a brotli-compressed <file>.br next to each given file.
//
//   node scripts/precompress.js public/Main.wasm [more files...]
//
// src/web/static.js serves <file>.br with Content-Encoding: br to browsers that
// accept it, as long as the .br is at least as new as the file it was made from.
// Compressing ahead of time lets it use the slowest, densest setting (quality
// 11) at no cost per request.

const fs = require("fs");
const zlib = require("zlib");

const { constants } = zlib;

// Compresses `file` into `file.br` (atomically) and returns the .br size.
async function precompressFile(file, { quality = constants.BROTLI_MAX_QUALITY } = {}) {
  const data = await fs.promises.readFile(file);
  const compressed = await new Promise((resolve, reject) => {
    zlib.brotliCompress(
      data,
      {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: quality,
          [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
          [constants.BROTLI_PARAM_SIZE_HINT]: data.length,
        },
      },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
  });
  const target = `${file}.br`;
  const tmp = `${target}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, compressed);
  await fs.promises.rename(tmp, target);
  return compressed.length;
}

async function main(files) {
  if (files.length === 0) throw new Error("Usage: precompress.js <file> [file...]");
  for (const file of files) {
    const started = Date.now();
    const size = fs.statSync(file).size;
    const compressed = await precompressFile(file);
    console.log(
      `[precompress] ${file}: ${(size / 1048576).toFixed(1)} MB -> ` +
        `${(compressed / 1048576).toFixed(1)} MB br in ${((Date.now() - started) / 1000).toFixed(1)}s`,
    );
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`[precompress] ${error.message}`);
    process.exit(1);
  });
}

module.exports = { precompressFile };
