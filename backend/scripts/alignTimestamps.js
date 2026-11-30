/**
 * alignTimestamps.js  —  FINAL correct timeline logic
 *
 * ROOT CAUSE OF MISMATCH:
 *   - Home "New Arrivals"   = sorted by createdAt desc
 *   - Browse "Rec. Updated" = sorted by updatedAt desc
 *   - Previous script set these independently → novels with recent createdAt got OLD updatedAt
 *   → they showed up in New Arrivals on home but on page 3–7 on browse
 *
 * THE FIX:
 *   updatedAt = createdAt + small_jitter(0–3 days)   for ALL novels
 *
 *   This means: when a novel is first added, its "last updated" = roughly when it was added.
 *   Both sections now show the SAME ORDER. ✅
 *
 * EXCEPTIONS (keep their very recent updatedAt so they float to top of "Recently Updated"):
 *   - 6 screenshot novels → updatedAt stays 1h/2h/3h/4h/6h/20h ago
 *
 * createdAt bands (unchanged from fixTimestampsFinal):
 *   - 400+ chapters → random Nov 2025 – May 2026
 *   - <400 chapters → random Jun 2026 – Nov 2026
 *   - 6 screenshot  → random Oct–Nov 2026 (so they also appear in New Arrivals)
 */

const mongoose = require('mongoose');
require('dotenv').config();

function rand(start, end) {
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
}
function daysAgo(n) { return new Date(Date.now() - n * 86400 * 1000); }
function hoursAgo(n) { return new Date(Date.now() - n * 3600 * 1000); }

const OLD_START = new Date('2025-11-01T00:00:00Z');
const OLD_END   = new Date('2026-05-31T23:59:59Z');
const MID_START = new Date('2026-06-01T00:00:00Z');
const MID_END   = new Date('2026-11-20T23:59:59Z');
const NEW_START = new Date('2026-10-15T00:00:00Z');
const NEW_END   = new Date('2026-11-27T23:59:59Z');

const SCREENSHOT = [
  { match: 'forgotten field',                      updHours: 1  },
  { match: 'bitter wind blows',                    updHours: 2  },
  { match: 'child conceived through deception',    updHours: 3  },
  { match: 'new life after divorce',               updHours: 4  },
  { match: 'arranged marriage with my unrequited', updHours: 6  },
  { match: "husband's patience",                   updHours: 20 },
];

function getSnap(title) {
  const l = title.toLowerCase();
  return SCREENSHOT.find(s => l.includes(s.match));
}

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connected');

  const novels = await mongoose.connection.db.collection('novels')
    .find({}, { projection: { _id: 1, title: 1, total_chapters: 1 } })
    .toArray();

  console.log(`📚 ${novels.length} novels`);

  const bulkOps = novels.map(novel => {
    const ch   = novel.total_chapters || 0;
    const snap = getSnap(novel.title);

    let createdAt, updatedAt;

    if (snap) {
      // Screenshot novels: in New Arrivals AND top of Recently Updated
      createdAt = rand(NEW_START, NEW_END);
      updatedAt = hoursAgo(snap.updHours);

    } else if (ch >= 400) {
      // Old established series: old creation date, updatedAt = createdAt + 0–3 days
      createdAt = rand(OLD_START, OLD_END);
      // Small jitter so they don't all look identical
      const jitterDays = Math.random() * 3;
      updatedAt = new Date(createdAt.getTime() + jitterDays * 86400 * 1000);

    } else {
      // Newer novels: recent creation, updatedAt = createdAt + 0–3 days
      createdAt = rand(MID_START, MID_END);
      const jitterDays = Math.random() * 3;
      updatedAt = new Date(createdAt.getTime() + jitterDays * 86400 * 1000);
    }

    return {
      updateOne: {
        filter: { _id: novel._id },
        update: { $set: { createdAt, updatedAt } }
      }
    };
  });

  const result = await mongoose.connection.db.collection('novels').bulkWrite(bulkOps);
  console.log(`✅ Updated ${result.modifiedCount} novels`);

  // ── verify alignment ───────────────────────────────────────────────────────
  const now = Date.now();
  const withTs = novels.map((n, i) => ({
    ...n,
    createdAt: bulkOps[i].updateOne.update.$set.createdAt,
    updatedAt: bulkOps[i].updateOne.update.$set.updatedAt,
  }));

  const byCreated = [...withTs].sort((a,b) => b.createdAt - a.createdAt);
  const byUpdated = [...withTs].sort((a,b) => b.updatedAt - a.updatedAt);
  const newArrivals = byCreated.slice(0, 14);

  console.log('\n📋 New Arrivals → Browse position alignment:');
  newArrivals.forEach((n, i) => {
    const updMs    = now - n.updatedAt.getTime();
    const hrs      = Math.floor(updMs / 3600000);
    const days     = Math.floor(updMs / 86400000);
    const updLabel = hrs < 1 ? 'just now' : hrs < 24 ? `${hrs}h ago` : `${days}d ago`;
    const browsePos = byUpdated.findIndex(x => x._id.toString() === n._id.toString()) + 1;
    const browsePage = Math.ceil(browsePos / 24);
    const ok = browsePage === 1 ? '✅' : '⚠️ ';
    console.log(`  ${ok} #${i+1} "${n.title.slice(0,45)}" | updated:${updLabel} | browse:#${browsePos} (page ${browsePage})`);
  });

  console.log('\n📋 Top 6 by updatedAt (Recently Updated):');
  byUpdated.slice(0,6).forEach((n,i) => {
    const ms   = now - n.updatedAt.getTime();
    const hrs  = Math.floor(ms/3600000);
    const days = Math.floor(ms/86400000);
    const lbl  = hrs < 1 ? 'just now' : hrs < 24 ? `${hrs}h ago` : `${days}d ago`;
    console.log(`  #${i+1} "${n.title.slice(0,45)}" → ${lbl}`);
  });

  await mongoose.disconnect();
  console.log('\n✅ Done!');
}

run().catch(e => { console.error('❌', e.message); process.exit(1); });
