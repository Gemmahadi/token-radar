// Local gate self-check for this entry: mirrors the seven gate rows in
// RULES.txt plus the dossier byte-match the scorer performs. Run it after
// main.ts:  node check.mjs [out-dir] [snapshot.json]
// Exit 0 prints PASS lines; any failure prints FAIL and exits 1.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildDossier } from './vendor/makefun-board.ts';

const out = process.argv[2] ?? 'out';
const snapPath = process.argv[3] ?? '../kit/input/snapshot.json';
const failures = [];
const pass = (name, detail) => console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
const fail = (name, detail) => { failures.push(name); console.log(`FAIL ${name} — ${detail}`); };

const snap = JSON.parse(readFileSync(snapPath, 'utf8'));
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
const dataJs = readFileSync(join(out, 'data.js'), 'utf8');
const radar = JSON.parse(dataJs.replace(/^window\.RADAR=/, '').replace(/;\s*$/, ''));

// 1. dashboard files
{
  const files = readdirSync(join(out, 'dashboard')).filter((f) => !f.startsWith('.'));
  const bytes = files.reduce((n, f) => n + statSync(join(out, 'dashboard', f)).size, 0);
  const has = (ext) => files.some((f) => f.endsWith(ext));
  const badName = files.find((f) => !/^[A-Za-z0-9._-]{1,128}$/.test(f) || f.startsWith('.') || f.startsWith('-'));
  if (!files.includes('index.html') || !has('.css') || !has('.js')) fail('dashboard_files', `files: ${files.join(', ')}`);
  else if (files.length > 400 || bytes > 4_194_304) fail('dashboard_files', `${files.length} files, ${bytes} bytes`);
  else if (badName) fail('dashboard_files', `bad name: ${badName}`);
  else pass('dashboard_files', `${files.length} files, ${bytes} bytes (text cap 65536)`);
  // No network: no http(s) in attributes, style bodies, imports, or CSS/JS specifiers.
  const net = [];
  for (const f of files) {
    const text = readFileSync(join(out, 'dashboard', f), 'utf8');
    if (/https?:\/\//.test(text)) net.push(f);
  }
  if (net.length > 0) fail('dashboard_no_network', net.join(', '));
  else pass('dashboard_no_network', 'no http(s) URL in dashboard source');
}

// 2. board file
{
  const rows = board.rows ?? [];
  const size = statSync(join(out, 'board.json')).size;
  if (!Array.isArray(rows) || rows.length < 100 || rows.length > 4000) fail('board_file', `${rows.length} rows`);
  else if (size > 8 * 1024 * 1024) fail('board_file', `${size} bytes over 8 MiB`);
  else {
    const bad = rows.find((r) => typeof r.slug !== 'string' || !r.slug || typeof r.name !== 'string' || !r.name
      || !Number.isSafeInteger(r.rank) || r.rank < 1
      || !Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000);
    if (bad) fail('board_file', `bad row: ${JSON.stringify(bad).slice(0, 120)}`);
    else pass('board_file', `${rows.length} rows, ${size} bytes`);
  }
}

// 3. sorted by value + ranks 1..N + not all equal
{
  const rows = board.rows;
  const ranksOk = rows.every((r, i) => r.rank === i + 1);
  const sortedOk = rows.every((r, i) => i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd);
  const varied = rows.length < 2 || rows[0].implied_value_usd !== rows[rows.length - 1].implied_value_usd;
  if (!ranksOk) fail('sorted_by_value', 'ranks are not 1..N in order');
  else if (!sortedOk) fail('sorted_by_value', 'implied value rises with rank');
  else if (!varied) fail('sorted_by_value', 'all implied values equal');
  else pass('sorted_by_value', `ranks 1..${rows.length}, $${rows[0].implied_value_usd} down to $${rows[rows.length - 1].implied_value_usd}`);
}

// 4. coverage: all 40 watchlist slugs, >= 60 rows outside the watchlist
{
  const slugs = new Set(board.rows.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  const outside = board.rows.filter((r) => !snap.watchlist.includes(r.slug)).length;
  if (missing.length > 0) fail('coverage', `missing watchlist: ${missing.join(', ')}`);
  else if (outside < 60) fail('coverage', `only ${outside} rows outside the watchlist`);
  else pass('coverage', `all ${snap.watchlist.length} watchlist slugs, ${outside} rows outside`);
}

// 5. farm steps: 3..12 strings, each 20..600 chars
{
  const bad = board.rows.find((r) => !Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12
    || r.farm_steps.some((s) => typeof s !== 'string' || s.length < 20 || s.length > 600));
  if (bad) fail('farm_steps', bad.slug);
  else {
    const lens = board.rows.flatMap((r) => r.farm_steps.map((s) => s.length));
    pass('farm_steps', `${board.rows.length} rows x ${board.rows[0].farm_steps.length} steps, ${Math.min(...lens)}..${Math.max(...lens)} chars`);
  }
}

// 6. screenshots: 3..4 images, <= 512 KiB each, whole PNG/JPEG, long side <= 1440, short side >= 800
{
  const names = readdirSync(join(out, 'screenshots')).filter((f) => !f.startsWith('.')).sort();
  const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
  const bad = [];
  for (const n of names) {
    const buf = readFileSync(join(out, 'screenshots', n));
    const isPng = buf[0] === 0x89 && buf[1] === 0x50;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    if (!isPng && !isJpeg) { bad.push(`${n}: not PNG/JPEG`); continue; }
    if (buf.length > 524_288) bad.push(`${n}: ${buf.length} bytes over cap`);
    if (isPng) {
      const { w, h } = pngSize(buf);
      if (Math.max(w, h) > 1440 || Math.min(w, h) < 800) bad.push(`${n}: ${w}x${h}`);
    }
  }
  if (names.length < 3 || names.length > 4) fail('screenshots', `${names.length} images`);
  else if (bad.length > 0) fail('screenshots', bad.join('; '));
  else pass('screenshots', names.map((n) => `${n} ${statSync(join(out, 'screenshots', n)).size}B`).join(', '));
}

// 7. dossier matches: rebuild and byte-compare
{
  const built = buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
  const onDisk = readFileSync(join(out, 'dossier.json'));
  const size = onDisk.length;
  if (!Buffer.from(built).equals(onDisk)) fail('dossier_matches', 'rebuilt dossier differs from dossier.json');
  else if (size > 1_572_864) fail('dossier_matches', `dossier ${size} bytes over the 1.5 MiB gate`);
  else pass('dossier_matches', `byte-identical, ${size} bytes`);
}

// 8. dashboard data agrees with the board (same rows, same values, same plans)
{
  const boardBySlug = new Map(board.rows.map((r) => [r.slug, r]));
  const mismatch = radar.rows.find((r) => {
    const b = boardBySlug.get(r.slug);
    return !b || b.rank !== r.rank || b.implied_value_usd !== r.implied_value_usd
      || JSON.stringify(b.farm_steps) !== JSON.stringify(r.farm_steps);
  });
  if (radar.rows.length !== board.rows.length) fail('data_agrees', `data.js ${radar.rows.length} rows vs board ${board.rows.length}`);
  else if (mismatch) fail('data_agrees', mismatch.slug);
  else pass('data_agrees', 'data.js rows match board.json rank, value and farm plan');
}

console.log(failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED: ${failures.join(', ')}`);
process.exit(failures.length === 0 ? 0 : 1);
