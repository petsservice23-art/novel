/**
 * randomizeTimelines.js
 *
 * Rules:
 *  - Novels with 400+ chapters → createdAt somewhere between Nov 1, 2025 – Apr 30, 2026
 *  - Novels with <400 chapters → createdAt randomly between May 1, 2026 – Nov 20, 2026
 *  - Every novel gets a RANDOM date within its band (not sorted/linear)
 *  - updatedAt is INDEPENDENT: random within last 1–60 days (simulates ongoing chapter uploads)
 *    so "Recently Updated" section stays lively and dynamic
 *  - Specific novels from the user's screenshot get a very recent updatedAt (last 6 hours)
 *    so they appear at top of "Recently Updated"
 */

const mongoose = require('mongoose');
require('dotenv').config();

// ── helpers ──────────────────────────────────────────────────────────────────
function randBetween(start, end) {
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}

function hoursAgo(n) {
  return new Date(Date.now() - n * 3600 * 1000);
}

function daysAgo(n) {
  return new Date(Date.now() - n * 86400 * 1000);
}

// ── date bands ───────────────────────────────────────────────────────────────
const OLDEST_START = new Date('2025-11-01T00:00:00Z'); // 400+ ch start
const OLDEST_END   = new Date('2026-04-30T23:59:59Z'); // 400+ ch end

const MID_START    = new Date('2026-05-01T00:00:00Z'); // <400 ch start
const MID_END      = new Date('2026-11-20T23:59:59Z'); // <400 ch end

// ── novels to show as very recently updated (from user screenshot) ─────────
// These will appear at the top of "Recently Updated"
const RECENT_NOVELS_PATTERNS = [
  'do not test your husband',
  'arranged marriage with my unrequited',
  'new life after divorce',
  'child conceived through deception',
  'bitter wind blows',
  'forgotten field',
];

function isRecentNovel(title) {
  const lower = title.toLowerCase();
  return RECENT_NOVELS_PATTERNS.some(p => lower.includes(p));
}

// ── main ─────────────────────────────────────────────────────────────────────
async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connected to MongoDB');

  const novels = await mongoose.connection.db
    .collection('novels')
    .find({}, { projection: { _id: 1, title: 1, total_chapters: 1 } })
    .toArray();

  console.log(`📚 Found ${novels.length} novels`);

  const bulkOps = novels.map(novel => {
    const chapters = novel.total_chapters || 0;
    const isOld    = chapters >= 400;
    const isRecent = isRecentNovel(novel.title);

    // ── createdAt: random within band ──────────────────────────────────────
    const createdAt = isOld
      ? randBetween(OLDEST_START, OLDEST_END)
      : randBetween(MID_START, MID_END);

    // ── updatedAt: independent random, simulates chapter uploads ───────────
    let updatedAt;
    if (isRecent) {
      // These specific novels: appear in top of "Recently Updated"
      // Assign a random time within last 1–8 hours
      updatedAt = hoursAgo(Math.random() * 7 + 1);
    } else if (isOld) {
      // High chapter novels: updated within last 1-15 days (they're active series)
      updatedAt = daysAgo(Math.random() * 14 + 1);
    } else {
      // Mid-range novels: updated within last 2-45 days
      updatedAt = daysAgo(Math.random() * 43 + 2);
    }

    return {
      updateOne: {
        filter: { _id: novel._id },
        update: { $set: { createdAt, updatedAt } }
      }
    };
  });

  const result = await mongoose.connection.db.collection('novels').bulkWrite(bulkOps);
  console.log(`✅ Updated ${result.modifiedCount} novel timestamps`);

  // ── print sample ─────────────────────────────────────────────────────────
  console.log('\n📊 Sample spread:');
  const sorted = [...novels].sort((a, b) => (b.total_chapters || 0) - (a.total_chapters || 0));
  const sample = [
    ...sorted.slice(0, 4),
    ...sorted.slice(Math.floor(sorted.length / 2), Math.floor(sorted.length / 2) + 3),
    ...sorted.slice(-3)
  ];

  for (const novel of sample) {
    const op = bulkOps.find(op => op.updateOne.filter._id.toString() === novel._id.toString());
    const created = op.updateOne.update.$set.createdAt;
    const updated = op.updateOne.update.$set.updatedAt;
    const msDiff  = Date.now() - updated.getTime();
    const hrs     = Math.floor(msDiff / 3600000);
    const days    = Math.floor(msDiff / 86400000);
    const timeAgo = hrs < 1 ? 'just now' : hrs < 24 ? `${hrs}h ago` : `${days}d ago`;
    console.log(`  [${novel.total_chapters || 0} ch] "${novel.title.slice(0, 45)}" | created: ${created.toISOString().slice(0, 10)} | updated: ${timeAgo}`);
  }

  await mongoose.disconnect();
  console.log('\n✅ Done! Deploy frontend & backend for changes to show.');
}

run().catch(err => {
  console.error('❌', err.message);
  process.exit(1);
});
