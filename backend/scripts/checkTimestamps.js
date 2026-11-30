/**
 * checkTimestamps.js - Check current novel timestamps and API sort order
 */
const mongoose = require('mongoose');
require('dotenv').config();

async function run() {
  await mongoose.connect(process.env.MONGO_URI);

  // What the API (sort by createdAt desc) returns as "New Arrivals"
  const newArrivals = await mongoose.connection.db.collection('novels')
    .find({}, { projection: { title: 1, total_chapters: 1, createdAt: 1, updatedAt: 1 } })
    .sort({ createdAt: -1 }).limit(14).toArray();

  console.log('=== NEW ARRIVALS (createdAt desc top 14) ===');
  newArrivals.forEach(n => {
    const created = n.createdAt ? new Date(n.createdAt).toISOString().slice(0, 10) : 'null';
    console.log(`  [${n.total_chapters}ch] "${n.title.slice(0,50)}" → ${created}`);
  });

  // What Recently Updated shows
  const recentlyUpdated = await mongoose.connection.db.collection('novels')
    .find({}, { projection: { title: 1, total_chapters: 1, createdAt: 1, updatedAt: 1 } })
    .sort({ updatedAt: -1 }).limit(14).toArray();

  const now = Date.now();
  console.log('\n=== RECENTLY UPDATED (updatedAt desc top 14) ===');
  recentlyUpdated.forEach(n => {
    const ms = now - new Date(n.updatedAt || 0).getTime();
    const hrs = Math.floor(ms / 3600000);
    const days = Math.floor(ms / 86400000);
    const label = hrs < 24 ? `${hrs}h ago` : `${days}d ago`;
    console.log(`  [${n.total_chapters}ch] "${n.title.slice(0,50)}" → ${label}`);
  });

  // 400+ chapter novels - what their updatedAt looks like
  const highChapters = await mongoose.connection.db.collection('novels')
    .find({ total_chapters: { $gte: 400 } }, { projection: { title: 1, total_chapters: 1, updatedAt: 1 } })
    .sort({ updatedAt: -1 }).limit(10).toArray();

  console.log('\n=== 400+ CHAPTER NOVELS (sorted by updatedAt) ===');
  highChapters.forEach(n => {
    const ms = now - new Date(n.updatedAt || 0).getTime();
    const days = Math.floor(ms / 86400000);
    const hrs = Math.floor(ms / 3600000);
    const label = hrs < 24 ? `${hrs}h ago` : `${days}d ago`;
    console.log(`  [${n.total_chapters}ch] "${n.title.slice(0,50)}" → ${label}`);
  });

  await mongoose.disconnect();
}
run().catch(err => { console.error(err.message); process.exit(1); });
