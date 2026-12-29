const path = require('path');
// Load environment variables from backend/.env first, then root .env
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { connectDB, disconnectDB, getDatabaseStatus } = require('./config/db');
const User = require('./models/User');
const { seedDatabase } = require('./utils/seedData');
const { testGeminiDiagnostic, getActiveModel, getApiKey } = require('./services/geminiService');
const { hasSmsProvider, getConfiguredSmsProvider } = require('./services/otpService');
const { startMonitoringScheduler } = require('./services/monitoringScheduler');

// Route imports
const authRoutes = require('./routes/authRoutes');
const farmerRoutes = require('./routes/farmerRoutes');
const cropRoutes = require('./routes/cropRoutes');
const analysisRoutes = require('./routes/analysisRoutes');
const recommendationRoutes = require('./routes/recommendationRoutes');
const actionPlanRoutes = require('./routes/actionPlanRoutes');
const weatherRoutes = require('./routes/weatherRoutes');
const alertRoutes = require('./routes/alertRoutes');
const feedbackRoutes = require('./routes/feedbackRoutes');
const expertRoutes = require('./routes/expertRoutes');
const adminRoutes = require('./routes/adminRoutes');
const mandiRoutes = require('./routes/mandiRoutes');
const toolsRoutes = require('./routes/toolsRoutes');
const aiRoutes = require('./routes/aiRoutes');
const aiAdviceRoutes = require('./routes/aiAdviceRoutes');
const cropScanRoutes = require('./routes/cropScanRoutes');
const fieldMonitoringRoutes = require('./routes/fieldMonitoringRoutes');
const cropHealthRoutes = require('./routes/cropHealthRoutes');
const appVersionRoutes = require('./routes/appVersionRoutes');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers hardening
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Transparent URL rewrite middleware: prevents any duplicate /api/api/ issues
app.use((req, res, next) => {
  if (req.url.startsWith('/api/api/')) {
    req.url = req.url.replace('/api/api/', '/api/');
  }
  next();
});

// Strict CORS configuration supporting GitHub Pages, Capacitor apps, configured origins, and local dev
const envOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const allowedOrigins = [
  'https://hariomyadav144.github.io',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:3000',
  ...envOrigins,
];

const corsOptions = {
  origin: (origin, callback) => {
    // Allow server-to-server, curl, mobile native clients with no Origin header
    if (!origin) return callback(null, true);

    if (
      allowedOrigins.includes(origin) ||
      origin === 'https://hariomyadav144.github.io' ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:')
    ) {
      return callback(null, true);
    }

    if (process.env.NODE_ENV !== 'production') {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${origin} not allowed by CORS policy`), false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'X-Refresh-Token'],
  credentials: true,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Static uploads directory
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Mount API routes (support both /api/* and root /* to prevent 404 route mismatches)
app.use('/api/ai', aiRoutes);
app.use('/ai', aiRoutes);
app.use('/api/ai-advice', aiAdviceRoutes);
app.use('/ai-advice', aiAdviceRoutes);
app.use('/api/auth', authRoutes);
app.use('/auth', authRoutes);
app.use('/api/farmer', farmerRoutes);
app.use('/farmer', farmerRoutes);
app.use('/api/crops', cropRoutes);
app.use('/crops', cropRoutes);
app.use('/api/analysis', analysisRoutes);
app.use('/analysis', analysisRoutes);
app.use('/api/recommendations', recommendationRoutes);
app.use('/recommendations', recommendationRoutes);
app.use('/api/action-plans', actionPlanRoutes);
app.use('/action-plans', actionPlanRoutes);
app.use('/api/weather', weatherRoutes);
app.use('/weather', weatherRoutes);
app.use('/api/alerts', alertRoutes);
app.use('/alerts', alertRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/feedback', feedbackRoutes);
app.use('/api/expert', expertRoutes);
app.use('/expert', expertRoutes);
app.use('/api/admin', adminRoutes);
app.use('/admin', adminRoutes);
app.use('/api/mandi', mandiRoutes);
app.use('/mandi', mandiRoutes);
app.use('/api/mandi-rates', mandiRoutes);
app.use('/mandi-rates', mandiRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/tools', toolsRoutes);
app.use('/api/crop-scans', cropScanRoutes);
app.use('/crop-scans', cropScanRoutes);
app.use('/api/field-monitoring', fieldMonitoringRoutes);
app.use('/field-monitoring', fieldMonitoringRoutes);
app.use('/api/crop-health', cropHealthRoutes);
app.use('/crop-health', cropHealthRoutes);
app.use('/api/app', appVersionRoutes);
app.use('/app', appVersionRoutes);

// Health check endpoints (supports both /health and /api/health)
const healthHandler = (req, res) => {
  const dbStatus = getDatabaseStatus();
  const mongoConnected = dbStatus.connected;
  const isGeminiConfigured = Boolean(getApiKey());
  const adminConfigured = Boolean(process.env.ADMIN_PHONE && process.env.ADMIN_PASSWORD);
  res.status(200).json({
    status: 'ok',
    success: true,
    mongoConnected,
    databaseReady: mongoConnected,
    databaseState: dbStatus.stateLabel,
    databaseMode: mongoConnected ? 'mongodb' : 'persistent_disk_json',
    uptimeSeconds: Math.floor(process.uptime()),
    adminConfigured,
    smsOtpConfigured: hasSmsProvider(),
    smsProvider: getConfiguredSmsProvider() || 'none',
    geminiConfigured: isGeminiConfigured,
    model: getActiveModel(),
    app: 'FASAL DRISHTI API',
    tagline: 'From Space to Soil',
    environment: process.env.NODE_ENV || 'production',
    timestamp: new Date().toISOString(),
  });
};

app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

// Safe diagnostic endpoint for Gemini connectivity
const geminiDiagnosticHandler = async (req, res) => {
  try {
    const result = await testGeminiDiagnostic();
    const statusCode = result.status === 'ok' ? 200 : (result.geminiConfigured ? 502 : 503);
    res.status(statusCode).json(result);
  } catch (err) {
    res.status(500).json({
      status: 'error',
      geminiConfigured: false,
      message: err.message || 'Diagnostic ping error'
    });
  }
};

app.get('/health/gemini', geminiDiagnosticHandler);
app.get('/api/health/gemini', geminiDiagnosticHandler);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('API Error:', err.stack || err.message);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

const PORT = process.env.PORT || 5000;

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err.stack || err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// Initialize server: load environment -> connect to MongoDB -> verify DB -> start HTTP server
async function startServer() {
  try {
    console.log('[Startup] 1. Initializing MongoDB connection...');
    await connectDB();
    console.log('[Startup] 2. MongoDB connection verified.');
  } catch (error) {
    console.error('[Startup] Failed to connect to MongoDB during startup:', error.message);
    if (process.env.NODE_ENV === 'production' && process.env.MONGODB_URI) {
      console.error('[Startup] Exiting due to database failure in production.');
      process.exit(1);
    }
  }

  const server = app.listen(PORT, '0.0.0.0', async () => {
    console.log(`====================================================`);
    console.log(`🌾 FASAL DRISHTI – AI for Smarter Farming API`);
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📡 Health Check: http://0.0.0.0:${PORT}/health`);
    console.log(`📡 API Health:   http://0.0.0.0:${PORT}/api/health`);
    console.log(`📡 Gemini Ping:  http://0.0.0.0:${PORT}/api/health/gemini`);
    console.log(`🤖 Gemini Status: ${Boolean(getApiKey()) ? 'Configured ✓' : 'Not Set ✕ (Add GEMINI_API_KEY in Render Environment)'}`);
    console.log(`====================================================`);

    const mongoose = require('mongoose');
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      try {
        const count = await User.countDocuments();
        if (count === 0) {
          console.log('[Startup] Empty database detected. Auto-populating initial dataset...');
          await seedDatabase();
        } else {
          // Non-destructive backfill for existing MongoDB users missing normalized phone fields
          const { normalizePhone } = require('./utils/authSecurity');
          const unnormalized = await User.find({ $or: [{ cleanPhone: { $exists: false } }, { cleanPhone: null }] }).limit(500);
          for (const u of unnormalized) {
            const parsed = normalizePhone(u.phone);
            if (parsed.isValid) {
              u.cleanPhone = parsed.cleanPhone;
              u.e164Phone = parsed.e164Phone;
              if (!u.accountStatus) u.accountStatus = 'active';
              await u.save().catch(() => {});
            }
          }
        }
      } catch (seedErr) {
        console.warn('[Startup] Initial seeding check warning:', seedErr.message);
      }
    }

    // Sync env-configured permanent administrator account if ADMIN_PHONE + ADMIN_PASSWORD are provided
    try {
      const { syncConfiguredAdminAccount } = require('./controllers/authController');
      const adminSync = await syncConfiguredAdminAccount();
      if (adminSync.configured) {
        console.log(`[Startup] Configured Admin account verified (synced=${adminSync.synced}).`);
      }
    } catch (adminSyncErr) {
      console.warn('[Startup] Configured admin sync warning:', adminSyncErr.message);
    }
  });

  server.on('error', (err) => {
    console.error('HTTP Server Error:', err.message);
  });

  // Start Autonomous Self-Monitoring Background Scheduler
  startMonitoringScheduler();

  // Graceful Shutdown Handlers
  const gracefulShutdown = async (signal) => {
    console.log(`[Shutdown] Received ${signal}. Closing HTTP server and MongoDB connection...`);
    server.close(async () => {
      try {
        await disconnectDB();
      } catch (err) {
        console.error('[Shutdown] Error closing MongoDB:', err.message);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.once('SIGINT', () => gracefulShutdown('SIGINT'));
  process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));

  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
