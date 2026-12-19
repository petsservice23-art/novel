const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');

/**
 * Updates numeric "Chapter X" / "Ch. X" prefix inside a title when resequenced,
 * preserving any subtitle (e.g. "Chapter 1: Awakening" -> "Chapter 2: Awakening")
 * and leaving custom unnumbered titles (e.g. "Prologue") untouched.
 */
function syncChapterTitleNumber(title, newNum) {
  if (!title || typeof title !== 'string') return `Chapter ${newNum}`;
  const trimmed = title.trim();
  const match = trimmed.match(/^(?:Chapter|Ch\.?)\s+\d+(.*)$/i);
  if (match) {
    return `Chapter ${newNum}${match[1] || ''}`;
  }
  return trimmed;
}

/**
 * Resequences all remaining chapters of a novel sequentially (1..N)
 * ordered by (chapter_number, _id) and syncs novel.total_chapters.
 */
async function resequenceNovelChapters(novelId, { touchUpdatedAt = true, syncTitles = true } = {}) {
  const remaining = await Chapter.find({ novel_id: novelId })
    .sort({ chapter_number: 1, _id: 1 })
    .select('_id chapter_number title')
    .lean();

  const needsTwoPhase = remaining.some((ch, idx) => ch.chapter_number < idx + 1);
  const changed = remaining
    .map((ch, idx) => {
      const newNum = idx + 1;
      const nextTitle = syncTitles ? syncChapterTitleNumber(ch.title, newNum) : ch.title;
      return {
        id: ch._id,
        oldNum: ch.chapter_number,
        newNum,
        titleChanged: nextTitle !== ch.title,
        nextTitle
      };
    })
    .filter(item => item.oldNum !== item.newNum || item.titleChanged);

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
          update: {
            $set: {
              chapter_number: item.newNum,
              ...(item.titleChanged ? { title: item.nextTitle } : {})
            }
          }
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

/**
 * Opens a slot at targetNum (1..N+1) by shifting existing chapters >= targetNum up by +1
 * using a two-phase bulkWrite so the unique (novel_id, chapter_number) index never collides.
 */
async function makeChapterSlot(novelId, requestedNum, { syncTitles = true } = {}) {
  // First normalize any pre-existing gaps so positions are contiguous 1..N
  const { remainingCount } = await resequenceNovelChapters(novelId, {
    touchUpdatedAt: false,
    syncTitles: false
  });

  const targetNum = Math.max(1, Math.min(Math.floor(Number(requestedNum) || remainingCount + 1), remainingCount + 1));

  if (targetNum <= remainingCount) {
    const toShift = await Chapter.find({ novel_id: novelId, chapter_number: { $gte: targetNum } })
      .sort({ chapter_number: 1, _id: 1 })
      .select('_id chapter_number title')
      .lean();

    if (toShift.length > 0) {
      await Chapter.bulkWrite(
        toShift.map((ch, i) => ({
          updateOne: {
            filter: { _id: ch._id },
            update: { $set: { chapter_number: 1000000 + i } }
          }
        })),
        { ordered: true }
      );

      await Chapter.bulkWrite(
        toShift.map((ch) => {
          const newNum = ch.chapter_number + 1;
          const nextTitle = syncTitles ? syncChapterTitleNumber(ch.title, newNum) : ch.title;
          return {
            updateOne: {
              filter: { _id: ch._id },
              update: {
                $set: {
                  chapter_number: newNum,
                  ...(nextTitle !== ch.title ? { title: nextTitle } : {})
                }
              }
            }
          };
        }),
        { ordered: true }
      );
    }

    return { insertNum: targetNum, shiftedCount: toShift.length };
  }

  return { insertNum: remainingCount + 1, shiftedCount: 0 };
}

module.exports = { resequenceNovelChapters, makeChapterSlot, syncChapterTitleNumber };
