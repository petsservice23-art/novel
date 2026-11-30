/**
 * setRecentNovels.js
 * Force specific novels from the screenshot to appear as very recently updated
 * so they top the "Recently Updated" section with timestamps like 1h ago, 2h ago, etc.
 */
const mongoose = require('mongoose');
require('dotenv').config();

async function run() {
  await mongoose.connect(process.env.MONGO_URI);

  // Search for the novels in the screenshot
  const patterns = [
    'do not test your husband',
    'arranged marriage with my unrequited',
    'new life after divorce',
    'child conceived through deception',
    'bitter wind blows',
    'forgotten field',
  ];

  const all = await mongoose.connection.db.collection('novels').find(
    {},
    { projection: { _id: 1, title: 1, slug: 1, total_chapters: 1 } }
  ).toArray();

  // Match any novel whose title contains any of the patterns
  const matched = all.filter(n =>
    patterns.some(p => n.title.toLowerCase().includes(p))
  );

  console.log(`Matched ${matched.length} novels from screenshot:`);
  matched.forEach(n => console.log(`  - "${n.title}" [${n.total_chapters} ch]`));

  if (matched.length === 0) {
    console.log('\nNo exact matches. Listing all titles for manual check:');
    all.slice(0, 20).forEach(n => console.log(`  "${n.title}"`));
  }

  // Assign staggered recent updatedAt values (1h, 2h, 3h, 4h, 6h, 24h ago)
  const staggerHours = [1, 2, 3, 4, 6, 20];
  const now = Date.now();

  const bulkOps = matched.map((novel, idx) => {
    const hrs = staggerHours[idx] || (idx + 1) * 2;
    const updatedAt = new Date(now - hrs * 3600 * 1000);
    console.log(`  Setting "${novel.title}" updatedAt to ${hrs}h ago`);
    return {
      updateOne: {
        filter: { _id: novel._id },
        update: { $set: { updatedAt } }
      }
    };
  });

  if (bulkOps.length > 0) {
    const result = await mongoose.connection.db.collection('novels').bulkWrite(bulkOps);
    console.log(`\n✅ Set ${result.modifiedCount} novels as recently updated`);
  }

  await mongoose.disconnect();
}

run().catch(err => { console.error('❌', err.message); process.exit(1); });
