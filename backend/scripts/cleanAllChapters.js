/**
 * Bulk cleaner for ALL chapters across MongoDB and Cloudflare R2.
 *
 * Strictly preserves:
 *  - Novel.updatedAt / Novel.createdAt (never modifies Novel documents)
 *  - Chapter metadata (_id, novel_id, chapter_number, title, r2_key, createdAt, updatedAt)
 *  - All real story prose & dialogue
 *
 * Usage:
 *   node scripts/cleanAllChapters.js --dry-run   (inspect what would be removed without writing)
 *   node scripts/cleanAllChapters.js --live      (apply cleanup to MongoDB & Cloudflare R2)
 */
const https = require('https');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const { NodeHttpHandler } = require('@smithy/node-http-handler');
const Chapter = require('../models/Chapter');
const Novel = require('../models/Novel');
const { cleanChapterContent } = require('../utils/textCleaner');

dotenv.config({ path: require('path').join(__dirname, '..', '.env') });

const IS_LIVE = process.argv.includes('--live');
const IS_DRY_RUN = !IS_LIVE;
const CONCURRENCY = parseInt(process.argv.find((a) => a.startsWith('--concurrency='))?.split('=')[1] || '150', 10);

const ACCOUNT_ID = (process.env.R2_ACCOUNT_ID || '').trim();
const ACCESS_KEY_ID = (process.env.R2_ACCESS_KEY_ID || '').trim();
const SECRET_ACCESS_KEY = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
const BUCKET_NAME = (process.env.R2_BUCKET_NAME || 'segye-novels-chapters').trim();

const s3Client = new S3Client({
  region: 'auto',
  endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: ACCESS_KEY_ID,
    secretAccessKey: SECRET_ACCESS_KEY,
  },
  requestHandler: new NodeHttpHandler({
    httpsAgent: new https.Agent({
      keepAlive: true,
      maxSockets: CONCURRENCY + 50,
    }),
    connectionTimeout: 10000,
    socketTimeout: 20000,
  }),
});

async function getR2Raw(key) {
  const cmd = new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key });
  const res = await s3Client.send(cmd);
  const bodyString = await res.Body.transformToString();
  try {
    return { parsed: JSON.parse(bodyString), wasJson: true };
  } catch {
    return { parsed: bodyString, wasJson: false };
  }
}

async function putR2Raw(key, content) {
  const isString = typeof content === 'string';
  const bodyData = isString ? content : JSON.stringify(content);
  const cmd = new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: key,
    Body: bodyData,
    ContentType: isString ? 'text/plain; charset=utf-8' : 'application/json',
  });
  await s3Client.send(cmd);
}

async function runWithRetry(fn, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw lastErr;
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Mode: ${IS_LIVE ? 'LIVE CLEANUP' : 'DRY-RUN AUDIT'} | Concurrency: ${CONCURRENCY}`);

  // Snapshot a few novel updatedAt timestamps before running (for verification)
  const sampleNovelsBefore = await Novel.find({})
    .sort({ updatedAt: -1 })
    .limit(5)
    .select('_id title updatedAt createdAt')
    .lean();

  const totalChapters = await Chapter.countDocuments({});
  console.log(`Total chapters in DB: ${totalChapters}`);

  let scanned = 0;
  let dirtyChapters = 0;
  let cleanedMongo = 0;
  let cleanedR2 = 0;
  let abortedEmpty = 0;
  let errors = 0;

  const removedCounts = new Map();
  const longRemovedSamples = []; // track any removed block > 180 chars to inspect for false positives

  function recordRemoved(items, chMeta) {
    for (const rawItem of items) {
      const item = String(rawItem).trim();
      if (!item) continue;
      const key = item.slice(0, 180);
      removedCounts.set(key, (removedCounts.get(key) || 0) + 1);
      if (item.length > 180 && longRemovedSamples.length < 40) {
        longRemovedSamples.push({ novel: chMeta.novel_id, ch: chMeta.chapter_number, text: item.slice(0, 320) });
      }
    }
  }

  // Phase 1: MongoDB-inline chapters (content not null and not empty)
  const mongoChapters = await Chapter.find({ content: { $nin: [null, ''] } })
    .select('_id novel_id chapter_number content')
    .lean();

  console.log(`\nPhase 1: Scanning ${mongoChapters.length} MongoDB-inline chapters...`);
  for (const ch of mongoChapters) {
    scanned++;
    try {
      const res = cleanChapterContent(ch.content);
      if (res.abortedEmpty) {
        abortedEmpty++;
        continue;
      }
      if (res.changed) {
        dirtyChapters++;
        recordRemoved(res.removed, ch);
        if (IS_LIVE) {
          // Direct collection update bypasses Mongoose timestamps completely
          await Chapter.collection.updateOne(
            { _id: ch._id },
            { $set: { content: res.content } }
          );
          cleanedMongo++;
        }
      }
    } catch (err) {
      errors++;
      if (errors <= 10) console.error(`Mongo error ch ${ch._id}:`, err.message);
    }
  }
  console.log(`Phase 1 complete. Dirty MongoDB chapters: ${dirtyChapters}${IS_LIVE ? `, Updated: ${cleanedMongo}` : ''}`);

  // Phase 2: All Cloudflare R2 chapters streamed from MongoDB
  const r2Chapters = await Chapter.find({ r2_key: { $nin: [null, ''] } })
    .select('_id novel_id chapter_number r2_key')
    .lean();

  console.log(`\nPhase 2: Scanning ${r2Chapters.length} R2 chapters (concurrency=${CONCURRENCY})...`);
  const startTime = Date.now();
  let r2Dirty = 0;

  for (let i = 0; i < r2Chapters.length; i += CONCURRENCY) {
    const batch = r2Chapters.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (ch) => {
        scanned++;
        try {
          const { parsed } = await runWithRetry(() => getR2Raw(ch.r2_key), 3);
          const res = cleanChapterContent(parsed);
          if (res.abortedEmpty) {
            abortedEmpty++;
            return;
          }
          if (res.changed) {
            dirtyChapters++;
            r2Dirty++;
            recordRemoved(res.removed, ch);
            if (IS_LIVE) {
              await runWithRetry(() => putR2Raw(ch.r2_key, res.content), 3);
              cleanedR2++;
            }
          }
        } catch (err) {
          errors++;
          if (errors <= 15) console.error(`R2 error (${ch.r2_key}):`, err.message);
        }
      })
    );

    const processed = Math.min(i + CONCURRENCY, r2Chapters.length);
    if (processed % 6000 === 0 || processed === r2Chapters.length) {
      const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
      const rate = (processed / Math.max(1, (Date.now() - startTime) / 1000)).toFixed(0);
      console.log(
        `  [${processed}/${r2Chapters.length}] ${elapsedSec}s (${rate} ch/s) | Dirty R2: ${r2Dirty}${IS_LIVE ? ` | Written R2: ${cleanedR2}` : ''} | Errors: ${errors}`
      );
    }
  }

  // Verify timelines were untouched
  const sampleNovelsAfter = await Novel.find({ _id: { $in: sampleNovelsBefore.map((n) => n._id) } })
    .select('_id title updatedAt createdAt')
    .lean();

  let timelineMismatch = 0;
  for (const b of sampleNovelsBefore) {
    const a = sampleNovelsAfter.find((x) => String(x._id) === String(b._id));
    if (!a || new Date(a.updatedAt).getTime() !== new Date(b.updatedAt).getTime() || new Date(a.createdAt).getTime() !== new Date(b.createdAt).getTime()) {
      timelineMismatch++;
    }
  }

  console.log('\n================ SUMMARY ================');
  console.log(`Mode:              ${IS_LIVE ? 'LIVE CLEANUP' : 'DRY-RUN AUDIT'}`);
  console.log(`Scanned total:     ${scanned}`);
  console.log(`Dirty chapters:    ${dirtyChapters} (MongoDB: ${dirtyChapters - r2Dirty}, R2: ${r2Dirty})`);
  if (IS_LIVE) {
    console.log(`Updated MongoDB:   ${cleanedMongo}`);
    console.log(`Updated R2:        ${cleanedR2}`);
  }
  console.log(`Aborted (empty):   ${abortedEmpty}`);
  console.log(`Errors:            ${errors}`);
  console.log(`Timeline mismatch: ${timelineMismatch} (out of ${sampleNovelsBefore.length} checked)`);

  const sortedRemoved = [...removedCounts.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`\nUnique removed filler strings: ${sortedRemoved.length}. Top 80:`);
  sortedRemoved.slice(0, 80).forEach(([text, count], idx) => {
    console.log(`${idx + 1}. [${count}x] ${text}`);
  });

  if (longRemovedSamples.length > 0) {
    console.log(`\nSample long removed items (>180 chars, showing up to 25):`);
    longRemovedSamples.slice(0, 25).forEach((s, idx) => {
      console.log(`L${idx + 1}. (Ch ${s.ch}) ${s.text}`);
    });
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
