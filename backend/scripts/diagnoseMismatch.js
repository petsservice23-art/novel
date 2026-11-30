/**
 * diagnoseMismatch.js
 * Shows exactly which novels are in New Arrivals (top 14 by createdAt)
 * but appear deep in Browse (sorted by updatedAt)
 */
const mongoose = require('mongoose');
require('dotenv').config();

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  const now = Date.now();

  const novels = await mongoose.connection.db.collection('novels')
    .find({}, { projection: { _id: 1, title: 1, total_chapters: 1, createdAt: 1, updatedAt: 1 } })
    .toArray();

  // Simulate home page New Arrivals (createdAt desc top 14)
  const byCreated = [...novels].sort((a, b) => new Date(b.createdAt||0) - new Date(a.createdAt||0));
  const newArrivals = byCreated.slice(0, 14);

  // Simulate browse page (updatedAt desc)
  const byUpdated = [...novels].sort((a, b) => new Date(b.updatedAt||0) - new Date(a.updatedAt||0));

  console.log('=== NEW ARRIVALS (home, by createdAt) ===');
  newArrivals.forEach((n, i) => {
    const updMs = now - new Date(n.updatedAt||0).getTime();
    const browsePos = byUpdated.findIndex(x => x._id.toString() === n._id.toString()) + 1;
    const browsePage = Math.ceil(browsePos / 24);
    const updDays = Math.floor(updMs / 86400000);
    const updHrs  = Math.floor(updMs / 3600000);
    const updLabel = updHrs < 1 ? 'just now' : updHrs < 24 ? `${updHrs}h ago` : `${updDays}d ago`;
    const crtLabel = new Date(n.createdAt||0).toISOString().slice(0,10);
    console.log(`  #${i+1} "${n.title.slice(0,45)}" | created:${crtLabel} | updated:${updLabel} | browse pos:#${browsePos} (page ${browsePage})`);
  });

  await mongoose.disconnect();
}
run().catch(e => { console.error(e.message); process.exit(1); });
