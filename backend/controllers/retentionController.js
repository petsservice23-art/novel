const mongoose = require('mongoose');
const User = require('../models/User');
const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');
const { getChapterTier } = require('./chapterController');

// Calendar-day streak helper (handles cross-midnight and prevents multiple same-day increments)
const applyCalendarReadingStreak = (user, now = new Date()) => {
  if (!user.reading_streak) {
    user.reading_streak = { current_streak: 0, longest_streak: 0 };
  }
  const lastRead = user.reading_streak.last_read_date ? new Date(user.reading_streak.last_read_date) : null;
  const todayMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  if (!lastRead || isNaN(lastRead.getTime())) {
    user.reading_streak.current_streak = 1;
    user.reading_streak.longest_streak = Math.max(1, user.reading_streak.longest_streak || 0);
  } else {
    const lastMidnight = Date.UTC(lastRead.getUTCFullYear(), lastRead.getUTCMonth(), lastRead.getUTCDate());
    const diffDays = Math.round((todayMidnight - lastMidnight) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) {
      // Same calendar day: ensure at least 1 if previously 0
      user.reading_streak.current_streak = Math.max(1, user.reading_streak.current_streak || 1);
      user.reading_streak.longest_streak = Math.max(user.reading_streak.longest_streak || 0, user.reading_streak.current_streak);
    } else if (diffDays === 1) {
      user.reading_streak.current_streak = (user.reading_streak.current_streak || 0) + 1;
      if (user.reading_streak.current_streak > (user.reading_streak.longest_streak || 0)) {
        user.reading_streak.longest_streak = user.reading_streak.current_streak;
      }
    } else {
      user.reading_streak.current_streak = 1;
      user.reading_streak.longest_streak = Math.max(1, user.reading_streak.longest_streak || 0);
    }
  }
  user.reading_streak.last_read_date = now;
};

// @desc    Claim daily login reward (5 coins)
// @route   POST /api/retention/daily-reward
// @access  Private
const claimDailyReward = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const now = new Date();

    if (user.last_daily_reward) {
      const last = new Date(user.last_daily_reward);
      const sameDay =
        last.getDate() === now.getDate() &&
        last.getMonth() === now.getMonth() &&
        last.getFullYear() === now.getFullYear();
      if (sameDay) {
        return res.status(400).json({ message: 'Daily reward already claimed today!' });
      }
    }

    // Streak bonus: +1 coin per 7-day streak milestone
    let bonusCoins = 0;
    const streak = user.reading_streak?.current_streak || 0;
    if (streak > 0 && streak % 7 === 0) bonusCoins = 5;

    user.coins += 5 + bonusCoins;
    user.last_daily_reward = now;
    await user.save();

    res.json({
      message: bonusCoins > 0 ? `Daily reward! +5 coins + ${bonusCoins} streak bonus!` : 'Daily reward claimed! +5 coins.',
      coins: user.coins,
      bonusCoins
    });
  } catch (err) {
    res.status(500).json({ message: 'Server Error' });
  }
};

// @desc    Get personalized recommendations
// @route   GET /api/retention/recommendations
// @access  Private
const getRecommendations = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate('reading_history.novel_id');

    // Extract genres from reading history
    const genreCounts = {};
    for (const item of user.reading_history) {
      const novel = item.novel_id;
      if (novel && novel.genres) {
        for (const genre of novel.genres) {
          genreCounts[genre] = (genreCounts[genre] || 0) + 1;
        }
      }
    }

    const topGenres = Object.entries(genreCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([genre]) => genre);

    // Exclude novels already in library or history
    const readNovelIds = user.reading_history.map(h => h.novel_id?._id?.toString()).filter(Boolean);
    const libraryIds = user.library.map(id => id.toString());
    const excludeIds = [...new Set([...readNovelIds, ...libraryIds])];

    let recommendations;
    if (topGenres.length > 0) {
      recommendations = await Novel.find({
        genres: { $in: topGenres },
        _id: { $nin: excludeIds },
        status: 'approved'
      }).limit(12).sort({ rating: -1 });
    } else {
      // New user: return top-rated novels
      recommendations = await Novel.find({ status: 'approved' }).limit(12).sort({ rating: -1 });
    }

    res.json({ recommendations, basedOn: topGenres });
  } catch (err) {
    res.status(500).json({ message: 'Server Error' });
  }
};

// @desc    Update reading history when user reads a chapter
// @route   POST /api/retention/track-read
// @access  Private
const trackRead = async (req, res) => {
  try {
    const { novelId: rawNovelId, chapterNumber } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) return res.status(401).json({ message: 'User not found' });

    // Resolve slug OR ObjectId to canonical Novel._id
    let resolvedNovelId = rawNovelId;
    if (rawNovelId) {
      const isObjId = mongoose.Types.ObjectId.isValid(rawNovelId);
      const novel = await Novel.findOne(
        isObjId ? { $or: [{ _id: rawNovelId }, { slug: rawNovelId }] } : { slug: rawNovelId }
      ).select('_id').lean();
      if (novel) resolvedNovelId = novel._id;
    }

    const chNum = Number(chapterNumber) || 1;
    if (resolvedNovelId && mongoose.Types.ObjectId.isValid(resolvedNovelId)) {
      const resolvedStr = resolvedNovelId.toString();
      const existingIdx = (user.reading_history || []).findIndex(
        h => h.novel_id?.toString() === resolvedStr
      );

      if (existingIdx >= 0) {
        user.reading_history[existingIdx].last_chapter_read = chNum;
        user.reading_history[existingIdx].updated_at = new Date();
      } else {
        user.reading_history.push({ novel_id: resolvedNovelId, last_chapter_read: chNum, updated_at: new Date() });
      }
    }

    // Update calendar-day reading streak & XP
    applyCalendarReadingStreak(user, new Date());
    user.xp = (user.xp || 0) + 10;
    if (user.xp >= 100 && !(user.badges || []).includes('Novice Reader')) {
      user.badges.push('Novice Reader');
    }

    await user.save();

    res.json({
      streak: user.reading_streak,
      xp: user.xp,
      badges: user.badges,
      readingHistory: user.reading_history
    });
  } catch (err) {
    console.error('trackRead error:', err);
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { claimDailyReward, getRecommendations, trackRead };
