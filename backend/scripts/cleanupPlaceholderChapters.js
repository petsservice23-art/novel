const mongoose = require('mongoose');
require('dotenv').config();
const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');
const { resequenceNovelChapters } = require('../utils/chapterSequence');

async function cleanup() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('Connected to MongoDB');

  // 1. Find all placeholder chapters stored in DB
  const placeholders = await Chapter.find({
    $or: [
      { title: /The Journey Unfolds/i },
      { content: /As the sun rose high over the empire/i }
    ]
  }).select('_id novel_id chapter_number title').lean();

  console.log(`Found ${placeholders.length} placeholder chapters to delete.`);
  const affectedNovelIds = new Set();

  for (const p of placeholders) {
    affectedNovelIds.add(String(p.novel_id));
    console.log(`  Deleting placeholder: novel=${p.novel_id} ch=${p.chapter_number} "${p.title}"`);
  }

  if (placeholders.length > 0) {
    await Chapter.deleteMany({ _id: { $in: placeholders.map(p => p._id) } });
  }

  // 2. Also find ANY novel in the entire DB whose chapters have gaps, start != 1, or desynced total_chapters
  const stats = await Chapter.aggregate([
    { $project: { novel_id: 1, chapter_number: 1 } },
    {
      $group: {
        _id: '$novel_id',
        count: { $sum: 1 },
        minNum: { $min: '$chapter_number' },
        maxNum: { $max: '$chapter_number' }
      }
    }
  ]);

  const novels = await Novel.find({}, '_id title total_chapters').lean();
  const statsMap = new Map(stats.map(s => [String(s._id), s]));

  for (const novel of novels) {
    const nid = String(novel._id);
    const s = statsMap.get(nid);
    const count = s ? s.count : 0;
    const minNum = s ? s.minNum : 0;
    const maxNum = s ? s.maxNum : 0;
    if (affectedNovelIds.has(nid) || (count > 0 && (minNum !== 1 || maxNum !== count)) || (novel.total_chapters || 0) !== count) {
      affectedNovelIds.add(nid);
    }
  }

  console.log(`Resequencing / syncing ${affectedNovelIds.size} novels...`);
  for (const nid of affectedNovelIds) {
    const nov = novels.find(n => String(n._id) === nid);
    // Do NOT alter updatedAt timeline for existing novels during batch cleanup
    const res = await resequenceNovelChapters(nid, { touchUpdatedAt: false });
    console.log(`  ✅ "${nov ? nov.title : nid}": total=${res.remainingCount}, resequenced=${res.resequencedCount}`);
  }

  await mongoose.disconnect();
  console.log('Cleanup complete!');
}

cleanup().catch(err => {
  console.error('Cleanup failed:', err);
  process.exit(1);
});
