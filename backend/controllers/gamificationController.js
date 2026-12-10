const User = require('../models/User');

// @desc    Update reading streak and award XP
// @route   POST /api/gamification/read
// @access  Private
const updateReadingStreak = async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) return res.status(401).json({ message: 'User not found' });

  const now = new Date();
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
  user.xp = (user.xp || 0) + 10;

  if (user.xp >= 100 && !(user.badges || []).includes('Novice Reader')) {
    user.badges.push('Novice Reader');
  }

  await user.save();
  res.json({ streak: user.reading_streak, xp: user.xp, badges: user.badges });
};

// @desc    Claim daily reward
// @route   POST /api/gamification/daily-reward
// @access  Private
const claimDailyReward = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    const now = new Date();
    
    // Check if claimed today
    if (user.last_daily_reward) {
      const lastClaim = new Date(user.last_daily_reward);
      if (
        lastClaim.getDate() === now.getDate() &&
        lastClaim.getMonth() === now.getMonth() &&
        lastClaim.getFullYear() === now.getFullYear()
      ) {
        return res.status(400).json({ message: 'Daily reward already claimed today.' });
      }
    }

    user.coins += 5; // Reward amount
    user.last_daily_reward = now;
    await user.save();

    res.json({ message: 'Daily reward claimed! +5 coins.', coins: user.coins });
  } catch (err) {
    res.status(500).json({ message: 'Server Error' });
  }
};

module.exports = { updateReadingStreak, claimDailyReward };
