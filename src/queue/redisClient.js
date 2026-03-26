const Redis = require('ioredis');
require('dotenv').config();

const redisClient = new Redis(process.env.REDIS_URL);
const redisSubscriber = new Redis(process.env.REDIS_URL);

// ── Three queues instead of one ──────────────
const QUEUES = {
  high:   'job_queue:high',
  normal: 'job_queue:normal',
  low:    'job_queue:low',
};

// Worker always checks in this order
const QUEUE_PRIORITY_ORDER = [
  QUEUES.high,
  QUEUES.normal,
  QUEUES.low,
];

// ── Producer ─────────────────────────────────
// priority is 'high', 'normal', or 'low'
const pushJob = async (job, priority = 'normal') => {
  const queueName = QUEUES[priority] || QUEUES.normal;
  const jobString = JSON.stringify(job);
  await redisClient.lpush(queueName, jobString);
  console.log(`Job pushed to [${queueName}]: ${job.jobId}`);
};

// ── Consumer ─────────────────────────────────
// BRPOP across all three queues in priority order
// Redis picks the first queue that has a job
const popJob = async () => {
  const result = await redisSubscriber.brpop(
    ...QUEUE_PRIORITY_ORDER, // checks high → normal → low
    30                        // timeout in seconds
  );

  if (!result) return null;

  // result = [ "queue_name", "job_data" ]
  const queueName = result[0];
  const job = JSON.parse(result[1]);

  console.log(`Job popped from [${queueName}]: ${job.jobId}`);
  return job;
};

module.exports = { pushJob, popJob };