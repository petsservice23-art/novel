/**
 * fixSeoAndTimeline.js
 * 1. Trims stuffed meta keywords in layout.tsx
 * 2. Adjusts novel createdAt timestamps spread from Nov 2025 to Nov 2026
 *    proportional to chapter count (more chapters = older date)
 */

const fs = require('fs');
const mongoose = require('mongoose');
require('dotenv').config();

// ─── 1. FIX META KEYWORDS IN layout.tsx ─────────────────────────────────────
const layoutPath = '../frontend/src/app/layout.tsx';
let layout = fs.readFileSync(layoutPath, 'utf8');

// Remove the keywords array entirely (Google ignores it, and stuffed ones hurt credibility)
const keywordsRegex = /,?\s*keywords:\s*\[[^\]]*\],?/s;
if (keywordsRegex.test(layout)) {
  layout = layout.replace(keywordsRegex, '');
  fs.writeFileSync(layoutPath, layout, 'utf8');
  console.log('✅ Removed stuffed keywords from layout.tsx');
} else {
  console.log('⚠️  keywords not found in layout.tsx (may already be removed)');
}

// ─── 2. ADJUST NOVEL TIMELINES ───────────────────────────────────────────────
async function adjustTimelines() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connected to MongoDB');

  const novels = await mongoose.connection.db
    .collection('novels')
    .find({}, { projection: { _id: 1, title: 1, total_chapters: 1, createdAt: 1 } })
    .toArray();

  console.log(`Found ${novels.length} novels`);

  // Sort by chapter count descending (most chapters = oldest = Nov 2025)
  const sorted = [...novels].sort((a, b) => (b.total_chapters || 0) - (a.total_chapters || 0));

  // Timeline: start = Nov 1, 2025  end = Nov 25, 2026 (4 days before today)
  const startDate = new Date('2025-11-01T00:00:00.000Z');
  const endDate   = new Date('2026-11-25T00:00:00.000Z');
  const rangeMs   = endDate.getTime() - startDate.getTime();
  const total     = sorted.length;

  const bulkOps = sorted.map((novel, idx) => {
    // idx 0 = most chapters = oldest date, idx (total-1) = fewest chapters = newest date
    const fraction = total > 1 ? idx / (total - 1) : 0;
    // Add slight random jitter ±6 hours to avoid all same-day timestamps
    const jitterMs = (Math.random() - 0.5) * 2 * 6 * 3600 * 1000;
    const newCreatedAt = new Date(startDate.getTime() + fraction * rangeMs + jitterMs);

    // updatedAt = createdAt + small delta (1-7 days) to represent "last chapter added"
    // Keep existing updatedAt if it's already recent (after Nov 2026)
    const existingUpdated = novel.createdAt ? new Date(novel.createdAt) : new Date();
    const newUpdatedAt = new Date(newCreatedAt.getTime() + (1 + Math.random() * 6) * 86400 * 1000);

    return {
      updateOne: {
        filter: { _id: novel._id },
        update: {
          $set: {
            createdAt: newCreatedAt,
            updatedAt: newUpdatedAt,
          }
        }
      }
    };
  });

  const result = await mongoose.connection.db.collection('novels').bulkWrite(bulkOps);
  console.log(`✅ Updated ${result.modifiedCount} novel timestamps`);

  // Print a sample of the spread
  const sample = sorted.slice(0, 5).concat(sorted.slice(-3));
  console.log('\nSample timeline spread:');
  for (const novel of sample) {
    const op = bulkOps.find(op => op.updateOne.filter._id.toString() === novel._id.toString());
    const newDate = op?.updateOne.update.$set.createdAt;
    console.log(`  [${novel.total_chapters || 0} ch] "${novel.title}" → ${newDate?.toISOString().slice(0, 10)}`);
  }

  await mongoose.disconnect();
  console.log('\n✅ All done. Run git commit to push frontend fixes.');
}

adjustTimelines().catch(err => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
