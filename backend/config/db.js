const mongoose = require('mongoose');

let isListenersAttached = false;
const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * Configure Mongoose connection event listeners once
 */
function setupConnectionEvents() {
  if (isListenersAttached) return;
  isListenersAttached = true;

  mongoose.connection.on('connecting', () => {
    console.log('[MongoDB] Connecting to database...');
  });

  mongoose.connection.on('connected', () => {
    console.log('[MongoDB] MongoDB connected successfully.');
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] MongoDB disconnected.');
  });

  mongoose.connection.on('reconnected', () => {
    console.log('[MongoDB] MongoDB reconnected successfully.');
  });

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Connection error:', err.message);
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Reliable database connection module using mongoose
 * Supports bounded retries for MongoDB Atlas, safe bufferCommands, and production strictness.
 */
const connectDB = async ({ maxRetries = 3, retryDelayMs = 2000 } = {}) => {
  setupConnectionEvents();

  if (mongoose.connection && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (mongoose.connection && mongoose.connection.readyState === 2) {
    console.log('[MongoDB] Connection already in progress, awaiting...');
    await new Promise((resolve, reject) => {
      mongoose.connection.once('connected', resolve);
      mongoose.connection.once('error', reject);
    });
    return mongoose.connection;
  }

  mongoose.set('bufferCommands', true);

  const rawUri = process.env.MONGODB_URI ? String(process.env.MONGODB_URI).trim() : '';
  const isProduction = process.env.NODE_ENV === 'production';

  if (rawUri) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[MongoDB] Connecting to configured MONGODB_URI (attempt ${attempt}/${maxRetries})...`);
        await mongoose.connect(rawUri, {
          serverSelectionTimeoutMS: 10000,
          socketTimeoutMS: 45000,
          maxPoolSize: 10,
          bufferCommands: true,
        });
        console.log('[MongoDB] MongoDB Atlas connection established.');
        return mongoose.connection;
      } catch (error) {
        lastError = error;
        console.error(`[MongoDB] Attempt ${attempt}/${maxRetries} failed:`, error.message);
        if (attempt < maxRetries) {
          await sleep(retryDelayMs * attempt);
        }
      }
    }

    if (!isProduction) {
      try {
        console.log('[MongoDB] Dev fallback: trying local MongoDB (mongodb://127.0.0.1:27017/fasal_drishti)...');
        await mongoose.connect('mongodb://127.0.0.1:27017/fasal_drishti', {
          serverSelectionTimeoutMS: 2000,
          bufferCommands: true,
        });
        return mongoose.connection;
      } catch (localErr) {
        console.warn('[MongoDB] Local MongoDB unavailable:', localErr.message);
      }
    }

    throw lastError || new Error('Failed to connect to MONGODB_URI');
  }

  if (isProduction) {
    console.warn('[MongoDB] MONGODB_URI is not configured in production environment.');
    return null;
  }

  console.log('[MongoDB] No external MONGODB_URI specified. Checking local dev instance...');
  try {
    await mongoose.connect('mongodb://127.0.0.1:27017/fasal_drishti', {
      serverSelectionTimeoutMS: 2000,
      bufferCommands: true,
    });
    console.log('[MongoDB] Connected to local MongoDB instance.');
    return mongoose.connection;
  } catch (localErr) {
    console.warn('[MongoDB] Local MongoDB not running on 127.0.0.1:27017 (' + localErr.message + ').');
    console.log('[MongoDB] Operating in resilient persistence mode.');
    return null;
  }
};

const getDatabaseStatus = () => {
  const readyState = mongoose.connection ? mongoose.connection.readyState : 0;
  return {
    connected: readyState === 1,
    readyState,
    stateLabel: READY_STATE_LABELS[readyState] || 'disconnected',
  };
};

const disconnectDB = async () => {
  if (mongoose.connection && mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log('[MongoDB] MongoDB disconnected gracefully.');
  }
};

module.exports = { connectDB, disconnectDB, getDatabaseStatus };
