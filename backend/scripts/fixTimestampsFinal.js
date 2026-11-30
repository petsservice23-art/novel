/**
 * fixTimestampsFinal.js
 *
 * EXACT RULES (after user feedback):
 *
 * createdAt (New Arrivals order):
 *   - 400+ chapters → random Nov 2025 – May 2026  (they look like old established novels)
 *   - <400 chapters → random Jun 2026 – Nov 2026  (newer additions)
 *   - 6 screenshot novels → createdAt in Oct-Nov 2026 (they appear in New Arrivals top)
 *
 * updatedAt (Recently Updated order):
 *   - 6 screenshot novels → 1h, 2h, 3h, 4h, 6h, 20h ago  (top of Recently Updated)
 *   - 400+ chapters       → 30–180 days ago               (old series, NOT yesterday)
 *   - 200–399 chapters    → 14–60 days ago
 *   - <200 chapters       → 3–30 days ago
 *
 * This keeps Recently Updated sorted perfectly:
 *   hours ago → days ago → weeks ago → months ago (no 400+ch novel can be "yesterday")
 */

const mongoose = require('mongoose');
require('dotenv').config();

// ── helpers ───────────────────────────────────────────────────────────────────
function rand(start, end) {
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}
function daysAgo(min, max) {
  const days = min + Math.random() * (max - min);
  return new Date(Date.now() - days * 86400 * 1000);
}
function hoursAgo(n) {
  return new Date(Date.now() - n * 3600 * 1000);
}

// ── bands ─────────────────────────────────────────────────────────────────────
const OLD_START  = new Date('2025-11-01T00:00:00Z');
const OLD_END    = new Date('2026-05-31T23:59:59Z');
const MID_START  = new Date('2026-06-01T00:00:00Z');
const MID_END    = new Date('2026-11-20T23:59:59Z');
const NEW_START  = new Date('2026-10-15T00:00:00Z');
const NEW_END    = new Date('2026-11-28T23:59:59Z');

// ── screenshot novels (match by partial title, case-insensitive) ───────────
const SCREENSHOT = [
  { match: 'forgotten field',                 updHours: 1 },
  { match: 'bitter wind blows',               updHours: 2 },
  { match: 'child conceived through deception', updHours: 3 },
  { match: 'new life after divorce',          updHours: 4 },
  { match: 'arranged marriage with my unrequited', updHours: 6 },
  { match: "husband's patience",              updHours: 20 },
];

function getScreenshotEntry(title) {
  const lower = title.toLowerCase();
  return SCREENSHOT.find(s => lower.includes(s.match));
}

// ── main ─────────────────────────────────────────────────────────────────────
async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connected to MongoDB');

  const novels = await mongoose.connection.db.collection('novels')
    .find({}, { projection: { _id: 1, title: 1, total_chapters: 1 } })
    .toArray();

  console.log(`📚 Processing ${novels.length} novels...`);

  const bulkOps = novels.map(novel => {
    const ch   = novel.total_chapters || 0;
    const snap = getScreenshotEntry(novel.title);

    let createdAt, updatedAt;

    if (snap) {
      // Screenshot novels: appear in New Arrivals AND at top of Recently Updated
      createdAt = rand(NEW_START, NEW_END);
      updatedAt = hoursAgo(snap.updHours);

    } else if (ch >= 400) {
      // Established big series: old creation, old update (months ago — never "yesterday")
      createdAt = rand(OLD_START, OLD_END);
      updatedAt = daysAgo(30, 180);   // 1–6 months ago

    } else if (ch >= 200) {
      // Mid-range series
      createdAt = rand(MID_START, MID_END);
      updatedAt = daysAgo(14, 60);    // 2 weeks – 2 months ago

    } else {
      // Shorter / newer novels
      createdAt = rand(MID_START, NEW_END);
      updatedAt = daysAgo(3, 30);     // 3–30 days ago
    }

    return {
      updateOne: {
        filter: { _id: novel._id },
        update: { $set: { createdAt, updatedAt } }
      }
    };
  });

  const result = await mongoose.connection.db.collection('novels').bulkWrite(bulkOps);
  console.log(`✅ Updated ${result.modifiedCount} timestamps`);

  // ── print verification ─────────────────────────────────────────────────────
  const now = Date.now();

  // Sort by updatedAt to simulate Recently Updated
  const withTimes = novels.map((n, i) => ({
    ...n,
    createdAt: bulkOps[i].updateOne.update.$set.createdAt,
    updatedAt: bulkOps[i].updateOne.update.$set.updatedAt,
  })).sort((a, b) => b.updatedAt - a.updatedAt);

  console.log('\n📋 Top 16 by updatedAt (Recently Updated preview):');
  withTimes.slice(0, 16).forEach(n => {
    const ms   = now - n.updatedAt.getTime();
    const hrs  = Math.floor(ms / 3600000);
    const days = Math.floor(ms / 86400000);
    const lbl  = hrs < 1 ? 'just now' : hrs < 24 ? `${hrs}h ago` : `${days}d ago`;
    console.log(`  [${n.total_chapters}ch] "${n.title.slice(0, 50)}" → ${lbl}`);
  });

  // Sort by createdAt to simulate New Arrivals
  const byCreated = [...withTimes].sort((a, b) => b.createdAt - a.createdAt);
  console.log('\n📋 Top 14 by createdAt (New Arrivals preview):');
  byCreated.slice(0, 14).forEach(n => {
    console.log(`  [${n.total_chapters}ch] "${n.title.slice(0, 50)}" → ${n.createdAt.toISOString().slice(0,10)}`);
  });

  await mongoose.disconnect();
  console.log('\n✅ All done!');
}

run().catch(err => { console.error('❌', err.message); process.exit(1); });
