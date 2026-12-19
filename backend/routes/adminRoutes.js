const express = require('express');
const multer = require('multer');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');
const adminController = require('../controllers/adminController');
const { uploadChapterContent, deleteR2Object } = require('../utils/r2Service');
const { resequenceNovelChapters, makeChapterSlot, syncChapterTitleNumber } = require('../utils/chapterSequence');
const { cleanChapterContent } = require('../utils/textCleaner');
const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 } // 100MB
});

// Missing Controller Routes
router.get('/stats', adminController.getAdminStats);
router.get('/novels', adminController.getAllNovels);
router.post('/novels', adminController.createNovel);
router.get('/users', adminController.getAllUsers);
router.get('/users/:id', adminController.getUserDetails);
router.put('/users/:id', adminController.updateUser);
router.delete('/users/:id', adminController.deleteUser);
router.put('/novel/:id', adminController.updateNovel);
router.delete('/novel/:id', adminController.deleteNovel);
router.put('/novel/:id/toggle-visibility', adminController.toggleNovelVisibility);
router.post('/import-chapters', adminController.bulkImportChapters);
router.post('/parse-book', upload.single('book'), adminController.parseUploadedBook);
router.post('/save-parsed-book', adminController.saveParsedBook);
router.post('/novel/:id/append-chapters', adminController.appendChapters);

// Route 1: Direct Chapter Content & Metadata Update
router.put('/chapter/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { content, tier, title, chapter_number } = req.body;

    const chapter = await Chapter.findById(id);
    if (!chapter) {
      return res.status(404).json({ message: 'Chapter not found' });
    }

    if (title !== undefined) chapter.title = title;
    if (chapter_number !== undefined) chapter.chapter_number = chapter_number;
    if (content !== undefined) {
      const cleanedContent = cleanChapterContent(content).content;
      const oldR2Key = chapter.r2_key;
      try {
        const r2_key = await uploadChapterContent(chapter.novel_id, chapter.chapter_number, cleanedContent);
        chapter.r2_key = r2_key;
        chapter.content = null; // Stored in R2!
        if (oldR2Key && oldR2Key !== r2_key) {
          deleteR2Object(oldR2Key).catch(() => {});
        }
      } catch (e) {
        console.error('R2 upload failed during chapter edit:', e.message);
        chapter.content = cleanedContent;
      }
    }
    if (tier !== undefined) {
      chapter.tier = tier;
      chapter.is_locked = (tier === 'coin' || tier === 'paid');
      chapter.price = chapter.is_locked ? 10 : 0;
    }
    
    await chapter.save();
    await Novel.findByIdAndUpdate(chapter.novel_id, { updatedAt: new Date() });
    res.json({ message: 'Chapter updated successfully', chapter });
  } catch (error) {
    console.error("Error updating chapter:", error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Route 1.1: Delete an Individual Chapter and resequence subsequent chapters
router.delete('/chapter/:id', async (req, res) => {
  try {
    const { id } = req.params;
    let novelId;
    let chapNum;

    if (id.startsWith('dynamic_')) {
      const parts = id.split('_');
      novelId = parts[1];
      chapNum = Number(parts[2]);
      const existing = await Chapter.findOne({ novel_id: novelId, chapter_number: chapNum });
      if (existing) {
        if (existing.r2_key) {
          await deleteR2Object(existing.r2_key).catch(() => {});
        }
        await Chapter.findByIdAndDelete(existing._id);
      }
    } else {
      const chapter = await Chapter.findById(id);
      if (!chapter) {
        return res.status(404).json({ message: 'Chapter not found' });
      }

      novelId = chapter.novel_id;
      chapNum = chapter.chapter_number;

      // Delete from R2 storage if key exists
      if (chapter.r2_key) {
        try {
          await deleteR2Object(chapter.r2_key);
        } catch (r2Err) {
          console.error(`Failed to delete chapter ${chapNum} from R2:`, r2Err.message);
        }
      }

      // Delete from MongoDB
      await Chapter.findByIdAndDelete(id);
    }

    // Resequence remaining chapters (1..N) so no gaps remain and sync total_chapters
    const { remainingCount, resequencedCount } = await resequenceNovelChapters(novelId, { touchUpdatedAt: true });

    res.json({
      message: `Chapter ${chapNum} deleted${resequencedCount > 0 ? ` and ${resequencedCount} chapters resequenced` : ''}`,
      chapterId: id,
      remainingCount,
      resequencedCount
    });
  } catch (error) {
    console.error("Error deleting chapter:", error);
    res.status(500).json({ message: 'Server error deleting chapter' });
  }
});

// Route 1.2: Bulk Update Chapter Locking Rules for a Novel
router.put('/novel/:id/bulk-lock', async (req, res) => {
  try {
    const { id } = req.params;
    const { freeUntil } = req.body;
    const freeNum = parseInt(freeUntil, 10);
    if (isNaN(freeNum) || freeNum < 0) {
      return res.status(400).json({ message: 'Invalid free chapter count' });
    }

    const Novel = require('../models/Novel');
    const novel = await Novel.findById(id);
    if (!novel) return res.status(404).json({ message: 'Novel not found' });

    // Chapters 1 to freeNum are free
    await Chapter.updateMany(
      { novel_id: id, chapter_number: { $lte: freeNum } },
      { $set: { is_locked: false, tier: 'free', price: 0 } }
    );

    // Chapters greater than freeNum are locked
    await Chapter.updateMany(
      { novel_id: id, chapter_number: { $gt: freeNum } },
      { $set: { is_locked: true, tier: 'coin', price: 10 } }
    );

    res.json({ 
      message: `Updated! Chapters 1 to ${freeNum} are Free. Chapters ${freeNum + 1}+ are Locked with 10 Coins.`,
      freeUntil: freeNum
    });
  } catch (error) {
    console.error("Bulk lock error:", error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Route 1.5: Create a Single New Chapter (supports top, in-between, or last insertion + auto-resequencing)
router.post('/chapter', async (req, res) => {
  try {
    const { novel_id, title, content, chapter_number, tier, syncTitles = true } = req.body;
    const cleanedContent = content !== undefined ? cleanChapterContent(content).content : content;
    const isLocked = tier === 'coin' || tier === 'paid';

    const { insertNum, shiftedCount } = await makeChapterSlot(novel_id, chapter_number, { syncTitles: Boolean(syncTitles) });
    const resolvedTitle = title && title.trim()
      ? (syncTitles ? syncChapterTitleNumber(title, insertNum) : title.trim())
      : `Chapter ${insertNum}`;

    let r2_key = null;
    if (cleanedContent) {
      try {
        r2_key = await uploadChapterContent(novel_id, insertNum, cleanedContent);
      } catch (e) {
        console.error('R2 upload failed during chapter create:', e.message);
      }
    }

    const newChapter = new Chapter({
      novel_id,
      title: resolvedTitle,
      content: r2_key ? null : cleanedContent,
      r2_key,
      chapter_number: insertNum,
      tier: tier || 'free',
      is_locked: isLocked,
      price: isLocked ? 10 : 0
    });
    await newChapter.save();

    const updatedChapters = await Chapter.find({ novel_id })
      .sort({ chapter_number: 1, _id: 1 })
      .select('_id novel_id chapter_number title tier is_locked price')
      .lean();
    const realTotal = updatedChapters.length;

    await Novel.findByIdAndUpdate(novel_id, {
      total_chapters: realTotal,
      updatedAt: new Date()
    });

    res.json({
      message: shiftedCount > 0
        ? `Chapter ${insertNum} inserted and ${shiftedCount} subsequent chapters resequenced`
        : 'Chapter created successfully',
      chapter: newChapter,
      chapters: updatedChapters,
      total_chapters: realTotal,
      shiftedCount
    });
  } catch (error) {
    console.error("Error creating chapter:", error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Route 2: AI Translator using Google Gemini
router.post('/translate', async (req, res) => {
  try {
    const { rawText } = req.body;
    if (!rawText) return res.status(400).json({ message: 'No text provided' });

    // IMPORTANT: Make sure GEMINI_API_KEY is in your backend .env file!
    const apiKey = process.env.GEMINI_API_KEY;
    
    if (!apiKey) {
      return res.status(500).json({ 
        message: 'GEMINI_API_KEY is missing from your .env file. Please add it to use the AI translator.' 
      });
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

    const prompt = `You are an expert webnovel translator. Translate the following Korean or Chinese raw text into fluid, natural, native-sounding English. Maintain the exact formatting, dialogue structure, and tone. Only return the translated text wrapped cleanly in HTML <p> tags per paragraph, without any markdown formatting blocks like \`\`\`html. 
    
Raw Text:
${rawText}`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    res.json({ translatedText: text });
  } catch (error) {
    console.error("AI Translation Error:", error);
    res.status(500).json({ message: 'Translation failed', error: error.toString() });
  }
});

module.exports = router;
