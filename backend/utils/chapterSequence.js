const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');

/**
 * Resequences all remaining chapters of a novel sequentially (1..N)
 * ordered by (chapter_number, _id) and syncs novel.total_chapters.
 */
async function resequenceNovelChapters(novelId, { touchUpdatedAt = true } = {}) {
  const remaining = await Chapter.find({ novel_id: novelId })
    .sort({ chapter_number: 1, _id: 1 })
    .select('_id chapter_number')
    .lean();

  const needsTwoPhase = remaining.some((ch, idx) => ch.chapter_number < idx + 1);
  const changed = remaining
    .map((ch, idx) => ({ id: ch._id, oldNum: ch.chapter_number, newNum: idx + 1 }))
    .filter(item => item.oldNum !== item.newNum);

  if (changed.length > 0) {
    if (needsTwoPhase) {
      await Chapter.bulkWrite(
        changed.map((item, i) => ({
          updateOne: {
            filter: { _id: item.id },
            update: { $set: { chapter_number: 1000000 + i } }
          }
        })),
        { ordered: true }
      );
    }

    await Chapter.bulkWrite(
      changed.map(item => ({
        updateOne: {
          filter: { _id: item.id },
          update: { $set: { chapter_number: item.newNum } }
        }
      })),
      { ordered: true }
    );
  }

  const novelUpdate = { total_chapters: remaining.length };
  if (touchUpdatedAt) novelUpdate.updatedAt = new Date();
  await Novel.findByIdAndUpdate(novelId, novelUpdate);

  return { remainingCount: remaining.length, resequencedCount: changed.length };
}

module.exports = { resequenceNovelChapters };
