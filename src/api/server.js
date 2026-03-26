const express = require('express');
const { v4: uuidv4 } = require('uuid');
const connectDB = require('../db/mongoClient');
const Job = require('../models/job');
const { pushJob } = require('../queue/redisClient');

const app = express();
app.use(express.json());
connectDB();

// ── POST /jobs ────────────────────────────────
app.post('/jobs', async (req, res) => {
  try {
    const { type, payload, priority = 'normal' } = req.body;

    if (!type || !payload) {
      return res.status(400).json({ error: 'type and payload are required' });
    }

    // Validate priority value
    if (!['high', 'normal', 'low'].includes(priority)) {
      return res.status(400).json({ error: 'priority must be high, normal, or low' });
    }

    const jobId = uuidv4();

    // Save to MongoDB with priority
    const job = await Job.create({ jobId, type, payload, priority });

    // Push to the correct Redis queue
    await pushJob({ jobId, type, payload }, priority);

    res.status(201).json({
      message: 'Job submitted successfully',
      jobId: job.jobId,
      status: job.status,
      priority: job.priority,
    });

  } catch (error) {
    console.error('Error submitting job:', error.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// ── GET /jobs/:jobId ──────────────────────────
app.get('/jobs/:jobId', async (req, res) => {
  try {
    const job = await Job.findOne({ jobId: req.params.jobId });
    if (!job) return res.status(404).json({ error: 'Job not found' });

    res.json({
      jobId:      job.jobId,
      type:       job.type,
      priority:   job.priority,
      status:     job.status,
      retryCount: job.retryCount,
      maxRetries: job.maxRetries,
      result:     job.result,
      error:      job.error,
      createdAt:  job.createdAt,
      updatedAt:  job.updatedAt,
    });

  } catch (error) {
    console.error('Error fetching job:', error.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`API server running on port ${PORT}`));