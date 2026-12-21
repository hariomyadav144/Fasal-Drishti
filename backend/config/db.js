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
 * Safely encodes unencoded special characters in the password segment of a MongoDB URI
 * without altering already-valid percent-encoded passwords or logging credentials.
 */
function normalizeMongoUri(rawUri) {
  const trimmed = String(rawUri || '').trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) return { uri: '', info: null, error: 'MONGODB_URI is empty' };

  const protoIdx = trimmed.indexOf('://');
  const lastAt = trimmed.lastIndexOf('@');
  if (protoIdx < 0 || lastAt < 0) {
    return { uri: trimmed, info: null, error: 'Malformed MONGODB_URI: missing scheme or @ separator' };
  }

  const proto = trimmed.slice(0, protoIdx);
  const creds = trimmed.slice(protoIdx + 3, lastAt);
  const rest = trimmed.slice(lastAt + 1);
  const colonIdx = creds.indexOf(':');
  if (colonIdx < 0) {
    return { uri: trimmed, info: null, error: 'Malformed MONGODB_URI: missing username:password separator' };
  }

  const username = creds.slice(0, colonIdx);
  const rawPassword = creds.slice(colonIdx + 1);
  const slashIdx = rest.indexOf('/');
  const host = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
  const pathAndQuery = slashIdx >= 0 ? rest.slice(slashIdx) : '/fasal_drishti?retryWrites=true&w=majority';
  const dbName = pathAndQuery.split('?')[0].replace(/^\/+/, '') || 'fasal_drishti';

  // Encode password only if it contains unencoded reserved URI characters
  let safePassword = rawPassword;
  const hasUnencodedReserved = /[@:/?#[\]!$&'()*+,;= <>"\\]/.test(rawPassword) || /%(?![0-9A-Fa-f]{2})/.test(rawPassword);
  if (hasUnencodedReserved) {
    safePassword = encodeURIComponent(rawPassword);
  }

  const safeUsername = /[@:/?#[\] ]/.test(username) ? encodeURIComponent(username) : username;
  const normalizedUri = `${proto}://${safeUsername}:${safePassword}@${host}${pathAndQuery.startsWith('/') ? pathAndQuery : '/' + pathAndQuery}`;

  return {
    uri: normalizedUri,
    info: { proto, username: safeUsername, host, dbName },
    error: null,
  };
}

function isAuthError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === 8000 ||
    err?.codeName === 'AtlasError' && msg.includes('auth') ||
    msg.includes('bad auth') ||
    msg.includes('authentication failed')
  );
}

/**
 * Reliable MongoDB Atlas connection module with URI validation, bounded retries,
 * zero misleading localhost fallbacks, and zero credential exposure in logs.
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

  const rawEnvUri = process.env.MONGODB_URI ? String(process.env.MONGODB_URI).trim() : '';

  if (rawEnvUri) {
    const parsed = normalizeMongoUri(rawEnvUri);
    if (parsed.error) {
      const formatErr = new Error(parsed.error);
      formatErr.code = 'INVALID_MONGODB_URI';
      console.error('[MongoDB] Configuration error:', parsed.error);
      throw formatErr;
    }

    const { uri, info } = parsed;
    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[MongoDB] Connecting to ${info.host}/${info.dbName} as ${info.username} (attempt ${attempt}/${maxRetries})...`);
        await mongoose.connect(uri, {
          serverSelectionTimeoutMS: 10000,
          socketTimeoutMS: 45000,
          maxPoolSize: 10,
          bufferCommands: true,
        });
        console.log(`[MongoDB] Connected to database '${info.dbName}' on ${info.host}.`);
        return mongoose.connection;
      } catch (error) {
        lastError = error;
        console.error(`[MongoDB] Attempt ${attempt}/${maxRetries} failed:`, error.message);

        // Fail fast on bad credentials instead of retrying or misleading with 127.0.0.1 fallback
        if (isAuthError(error)) {
          console.error(
            `[MongoDB] Atlas authentication failed for user '${info.username}' on '${info.host}'. ` +
            'Verify Database Access password and privileges in MongoDB Atlas (never resets existing data).'
          );
          throw error;
        }

        if (attempt < maxRetries) {
          await sleep(retryDelayMs * attempt);
        }
      }
    }

    throw lastError || new Error('Failed to connect to configured MONGODB_URI');
  }

  // Only attempt local MongoDB if explicitly enabled by developer
  if (process.env.USE_LOCAL_MONGODB === 'true' && process.env.NODE_ENV !== 'production') {
    console.log('[MongoDB] USE_LOCAL_MONGODB=true detected. Connecting to local 127.0.0.1:27017...');
    await mongoose.connect('mongodb://127.0.0.1:27017/fasal_drishti', {
      serverSelectionTimeoutMS: 3000,
      bufferCommands: true,
    });
    return mongoose.connection;
  }

  console.warn('[MongoDB] MONGODB_URI is not set. Operating in persistent_disk_json fallback mode.');
  return null;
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

module.exports = { connectDB, disconnectDB, getDatabaseStatus, normalizeMongoUri };
