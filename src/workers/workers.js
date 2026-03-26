const connectDB = require('../db/mongoClient');
const Job = require('../models/job');
const { popJob, pushJob } = require('../queue/redisClient');
require('dotenv').config();

const handlers = {
  send_email: async (payload) => {
    console.log(`Sending email to ${payload.to}...`);
    await sleep(2000);
    return { message: `Email sent to ${payload.to}` };
  },

  resize_image: async (payload) => {
    console.log(`Resizing image: ${payload.filename}...`);
    await sleep(3000);
    return { message: `Image ${payload.filename} resized to ${payload.size}` };
  },
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const processJob = async (job) => {
  const { jobId, type, payload, priority } = job; // ← updated

  const jobRecord = await Job.findOne({ jobId });
  if (!jobRecord) {
    console.error(`Job [${jobId}] not found in DB — skipping`);
    return;
  }

  console.log(
    `Processing job [${jobId}] type "${type}" — attempt ${jobRecord.retryCount + 1}/${jobRecord.maxRetries}`
  );

  await Job.findOneAndUpdate({ jobId }, { status: 'processing' });

  try {
    const handler = handlers[type];

    if (!handler) {
      throw new Error(`No handler found for job type: "${type}"`);
    }

    const result = await handler(payload);

    await Job.findOneAndUpdate({ jobId }, {
      status: 'completed',
      result,
      error: null,
    });

    console.log(`Job [${jobId}] completed successfully`);

  } catch (error) {
    console.error(`Job [${jobId}] failed on attempt ${jobRecord.retryCount + 1}: ${error.message}`);

    const newRetryCount = jobRecord.retryCount + 1;

    if (newRetryCount < jobRecord.maxRetries) {
      const delaySeconds = newRetryCount * 2;
      console.log(
        `Retrying job [${jobId}] in ${delaySeconds}s... (${newRetryCount}/${jobRecord.maxRetries} attempts used)`
      );

      await Job.findOneAndUpdate({ jobId }, {
        status: 'pending',
        retryCount: newRetryCount,
        error: error.message,
      });

      await sleep(delaySeconds * 1000);
      await pushJob({ jobId, type, payload }, jobRecord.priority || priority || 'normal'); // ← updated

    } else {
      console.error(`Job [${jobId}] permanently failed after ${newRetryCount} attempts`);

      await Job.findOneAndUpdate({ jobId }, {
        status: 'failed',
        retryCount: newRetryCount,
        error: `Failed after ${newRetryCount} attempts. Last error: ${error.message}`,
      });
    }
  }
};

const startWorker = async () => {
  console.log('Worker started. Waiting for jobs...');
  await connectDB();

  while (true) {
    try {
      const job = await popJob();
      if (job) {
        await processJob(job);
      }
    } catch (error) {
      console.error('Worker error:', error.message);
      await sleep(1000);
    }
  }
};

startWorker();