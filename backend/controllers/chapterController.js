const mongoose = require('mongoose');
const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');
const User = require('../models/User');
const { uploadChapterContent, getChapterContent } = require('../utils/r2Service');
const { cleanChapterContent } = require('../utils/textCleaner');

// Helper to find novel by MongoDB ObjectId OR by unique slug
const findNovelByIdOrSlug = async (identifier) => {
  if (!identifier) return null;
  const isObjectId = mongoose.Types.ObjectId.isValid(identifier);
  const query = isObjectId
    ? { $or: [{ _id: identifier }, { slug: identifier }] }
    : { slug: identifier };
  return await Novel.findOne(query);
};

// Compute real word count from array, HTML, or plain text content
const computeWordCount = (content) => {
  if (!content) return 0;
  if (Array.isArray(content)) {
    return content.join(' ').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  }
  if (typeof content === 'string') {
    return content.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  }
  return 0;
};

// Build 403 locked payload WITH real wordCount & readTime metadata (never leaks chapter text)
const buildLockedResponse = async (chapter) => {
  let rawContent = chapter.content;
  if (!rawContent && chapter.r2_key) {
    rawContent = await getChapterContent(chapter.r2_key).catch(() => null);
  }
  const wordCount = computeWordCount(rawContent);
  return {
    message: 'Chapter is locked',
    tier: 'paid',
    price: (typeof chapter.price === 'number' && chapter.price > 0) ? chapter.price : 10,
    chapterId: chapter._id,
    chapter_number: chapter.chapter_number,
    title: chapter.title,
    wordCount,
    readTime: Math.max(1, Math.ceil(wordCount / 200)),
    is_locked: true
  };
};

// Helper: Resolve chapter content from R2 if stored externally
const resolveChapterPayload = async (chapter, tier) => {
  const chapterObj = chapter.toObject ? chapter.toObject() : { ...chapter };
  if (chapter.r2_key) {
    const r2Content = await getChapterContent(chapter.r2_key);
    if (r2Content) {
      chapterObj.content = r2Content;
    }
  }
  const wordCount = computeWordCount(chapterObj.content);
  return {
    ...chapterObj,
    tier,
    is_locked: false,
    wordCount,
    readTime: Math.max(1, Math.ceil(wordCount / 200))
  };
};

// Helper: Determine chapter tier based on novel length and chapter number
const getChapterTier = (chapterNum, totalChapters) => {
  if (chapterNum >= 201) return 'paid';
  return 'free';
};

// @desc    Get chapters for a novel (list, no content)
// @route   GET /api/chapters/novel/:novelId
// @access  Public
const getChaptersByNovel = async (req, res) => {
  try {
    const novel = await findNovelByIdOrSlug(req.params.novelId);
    if (!novel) return res.status(404).json({ message: 'Novel not found' });

    const chapters = await Chapter.find({ novel_id: novel._id })
      .select('-content')
      .sort({ chapter_number: 1 })
      .lean();

    // Auto-sync novel total_chapters with real chapter count without modifying updatedAt timeline
    if (novel.total_chapters !== chapters.length) {
      await Novel.updateOne(
        { _id: novel._id },
        { $set: { total_chapters: chapters.length } },
        { timestamps: false }
      ).catch(() => {});
    }

    // Annotate each chapter with its tier (free or paid) based on database tier and lock status
    const annotated = chapters.map(ch => {
      const isPaid = ch.tier === 'coin' || ch.tier === 'paid' || ch.is_locked === true;
      const tier = isPaid ? 'coin' : 'free';
      return {
        ...ch,
        tier,
        is_locked: isPaid,
        price: isPaid ? (ch.price || 10) : 0
      };
    });

    res.json(annotated);
  } catch (error) {
    if (error.name === 'CastError') {
      return res.status(404).json({ message: 'Novel not found' });
    }
    console.error("getChaptersByNovel Error:", error);
    res.status(500).json({ message: 'Server Error' });
  }
};

// Helper: Check if user has access to a chapter
const checkUserAccess = async (user, chapter, tier) => {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'superadmin' || user.is_admin || user.is_vip) return true;

  const chapterId = chapter._id.toString();
  const unlockedById = (user.unlocked_chapters || []).map(id => id.toString());

  return unlockedById.includes(chapterId);
};

// @desc    Get single chapter content by ID
// @route   GET /api/chapters/:id
// @access  Tiered
const getChapterById = async (req, res) => {
  try {
    let chapterId = req.params.id;
    if (chapterId.startsWith('dynamic_')) {
      return res.status(404).json({ message: 'Chapter not found' });
    }
    const chapter = await Chapter.findById(chapterId);

    if (!chapter) return res.status(404).json({ message: 'Chapter not found' });

    const novel = await Novel.findById(chapter.novel_id);
    const isPaid = chapter.tier === 'coin' || chapter.tier === 'paid' || chapter.is_locked === true;
    const tier = isPaid ? 'paid' : 'free';

    if (tier === 'free') return res.json(await resolveChapterPayload(chapter, tier));

    const reqUser = req.user ? await User.findById(req.user._id) : null;

    const hasAccess = await checkUserAccess(reqUser, chapter, tier);
    if (hasAccess) return res.json(await resolveChapterPayload(chapter, tier));

    // Return locked response with tier info for UI
    return res.status(403).json(await buildLockedResponse(chapter));
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ message: 'Chapter not found' });
    res.status(500).json({ message: 'Server Error' });
  }
};

// @desc    Get chapter by novel ID and chapter number
// @route   GET /api/chapters/novel/:novelId/chapter/:chapterNumber
// @access  Tiered
const getChapterByNumber = async (req, res) => {
  try {
    const novel = await findNovelByIdOrSlug(req.params.novelId);
    if (!novel) return res.status(404).json({ message: 'Novel not found' });
    const chapterNum = Number(req.params.chapterNumber);

    const chapter = await Chapter.findOne({ novel_id: novel._id, chapter_number: chapterNum });

    if (!chapter) {
      return res.status(404).json({ message: 'Chapter not found' });
    }
    if (chapterNum > (novel.total_chapters || 0)) {
      const count = await Chapter.countDocuments({ novel_id: novel._id });
      await Novel.updateOne({ _id: novel._id }, { $set: { total_chapters: count } }, { timestamps: false }).catch(() => {});
    }

    const isPaid = chapter.tier === 'coin' || chapter.tier === 'paid' || chapter.is_locked === true;
    const tier = isPaid ? 'paid' : 'free';

    if (tier === 'free') return res.json(await resolveChapterPayload(chapter, tier));

    const reqUser = req.user ? await User.findById(req.user._id) : null;

    const hasAccess = await checkUserAccess(reqUser, chapter, tier);
    if (hasAccess) return res.json(await resolveChapterPayload(chapter, tier));

    return res.status(403).json(await buildLockedResponse(chapter));
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ message: 'Chapter not found' });
    res.status(500).json({ message: 'Server Error' });
  }
};

// @desc    Unlock a chapter with coins
// @route   POST /api/chapters/:id/unlock
// @access  Private
const unlockChapter = async (req, res) => {
  try {
    let chapterId = req.params.id;
    if (chapterId.startsWith('dynamic_')) {
      return res.status(404).json({ message: 'Chapter not found' });
    }
    const chapter = await Chapter.findById(chapterId);

    if (!chapter) return res.status(404).json({ message: 'Chapter not found' });

    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ message: 'User not found' });

    const novel = await Novel.findById(chapter.novel_id);
    const tier = getChapterTier(chapter.chapter_number, novel?.total_chapters || 0);

    const hasAccess = await checkUserAccess(user, chapter, tier);
    if (hasAccess) {
      const unlockedPayload = await resolveChapterPayload(chapter, tier);
      return res.json({
        message: 'Chapter unlocked!',
        alreadyUnlocked: true,
        coins: user.coins,
        tier,
        chapter: unlockedPayload
      });
    }

    const price = (typeof chapter.price === 'number' && chapter.price > 0) ? chapter.price : 10;

    if (user.coins < price) {
      return res.status(400).json({ message: 'Insufficient coins', coins: user.coins });
    }

    user.coins -= price;
    user.unlocked_chapters.push(chapter._id);
    await user.save();

    const unlockedPayload = await resolveChapterPayload(chapter, tier);
    res.json({
      message: 'Chapter unlocked!',
      coins: user.coins,
      tier,
      chapter: unlockedPayload
    });
  } catch (error) {
    res.status(500).json({ message: 'Server Error' });
  }
};

// @desc    Add a new chapter
// @route   POST /api/chapters
// @access  Private/Author
const addChapter = async (req, res) => {
  const { novel_id, chapter_number, title, content, is_locked, price } = req.body;

  const novel = await Novel.findById(novel_id);
  if (!novel) return res.status(404).json({ message: 'Novel not found' });

  if (novel.author_id.toString() !== req.user._id.toString()) {
    return res.status(403).json({ message: 'Not authorized to add chapter to this novel' });
  }

  const cleanedContent = content ? cleanChapterContent(content).content : content;
  let r2_key = null;
  if (cleanedContent) {
    try {
      r2_key = await uploadChapterContent(novel_id, chapter_number, cleanedContent);
    } catch (e) {
      console.error('Failed to upload chapter to R2:', e.message);
    }
  }

  const chapter = await Chapter.create({
    novel_id,
    chapter_number,
    title,
    content: r2_key ? null : cleanedContent, // Clear MongoDB storage when offloaded to R2
    r2_key,
    is_locked,
    price
  });

  // Re-calculate total chapters and touch updatedAt
  const total = await Chapter.countDocuments({ novel_id });
  novel.total_chapters = total;
  novel.updatedAt = new Date();
  await novel.save();

  res.status(201).json(chapter);
};

// @desc    Unlock all locked chapters for a novel
// @route   POST /api/chapters/novel/:novelId/unlock-all
// @access  Private
const unlockAllChapters = async (req, res) => {
  try {
    const novel = await findNovelByIdOrSlug(req.params.novelId);
    if (!novel) return res.status(404).json({ message: 'Novel not found' });
    const novelId = novel._id;

    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ message: 'User not found' });

    // Find all paid/locked chapters for this novel
    const paidChapters = await Chapter.find({
      novel_id: novelId,
      $or: [{ tier: 'coin' }, { tier: 'paid' }, { is_locked: true }]
    }).select('_id chapter_number price');

    const unlockedStrSet = new Set((user.unlocked_chapters || []).map(id => id.toString()));
    const remainingToUnlock = paidChapters.filter(ch => !unlockedStrSet.has(ch._id.toString()));

    if (remainingToUnlock.length === 0) {
      return res.status(400).json({ message: 'All chapters for this novel are already unlocked!' });
    }

    const pricePerChapter = 10;
    const totalPrice = remainingToUnlock.length * pricePerChapter;

    if (user.coins < totalPrice) {
      return res.status(400).json({
        message: `Insufficient coins. Need ${totalPrice} coins to unlock all ${remainingToUnlock.length} remaining chapters (you have ${user.coins}).`,
        coins: user.coins,
        requiredCoins: totalPrice,
        needed: totalPrice - user.coins,
        remainingCount: remainingToUnlock.length
      });
    }

    user.coins -= totalPrice;
    for (const ch of remainingToUnlock) {
      user.unlocked_chapters.push(ch._id);
    }
    await user.save();

    res.json({
      message: `Successfully unlocked all ${remainingToUnlock.length} chapters!`,
      coins: user.coins,
      unlockedCount: remainingToUnlock.length,
      unlockedChapters: remainingToUnlock.map(c => c._id)
    });
  } catch (error) {
    console.error('Error unlocking all chapters:', error);
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = {
  getChaptersByNovel,
  getChapterById,
  addChapter,
  getChapterByNumber,
  unlockChapter,
  unlockAllChapters,
  getChapterTier
};
