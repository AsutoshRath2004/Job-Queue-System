# Distributed Job Queue System

A production-grade backend system for asynchronous background job processing, built with Node.js, Redis, and MongoDB. Designed to demonstrate real-world distributed systems architecture including producer-consumer patterns, priority queuing, and automatic retry logic with exponential backoff.

---

## Overview

Modern applications often need to run time-consuming tasks — sending emails, resizing images, generating PDFs — without making the user wait. This system solves that problem by decoupling task submission from task execution.

When a client submits a job via the REST API, the system:

1. Accepts the request and responds instantly with a job ID
2. Persists the job to MongoDB with a `pending` status
3. Pushes the job into a Redis priority queue
4. A background worker picks it up, processes it, and updates the status

The client can poll the status endpoint at any time to check progress and retrieve the result. This pattern is used in production systems at companies like Uber, GitHub, and Airbnb for processing millions of background tasks daily.

---

## Tech Stack

| Technology | Role |
|---|---|
| **Node.js + Express** | REST API server — handles job submission and status endpoints |
| **Redis + ioredis** | Job queue — LPUSH/BRPOP for fast producer-consumer messaging |
| **MongoDB + Mongoose** | Persistence — stores job metadata, status, results, and errors |
| **uuid** | Generates globally unique job IDs |
| **dotenv** | Environment variable management |
| **nodemon** | Auto-restart during development |

---

## Features

### Asynchronous Job Processing
Jobs are accepted by the API and processed entirely in the background by a separate worker process. The API responds in milliseconds regardless of how long the actual job takes to complete.

### Three-Tier Priority Queue
Instead of a single queue, the system uses three Redis queues — `job_queue:high`, `job_queue:normal`, and `job_queue:low`. The worker uses Redis's `BRPOP` across all three in priority order, ensuring high-priority jobs are always processed first regardless of submission order.

### Automatic Retry Logic with Backoff
When a job fails, the worker automatically retries it up to three times before marking it as permanently failed. Each retry waits progressively longer — 2 seconds, then 4 seconds, then 6 seconds — reducing pressure on downstream services during transient failures.

### Full Job Lifecycle Tracking
Every job transitions through a clear set of statuses tracked in MongoDB:

```
pending → processing → completed
                    ↘ failed
```

The full history including payload, result, error messages, retry count, and timestamps is queryable at any time via the status endpoint.

### Extensible Handler Architecture
The worker uses an object map to match job types to handler functions. Adding a new job type requires only adding a new key to the handlers object — no changes to routing, queuing, or retry logic.

---

## Architecture

```
Client
  │
  ▼
Express API Server (Producer)
  │  ├── validates request
  │  ├── saves job to MongoDB (status: pending)
  │  └── pushes to Redis queue (LPUSH)
  │
  ▼
Redis Priority Queues
  ├── job_queue:high
  ├── job_queue:normal
  └── job_queue:low
  │
  ▼
Worker Process (Consumer)
  │  ├── blocks on BRPOP (high → normal → low)
  │  ├── updates MongoDB (status: processing)
  │  ├── runs handler function
  │  ├── on success → updates MongoDB (status: completed + result)
  │  └── on failure → retries up to 3x, then (status: failed + error)
  │
  ▼
MongoDB
  └── stores complete job record for polling
```

### Project Structure

```
job-queue-system/
├── src/
│   ├── api/
│   │   └── server.js          # Express API — job submission and status endpoints
│   ├── workers/
│   │   └── worker.js          # Worker process — job execution and retry logic
│   ├── queue/
│   │   └── redisClient.js     # Redis connection, pushJob() and popJob()
│   ├── db/
│   │   └── mongoClient.js     # MongoDB connection via Mongoose
│   └── models/
│       └── job.js             # Job schema — all fields and status enum
├── .env                       # Environment variables (not committed)
├── .env.example               # Example environment file
└── package.json
```

---

## Getting Started

### Prerequisites

Make sure the following are installed on your machine:

- [Node.js](https://nodejs.org/) v18 or higher
- [MongoDB Community Edition](https://www.mongodb.com/try/download/community)
- [Memurai](https://www.memurai.com/) (Windows) or Redis (Linux/macOS)

### Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/job-queue-system.git
cd job-queue-system

# Install dependencies
npm install
```

---

## Environment Variables

Create a `.env` file in the root of the project:

```env
PORT=3000
REDIS_URL=redis://localhost:6379
MONGO_URI=mongodb://localhost:27017/jobqueue
```

---

## Running the System

The system requires three processes running simultaneously — Redis, the API server, and the worker. Open three separate terminal windows.

**Terminal 1 — Start Redis:**
```bash
# Linux / macOS
redis-server

# Windows (Memurai)
# Memurai runs automatically as a Windows service after installation
# Verify it is running with:
memurai-cli ping
```

**Terminal 2 — Start the API server:**
```bash
npm run dev
```

Expected output:
```
API server running on port 3000
MongoDB connected successfully
```

**Terminal 3 — Start the worker:**
```bash
npm run worker
```

Expected output:
```
Worker started. Waiting for jobs...
MongoDB connected successfully
```

---

## API Reference

### Submit a job

```
POST /jobs
```

**Request body:**

| Field | Type | Required | Description |
|---|---|---|---|
| `type` | string | Yes | Job type — must match a registered handler (e.g. `send_email`, `resize_image`) |
| `payload` | object | Yes | Data passed to the handler function |
| `priority` | string | No | `high`, `normal`, or `low` — defaults to `normal` |

**Example request:**
```bash
curl -X POST http://localhost:3000/jobs \
  -H "Content-Type: application/json" \
  -d '{"type": "send_email", "payload": {"to": "user@example.com", "subject": "Hello"}, "priority": "high"}'
```

**Example response:**
```json
{
  "message": "Job submitted successfully",
  "jobId": "849c7030-094c-4469-a07e-b4d65956b9a7",
  "status": "pending",
  "priority": "high"
}
```

---

### Check job status

```
GET /jobs/:jobId
```

**Example response (completed):**
```json
{
  "jobId": "849c7030-094c-4469-a07e-b4d65956b9a7",
  "type": "send_email",
  "priority": "high",
  "status": "completed",
  "retryCount": 0,
  "maxRetries": 3,
  "result": { "message": "Email sent to user@example.com" },
  "error": null,
  "createdAt": "2026-03-25T09:32:06.022Z",
  "updatedAt": "2026-03-25T09:32:08.103Z"
}
```

**Status values:**

| Status | Meaning |
|---|---|
| `pending` | Job is queued in Redis, waiting to be picked up |
| `processing` | Worker has picked up the job and is running the handler |
| `completed` | Handler finished successfully — result is available |
| `failed` | All retry attempts exhausted — error message is stored |

---

### Get all jobs

```
GET /jobs
```

Returns all jobs sorted by creation time descending. Used by monitoring dashboards.

---