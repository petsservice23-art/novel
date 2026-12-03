const mongoose = require('mongoose');
require('dotenv').config();

async function diagnoseFast() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const novels = await db.collection('novels').find({}, { projection: { _id: 1, title: 1, total_chapters: 1, slug: 1 } }).toArray();
  const chaptersCol = db.collection('chapters');

  // 1. Placeholder chapters
  const placeholders = await chaptersCol.find({
    $or: [
      { title: /The Journey Unfolds/i },
      { content: /As the sun rose high over the empire/i }
    ]
  }, { projection: { _id: 1, novel_id: 1, chapter_number: 1, title: 1, r2_key: 1 } }).toArray();

  console.log(`Placeholder chapters in DB (${placeholders.length}):`);
  for (const p of placeholders) {
    const nov = novels.find(n => String(n._id) === String(p.novel_id));
    console.log(`  [${nov ? nov.title : p.novel_id}] Ch ${p.chapter_number} (_id: ${p._id}): "${p.title}" (r2_key: ${p.r2_key})`);
  }

  // 2. Fast aggregation on chapters without loading content
  const stats = await chaptersCol.aggregate([
    {
      $project: {
        novel_id: 1,
        chapter_number: 1,
        title: 1,
        hasContentOrR2: {
          $or: [
            { $and: [{ $ne: ['$r2_key', null] }, { $ne: ['$r2_key', ''] }] },
            { $and: [{ $ne: ['$content', null] }, { $ne: ['$content', ''] }] }
          ]
        }
      }
    },
    { $sort: { novel_id: 1, chapter_number: 1 } },
    {
      $group: {
        _id: '$novel_id',
        count: { $sum: 1 },
        minNum: { $min: '$chapter_number' },
        maxNum: { $max: '$chapter_number' },
        nums: { $push: '$chapter_number' },
        missingContentCount: {
          $sum: { $cond: ['$hasContentOrR2', 0, 1] }
        }
      }
    }
  ]).toArray();

  const statsMap = new Map(stats.map(s => [String(s._id), s]));
  const targetNames = ['Taming My Child', 'Knitted Dolls', 'Bad Ending', 'Terminally Ill'];

  console.log('\nChecking all novels for gaps, desync, duplicates, empty content:');
  for (const novel of novels) {
    const s = statsMap.get(String(novel._id));
    const count = s ? s.count : 0;
    const minNum = s ? s.minNum : 0;
    const maxNum = s ? s.maxNum : 0;
    const nums = s ? s.nums : [];
    const uniqueCount = new Set(nums).size;
    const hasDuplicates = uniqueCount !== count;
    const hasGaps = count > 0 && (minNum !== 1 || maxNum !== count || hasDuplicates);
    const desynced = (novel.total_chapters || 0) !== count;
    const missingContent = s ? s.missingContentCount : 0;
    const isTarget = targetNames.some(t => novel.title.toLowerCase().includes(t.toLowerCase()));

    if (isTarget || hasGaps || hasDuplicates || desynced || missingContent > 0) {
      let gaps = [];
      if (hasGaps) {
        const set = new Set(nums);
        for (let i = 1; i <= maxNum; i++) {
          if (!set.has(i)) gaps.push(i);
        }
      }
      console.log(JSON.stringify({
        _id: novel._id,
        title: novel.title,
        novel_total_chapters: novel.total_chapters,
        realChapterCount: count,
        minNum,
        maxNum,
        hasDuplicates,
        gaps: gaps.slice(0, 15),
        totalGaps: gaps.length,
        desynced,
        missingContent,
        isTarget
      }));
    }
  }

  await mongoose.disconnect();
}

diagnoseFast().catch(err => { console.error(err); process.exit(1); });
