#!/usr/bin/env node
/**
 * PENN-AR-BED : LE VOILE D'YS — itch.io HTML5 Packaging Script
 *
 * Packages `dist/` with `index.html` at the archive root into:
 *   /tmp/penn-ar-bed-crozon-v2-hd2d-itch.zip
 *
 * Zero external npm dependencies (uses `zip` CLI with Python `zipfile` fallback).
 * Never writes zip archives inside the git repository.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const OUTPUT_ZIP = '/tmp/penn-ar-bed-crozon-v2-hd2d-itch.zip';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB (${(bytes / 1_000_000).toFixed(2)} MB)`;
}

function walkDir(dir, baseDir = dir, stats = { totalBytes: 0, fileCount: 0, buckets: new Map() }) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(fullPath, baseDir, stats);
    } else if (entry.isFile()) {
      const size = fs.statSync(fullPath).size;
      stats.totalBytes += size;
      stats.fileCount += 1;
      const rel = path.relative(baseDir, fullPath);
      const top = rel.includes(path.sep) ? rel.split(path.sep)[0] : '(root)';
      stats.buckets.set(top, (stats.buckets.get(top) || 0) + size);
    }
  }
  return stats;
}

function main() {
  if (!fs.existsSync(DIST_DIR) || !fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.error('[pack_itch] ERROR: dist/index.html not found. Run `npm run build` first.');
    process.exit(1);
  }

  if (fs.existsSync(OUTPUT_ZIP)) {
    fs.unlinkSync(OUTPUT_ZIP);
  }

  const distStats = walkDir(DIST_DIR);

  // Prefer system `zip`, otherwise fall back cleanly to Python's stdlib `zipfile`
  const hasZip = spawnSync('zip', ['-v'], { stdio: 'ignore' }).status === 0;
  if (hasZip) {
    execFileSync('zip', ['-r', '-q', '-9', OUTPUT_ZIP, '.'], {
      cwd: DIST_DIR,
      stdio: 'inherit',
    });
  } else {
    const pyScript = `
import os, sys, zipfile
dist_dir, out_zip = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_zip, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, _, files in os.walk(dist_dir):
        files.sort()
        for fname in files:
            full = os.path.join(root, fname)
            arcname = os.path.relpath(full, dist_dir)
            zf.write(full, arcname)
`;
    execFileSync('python3', ['-c', pyScript, DIST_DIR, OUTPUT_ZIP], {
      cwd: REPO_ROOT,
      stdio: 'inherit',
    });
  }

  if (!fs.existsSync(OUTPUT_ZIP)) {
    console.error(`[pack_itch] ERROR: Failed to create ${OUTPUT_ZIP}`);
    process.exit(1);
  }

  const zipBytes = fs.statSync(OUTPUT_ZIP).size;
  const ratio = distStats.totalBytes > 0 ? ((zipBytes / distStats.totalBytes) * 100).toFixed(1) : '0.0';

  console.log('');
  console.log('==============================================================');
  console.log("  PENN-AR-BED : LE VOILE D'YS — itch.io Build Archive Ready");
  console.log('==============================================================');
  console.log(`  Source dir   : ${DIST_DIR}`);
  console.log(`  Output zip   : ${OUTPUT_ZIP}`);
  console.log(`  Files packed : ${distStats.fileCount}`);
  console.log(`  Uncompressed : ${formatBytes(distStats.totalBytes)}`);
  console.log(`  Zip archive  : ${formatBytes(zipBytes)} (${ratio}% of raw)`);
  console.log('  Breakdown    :');
  const sortedBuckets = [...distStats.buckets.entries()].sort((a, b) => b[1] - a[1]);
  for (const [bucket, bytes] of sortedBuckets) {
    console.log(`    - ${bucket.padEnd(10)} : ${formatBytes(bytes)}`);
  }
  console.log('==============================================================');
  console.log('  Upload note: On itch.io, enable "This file will be played in the browser"');
  console.log('  and recommended viewport 1280x720 (Fullscreen button enabled).');
  console.log('');
}

main();
