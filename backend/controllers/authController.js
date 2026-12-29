const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const User = require('../models/User');
const FarmerProfile = require('../models/FarmerProfile');
const Farm = require('../models/Farm');
const Field = require('../models/Field');
const Crop = require('../models/Crop');
const Alert = require('../models/Alert');
const ActionPlan = require('../models/ActionPlan');
const CropAnalysis = require('../models/CropAnalysis');
const CropScan = require('../models/CropScan');
const CropHealthRecord = require('../models/CropHealthRecord');
const FieldMonitoringObservation = require('../models/FieldMonitoringObservation');
const FieldActionItem = require('../models/FieldActionItem');
const FieldAlert = require('../models/FieldAlert');
const Recommendation = require('../models/Recommendation');
const Feedback = require('../models/Feedback');
const OtpRecord = require('../models/OtpRecord');
const persistentStore = require('../utils/persistentStore');
const otpService = require('../services/otpService');
const {
  normalizePhone,
  getPhoneLookupVariants,
  sanitizeUser,
} = require('../utils/authSecurity');
const { logLoginEvent } = require('../utils/securityLogger');
const {
  isDbConnected,
  getStatelessUserByRole,
  getStatelessDashboardForUser,
} = require('../utils/statelessStore');

const { normalizeToE164, to10DigitPhone } = persistentStore;

const JWT_ACCESS_SECRET = process.env.JWT_SECRET || 'krishi_drishti_secret_key_2026_smart_farming';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'krishi_drishti_refresh_secret_key_2026_persistent';
const ACCESS_TOKEN_EXPIRY = process.env.ACCESS_TOKEN_EXPIRY || '15m';
const REFRESH_TOKEN_EXPIRY_LONG = '365d';
const REFRESH_TOKEN_EXPIRY_SHORT = '30d';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const generateAccessToken = (userId) => {
  return jwt.sign(
    {
      id: String(userId),
      type: 'access',
      jti: crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`,
    },
    JWT_ACCESS_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );
};

const generateToken = generateAccessToken;

const generateRefreshToken = (userId, rememberMe = true) => {
  const expiry = rememberMe ? REFRESH_TOKEN_EXPIRY_LONG : REFRESH_TOKEN_EXPIRY_SHORT;
  const expiryDays = rememberMe ? 365 : 30;
  const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
  const tokenId = `rt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

  const tokenString = jwt.sign(
    { id: String(userId), type: 'refresh', tokenId, rememberMe: Boolean(rememberMe) },
    JWT_REFRESH_SECRET,
    { expiresIn: expiry }
  );

  return { token: tokenString, expiresAt, rememberMe };
};

/**
 * Find a user by phone across MongoDB (if connected) and persistentStore.
 * Returns { user, source } using all normalized phone variants.
 */
async function findUserByPhoneAcrossStores(rawPhone) {
  const parsed = normalizePhone(rawPhone);
  if (!parsed.isValid) return { user: null, parsed };

  const variants = getPhoneLookupVariants(rawPhone);
  let user = null;

  if (isDbConnected()) {
    try {
      user = await User.findOne({
        $or: [
          { cleanPhone: parsed.cleanPhone },
          { phone: { $in: variants } },
          { e164Phone: parsed.e164Phone },
        ],
      });
    } catch (mongoErr) {
      console.warn('[Auth] MongoDB lookup warning:', mongoErr.message);
    }
  }

  if (!user) {
    user = persistentStore.getUserByPhone(parsed.cleanPhone);
  }

  return { user, parsed };
}

/**
 * Verify password strictly using bcrypt (with migration support only for non-admin demo placeholder if hash missing).
 */
async function verifyUserPassword(user, candidatePassword) {
  if (!user || !candidatePassword) return false;
  if (user.password && typeof user.password === 'string' && user.password.startsWith('$2')) {
    return bcrypt.compare(candidatePassword, user.password);
  }
  return false;
}

/**
 * Issue access + refresh tokens, save refresh session cleanly, and load farmer domain data.
 */
async function buildAuthenticatedPayload(user, { rememberMe = true, oldRefreshToken = null } = {}) {
  const userId = (user._id || user.id).toString();
  const accessToken = generateAccessToken(userId);
  const refreshRecord = generateRefreshToken(userId, rememberMe);

  if (oldRefreshToken) {
    persistentStore.revokeRefreshToken(oldRefreshToken);
  }
  persistentStore.updateUserLastLogin(userId);
  persistentStore.saveRefreshToken(userId, refreshRecord.token, refreshRecord.expiresAt, rememberMe);

  if (isDbConnected()) {
    try {
      if (oldRefreshToken) {
        await User.findByIdAndUpdate(userId, { $pull: { refreshTokens: { token: oldRefreshToken } } });
      }
      await User.findByIdAndUpdate(userId, {
        lastLoginAt: new Date(),
        $push: {
          refreshTokens: {
            token: refreshRecord.token,
            expiresAt: refreshRecord.expiresAt,
            rememberMe,
            createdAt: new Date(),
          },
        },
      });
    } catch (_) {}
  }

  let profile = null;
  let farm = null;
  let currentCrop = null;
  let dbFields = [];

  if (isDbConnected()) {
    try {
      profile = await FarmerProfile.findOne({ userId });
      farm = await Farm.findOne({ farmerId: userId });
      currentCrop = await Crop.findOne({ farmerId: userId, isCurrent: true });
      const rawFields = await Field.find({ $or: [{ farmerId: userId }, { user: userId }] }).sort({ createdAt: -1 });
      if (Array.isArray(rawFields) && rawFields.length > 0) {
        dbFields = rawFields.map(f => (f.toObject ? f.toObject() : f));
      }
    } catch (_) {}
  }

  const storeData = persistentStore.getDashboardForUser(userId);
  if (storeData) {
    if (!profile) profile = storeData.profile;
    if (!farm) farm = storeData.farm;
    if (!currentCrop) currentCrop = storeData.currentCrop;
  }

  const diskFields = persistentStore.getFields(userId) || [];
  const mergedFieldsMap = new Map();
  diskFields.forEach(f => {
    const key = (f.id || f._id || '').toString();
    if (key) mergedFieldsMap.set(key, f);
  });
  dbFields.forEach(f => {
    const key = (f.id || f._id || '').toString();
    if (key) mergedFieldsMap.set(key, f);
  });
  const fields = Array.from(mergedFieldsMap.values());
  const hasRealFarm = (fields && fields.length > 0) || (farm && (Number(farm.farmSize) > 0 || farm.points?.length > 0) && farm.farmName);
  const effectiveFarm = (fields && fields.length > 0) ? fields[0] : (hasRealFarm ? farm : null);
  const effectiveCrop = effectiveFarm ? currentCrop : null;

  return {
    accessToken,
    token: accessToken,
    refreshToken: refreshRecord.token,
    user: sanitizeUser(user),
    profile: profile || null,
    farm: effectiveFarm || null,
    currentCrop: effectiveCrop || null,
    fields: fields || [],
  };
}

// @desc Register a new farmer account (role forced to 'farmer' server-side)
// @route POST /api/auth/register
const register = async (req, res) => {
  try {
    const {
      name,
      phone,
      email,
      password,
      state,
      district,
      village,
      farmSize,
      mainCrop,
      soilType,
      irrigationMethod,
      languagePreference,
    } = req.body || {};

    if (!name || !String(name).trim() || !phone || !password) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_FIELDS',
        message: 'Please provide name, mobile number, and password.',
      });
    }

    const parsedPhone = normalizePhone(phone);
    if (!parsedPhone.isValid) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PHONE',
        message: parsedPhone.error || 'Please enter a valid 10-digit mobile number.',
      });
    }
    const { cleanPhone, e164Phone } = parsedPhone;

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        code: 'WEAK_PASSWORD',
        message: 'Password must be at least 6 characters long.',
      });
    }

    // Security: public registration MUST ALWAYS create a farmer account (never admin/expert)
    const assignedRole = 'farmer';
    const normalizedEmail = email ? String(email).trim().toLowerCase() : '';

    // 1. Check duplicates across persistentStore AND MongoDB before creating
    if (persistentStore.getUserByPhone(cleanPhone)) {
      return res.status(409).json({
        success: false,
        code: 'PHONE_EXISTS',
        message: 'This mobile number is already registered. Please login instead.',
      });
    }
    if (normalizedEmail && persistentStore.getUserByEmail(normalizedEmail)) {
      return res.status(409).json({
        success: false,
        code: 'EMAIL_EXISTS',
        message: 'This email is already registered.',
      });
    }

    const variants = getPhoneLookupVariants(cleanPhone);
    if (isDbConnected()) {
      const existingMongo = await User.findOne({
        $or: [
          { cleanPhone },
          { phone: { $in: variants } },
          { e164Phone },
        ],
      });
      if (existingMongo) {
        return res.status(409).json({
          success: false,
          code: 'PHONE_EXISTS',
          message: 'This mobile number is already registered. Please login instead.',
        });
      }
      if (normalizedEmail) {
        const emailExists = await User.findOne({ email: normalizedEmail });
        if (emailExists) {
          return res.status(409).json({
            success: false,
            code: 'EMAIL_EXISTS',
            message: 'This email is already registered.',
          });
        }
      }
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(String(password), salt);
    const effectiveCrop = mainCrop || req.body?.crop || '';

    let mongoUser = null;
    try {
      // 2. Persist in MongoDB when connected (strict error handling, never silently swallow duplicate/write failures)
      if (isDbConnected()) {
        try {
          mongoUser = await User.create({
            name: String(name).trim(),
            phone: cleanPhone,
            cleanPhone,
            e164Phone,
            email: normalizedEmail,
            password: hashedPassword,
            role: assignedRole,
            languagePreference: languagePreference === 'en' ? 'en' : 'hi',
            isOnboarded: !!(state && effectiveCrop),
            accountStatus: 'active',
            isDemo: false,
          });

          const locationString = (village && district)
            ? `${village}, ${district}, ${state || ''}`.replace(/, $/, '')
            : (state || '');

          await FarmerProfile.create({
            userId: mongoUser._id,
            state: state || '',
            district: district || '',
            village: village || '',
            location: locationString,
          });

          if (farmSize && Number(farmSize) > 0 && effectiveCrop) {
            const farm = await Farm.create({
              farmerId: mongoUser._id,
              farmName: req.body?.farmName ? String(req.body.farmName).trim() : `${String(name).trim()}'s Farm`,
              farmSize: Number(farmSize) || 0,
              landUnit: 'Acres',
              soilType: soilType || '',
              irrigationMethod: irrigationMethod || '',
            });

            await Crop.create({
              farmId: farm._id,
              farmerId: mongoUser._id,
              cropName: effectiveCrop,
              variety: 'High Yield Standard',
              cropStage: 'Vegetative Stage',
              healthStatus: 'Good',
              areaAllocated: Number(farmSize) || 0,
              isCurrent: true,
            });
          }

          await Alert.create({
            userId: mongoUser._id,
            title: 'Welcome to Fasal Drishti! 🌱',
            titleHi: 'फ़सल दृष्टि में आपका स्वागत है! 🌱',
            message: 'Your smart farming companion is active. Scan your crop or ask AI advice anytime.',
            messageHi: 'आपका स्मार्ट कृषि साथी सक्रिय है। अपनी फसल की जांच करें या AI सलाह लें।',
            priority: 'low',
            category: 'system',
          });
        } catch (mongoErr) {
          if (mongoUser?._id) {
            await User.deleteOne({ _id: mongoUser._id }).catch(() => {});
          }
          if (mongoErr.code === 11000) {
            return res.status(409).json({
              success: false,
              code: 'PHONE_EXISTS',
              message: 'This mobile number is already registered. Please login instead.',
            });
          }
          throw mongoErr;
        }
      }

      // 3. Persist in persistent disk store using the exact same user ID if Mongo created one
      const storeUser = persistentStore.registerUser({
        _id: mongoUser?._id?.toString(),
        id: mongoUser?._id?.toString(),
        name: String(name).trim(),
        phone: cleanPhone,
        email: normalizedEmail,
        password: hashedPassword,
        role: assignedRole,
        languagePreference: languagePreference === 'en' ? 'en' : 'hi',
        state: state || '',
        district: district || '',
        village: village || '',
        farmSize: farmSize ? Number(farmSize) : 0,
        mainCrop: effectiveCrop,
        soilType: soilType || '',
        irrigationMethod: irrigationMethod || '',
      });

      var user = mongoUser || storeUser;
    } catch (persistErr) {
      if (mongoUser?._id) {
        await User.deleteOne({ _id: mongoUser._id }).catch(() => {});
      }
      throw persistErr;
    }

    // 4. Verify account exists in active database before returning success
    const { user: verifiedUser } = await findUserByPhoneAcrossStores(cleanPhone);
    if (!verifiedUser) {
      return res.status(500).json({
        success: false,
        code: 'PERSISTENCE_VERIFICATION_FAILED',
        message: 'Account could not be verified in database after registration.',
      });
    }

    const rememberMe = req.body?.rememberMe !== false;
    const authPayload = await buildAuthenticatedPayload(user, { rememberMe });

    await logLoginEvent(req, {
      userId: authPayload.user.id,
      userName: authPayload.user.name,
      phone: cleanPhone,
      role: assignedRole,
      eventType: 'register',
      sessionStatus: 'active',
    });

    return res.status(201).json({
      success: true,
      message: 'Account registered and verified successfully.',
      ...authPayload,
    });
  } catch (error) {
    if (error.code === 'PHONE_EXISTS' || error.code === 'EMAIL_EXISTS') {
      return res.status(409).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    console.error('Register error:', error.stack || error.message);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: error.message || 'Registration failed due to a database error. Please try again.',
    });
  }
};

// @desc Login user (verified strictly against persistent database + bcrypt)
// @route POST /api/auth/login
const login = async (req, res) => {
  try {
    const { phone, password } = req.body || {};

    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_CREDENTIALS',
        message: 'Please provide mobile number and password.',
      });
    }

    const parsedPhone = normalizePhone(phone);
    if (!parsedPhone.isValid) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PHONE',
        message: parsedPhone.error || 'Please enter a valid 10-digit mobile number.',
      });
    }

    const { cleanPhone } = parsedPhone;
    const { user } = await findUserByPhoneAcrossStores(cleanPhone);

    if (!user) {
      await logLoginEvent(req, {
        phone: cleanPhone,
        eventType: 'login_failed',
        sessionStatus: 'failed',
        failureReason: 'Account not found',
      });
      return res.status(404).json({
        success: false,
        code: 'ACCOUNT_NOT_FOUND',
        message: 'यह मोबाइल नंबर पंजीकृत नहीं है। कृपया पहले पंजीकरण करें।',
      });
    }

    if (user.accountStatus === 'suspended' || user.accountStatus === 'inactive') {
      await logLoginEvent(req, {
        userId: user._id || user.id,
        userName: user.name,
        phone: cleanPhone,
        role: user.role,
        eventType: 'login_failed',
        sessionStatus: 'blocked',
        failureReason: `Account status is ${user.accountStatus}`,
      });
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'Your account has been suspended. Please contact administrator.',
      });
    }

    const isMatch = await verifyUserPassword(user, String(password));
    if (!isMatch) {
      await logLoginEvent(req, {
        userId: user._id || user.id,
        userName: user.name,
        phone: cleanPhone,
        role: user.role,
        eventType: 'login_failed',
        sessionStatus: 'failed',
        failureReason: 'Invalid password',
      });
      return res.status(401).json({
        success: false,
        code: 'WRONG_PASSWORD',
        message: 'गलत पासवर्ड दर्ज किया गया है।',
      });
    }

    const rememberMe = req.body?.rememberMe !== false;
    const authPayload = await buildAuthenticatedPayload(user, { rememberMe });

    await logLoginEvent(req, {
      userId: authPayload.user.id,
      userName: authPayload.user.name,
      phone: cleanPhone,
      role: authPayload.user.role,
      eventType: 'login_success',
      sessionStatus: 'active',
    });

    return res.status(200).json({
      success: true,
      message: 'सफलतापूर्वक लॉगिन हो गया।',
      ...authPayload,
    });
  } catch (error) {
    console.error('Login error:', error);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Server error while signing in. Please try again.',
    });
  }
};

// Ensure env-configured admin account (ADMIN_PHONE + ADMIN_PASSWORD) exists cleanly without touching farmer accounts
async function syncConfiguredAdminAccount() {
  const rawPhone = process.env.ADMIN_PHONE;
  const rawPassword = process.env.ADMIN_PASSWORD;
  if (!rawPhone || !rawPassword) return { configured: false, synced: false };

  const parsedPhone = normalizePhone(rawPhone);
  if (!parsedPhone.isValid) {
    console.warn('[Auth] ADMIN_PHONE env variable is invalid; expected 10-digit mobile number.');
    return { configured: false, synced: false };
  }

  const { cleanPhone, e164Phone } = parsedPhone;
  const variants = getPhoneLookupVariants(cleanPhone);
  const adminName = process.env.ADMIN_NAME || 'Fasal Drishti Administrator';
  let adminEmail = process.env.ADMIN_EMAIL ? String(process.env.ADMIN_EMAIL).trim().toLowerCase() : '';
  if (adminEmail && persistentStore.getUserByEmail(adminEmail)) {
    const emailOwner = persistentStore.getUserByEmail(adminEmail);
    if ((emailOwner.cleanPhone || to10DigitPhone(emailOwner.phone)) !== cleanPhone) {
      adminEmail = `admin.${cleanPhone}@fasaldrishti.in`;
    }
  }

  let mongoUser = null;
  if (isDbConnected()) {
    mongoUser = await User.findOne({
      $or: [{ cleanPhone }, { phone: { $in: variants } }, { e164Phone }],
    });
    if (mongoUser && mongoUser.role !== 'admin') {
      console.warn('[Auth] ADMIN_PHONE matches an existing non-admin account; skipping elevation.');
      return { configured: true, synced: false, reason: 'ROLE_CONFLICT' };
    }
  }

  const storeUser = persistentStore.getUserByPhone(cleanPhone);
  if (storeUser && storeUser.role !== 'admin') {
    console.warn('[Auth] ADMIN_PHONE matches an existing non-admin store account; skipping elevation.');
    return { configured: true, synced: false, reason: 'ROLE_CONFLICT' };
  }

  const existing = mongoUser || storeUser;
  const passwordStr = String(rawPassword);

  if (!existing) {
    const hashedPassword = await bcrypt.hash(passwordStr, 10);
    if (isDbConnected()) {
      mongoUser = await User.create({
        name: adminName,
        phone: cleanPhone,
        cleanPhone,
        e164Phone,
        email: adminEmail,
        password: hashedPassword,
        role: 'admin',
        isOnboarded: true,
        accountStatus: 'active',
        isDemo: false,
      });
    }
    persistentStore.registerUser({
      _id: mongoUser?._id?.toString(),
      id: mongoUser?._id?.toString(),
      name: adminName,
      phone: cleanPhone,
      email: adminEmail,
      password: hashedPassword,
      role: 'admin',
      allowAdminRole: true,
      isDemo: false,
    });
    return { configured: true, synced: true, created: true };
  }

  // Synchronize configured admin password/status cleanly if changed in env
  const passwordMatches = existing.password && (await bcrypt.compare(passwordStr, existing.password));
  const needsUpdate = !passwordMatches || existing.accountStatus !== 'active' || existing.isDemo;

  if (needsUpdate) {
    const hashedPassword = passwordMatches ? existing.password : await bcrypt.hash(passwordStr, 10);
    if (isDbConnected() && mongoUser) {
      mongoUser.password = hashedPassword;
      mongoUser.accountStatus = 'active';
      mongoUser.isDemo = false;
      mongoUser.cleanPhone = cleanPhone;
      mongoUser.e164Phone = e164Phone;
      await mongoUser.save();
    }
    if (storeUser) {
      persistentStore.updateUser(storeUser._id || storeUser.id, {
        password: hashedPassword,
        accountStatus: 'active',
        isDemo: false,
        cleanPhone,
        e164Phone,
      });
    }
  }

  if (isDbConnected() && !mongoUser && storeUser) {
    mongoUser = await User.create({
      name: storeUser.name || adminName,
      phone: cleanPhone,
      cleanPhone,
      e164Phone,
      email: storeUser.email || adminEmail,
      password: await bcrypt.hash(passwordStr, 10),
      role: 'admin',
      isOnboarded: true,
      accountStatus: 'active',
      isDemo: false,
    });
  } else if (!storeUser && mongoUser) {
    persistentStore.registerUser({
      _id: mongoUser._id.toString(),
      id: mongoUser._id.toString(),
      name: mongoUser.name || adminName,
      phone: cleanPhone,
      email: mongoUser.email || adminEmail,
      password: mongoUser.password,
      role: 'admin',
      allowAdminRole: true,
      isDemo: false,
    });
  }

  return { configured: true, synced: true, created: false };
}

// @desc Dedicated Admin Login endpoint (server-side role verification + audit logging)
// @route POST /api/auth/admin/login
const adminLogin = async (req, res) => {
  try {
    const { phone, password } = req.body || {};
    if (!phone || !password) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_CREDENTIALS',
        message: 'Administrator mobile number and password are required.',
      });
    }

    const parsedPhone = normalizePhone(phone);
    if (!parsedPhone.isValid) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PHONE',
        message: parsedPhone.error || 'Please enter a valid 10-digit administrator mobile number.',
      });
    }
    const { cleanPhone } = parsedPhone;

    await syncConfiguredAdminAccount();
    const envAdminPhone = process.env.ADMIN_PHONE ? normalizePhone(process.env.ADMIN_PHONE).cleanPhone : null;

    const { user } = await findUserByPhoneAcrossStores(cleanPhone);

    // Block legacy demo admin accounts when custom ADMIN_PHONE is configured or in production
    const isConflictingDemoAdmin = Boolean(
      user &&
      user.role === 'admin' &&
      (user.isDemo || cleanPhone === '9876599999') &&
      ((envAdminPhone && cleanPhone !== envAdminPhone) || (IS_PRODUCTION && !envAdminPhone))
    );

    if (!user || user.role !== 'admin' || isConflictingDemoAdmin) {
      await logLoginEvent(req, {
        userId: user ? (user._id || user.id) : null,
        userName: user ? user.name : '',
        phone: cleanPhone,
        role: user ? user.role : 'unknown',
        eventType: 'admin_login_failed',
        sessionStatus: 'blocked',
        failureReason: isConflictingDemoAdmin
          ? 'Conflicting demo admin account disabled in production'
          : (user ? 'Non-admin role attempted admin login' : 'Admin account not found'),
      });
      return res.status(403).json({
        success: false,
        code: 'ADMIN_ACCESS_DENIED',
        message: 'Invalid administrator credentials or insufficient privileges.',
      });
    }

    if (user.accountStatus === 'suspended' || user.accountStatus === 'inactive') {
      await logLoginEvent(req, {
        userId: user._id || user.id,
        userName: user.name,
        phone: cleanPhone,
        role: 'admin',
        eventType: 'admin_login_failed',
        sessionStatus: 'blocked',
        failureReason: `Admin account status is ${user.accountStatus}`,
      });
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'Administrator account is disabled.',
      });
    }

    const isMatch = await verifyUserPassword(user, String(password));
    if (!isMatch) {
      await logLoginEvent(req, {
        userId: user._id || user.id,
        userName: user.name,
        phone: cleanPhone,
        role: 'admin',
        eventType: 'admin_login_failed',
        sessionStatus: 'failed',
        failureReason: 'Invalid admin password',
      });
      return res.status(401).json({
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid administrator credentials.',
      });
    }

    const authPayload = await buildAuthenticatedPayload(user, { rememberMe: false });
    await logLoginEvent(req, {
      userId: authPayload.user.id,
      userName: authPayload.user.name,
      phone: cleanPhone,
      role: 'admin',
      eventType: 'admin_login_success',
      sessionStatus: 'active',
    });

    return res.status(200).json({
      success: true,
      message: 'Administrator authenticated successfully.',
      ...authPayload,
    });
  } catch (error) {
    console.error('Admin login error:', error);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Server error during admin authentication.',
    });
  }
};

// @desc 1-Click Demo Login for farmer/expert testing only (admin demo disabled)
// @route POST /api/auth/demo-login
const demoLogin = async (req, res) => {
  try {
    const requestedRole = String(req.body?.role || 'farmer').toLowerCase();

    if (requestedRole === 'admin') {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_DEMO_DISABLED',
        message: 'Administrator demo login is disabled for security. Use the Admin Login portal with authorized credentials.',
      });
    }

    if (IS_PRODUCTION && process.env.ALLOW_DEMO_LOGIN === 'false') {
      return res.status(403).json({
        success: false,
        code: 'DEMO_DISABLED',
        message: 'Demo login is disabled in production.',
      });
    }

    const role = requestedRole === 'expert' ? 'expert' : 'farmer';
    const targetPhone = role === 'expert' ? '9876500001' : '9876543210';

    let user = null;
    if (isDbConnected()) {
      user = await User.findOne({ $or: [{ cleanPhone: targetPhone }, { phone: targetPhone }] });
      if (!user) {
        const hashedPassword = await bcrypt.hash('password123', 10);
        if (role === 'farmer') {
          user = await User.create({
            name: 'Rameshwar Patil (रामेश्वर पाटिल)',
            phone: '9876543210',
            cleanPhone: '9876543210',
            e164Phone: '+919876543210',
            email: 'rameshwar.farmer@krishidrishti.in',
            password: hashedPassword,
            role: 'farmer',
            isOnboarded: true,
            isDemo: true,
            languagePreference: 'hi',
          });
        } else {
          user = await User.create({
            name: 'Dr. Ananya Sharma (KVK Scientist)',
            phone: '9876500001',
            cleanPhone: '9876500001',
            e164Phone: '+919876500001',
            email: 'dr.ananya@kvk-agri.gov.in',
            password: hashedPassword,
            role: 'expert',
            isOnboarded: true,
            isDemo: true,
            languagePreference: 'en',
          });
        }
      }
    } else {
      user = persistentStore.getUserByPhone(targetPhone) || getStatelessUserByRole(role);
    }

    const authPayload = await buildAuthenticatedPayload(user, { rememberMe: false });
    await logLoginEvent(req, {
      userId: authPayload.user.id,
      userName: authPayload.user.name,
      phone: authPayload.user.phone,
      role: authPayload.user.role,
      eventType: 'login_success',
      sessionStatus: 'active',
    });

    return res.json({
      success: true,
      ...authPayload,
    });
  } catch (error) {
    console.error('Demo login error:', error);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Failed to launch demo session.',
    });
  }
};

// @desc Get current authenticated user
// @route GET /api/auth/me
const getMe = async (req, res) => {
  try {
    const userId = req.user._id || req.user.id;

    if (!isDbConnected()) {
      const data = persistentStore.getDashboardForUser(userId) || getStatelessDashboardForUser(userId);
      return res.json({
        success: true,
        user: req.user,
        profile: data?.profile || null,
        farm: data?.farm || null,
        currentCrop: data?.currentCrop || null,
      });
    }

    let user = null;
    let profile = null;
    let farm = null;
    let currentCrop = null;

    try {
      user = await User.findById(userId).select('-password');
      if (user && user.role === 'farmer') {
        profile = await FarmerProfile.findOne({ userId });
        farm = await Farm.findOne({ farmerId: userId });
        currentCrop = await Crop.findOne({ farmerId: userId, isCurrent: true });
      }
    } catch (dbErr) {
      console.warn('getMe MongoDB warning:', dbErr.message);
    }

    // Resilient fallback to persistentStore if MongoDB record not populated
    if (!profile || !farm) {
      const storeData = persistentStore.getDashboardForUser(userId);
      if (storeData) {
        if (!profile) profile = storeData.profile;
        if (!farm) farm = storeData.farm;
        if (!currentCrop) currentCrop = storeData.currentCrop;
      }
    }

    res.json({
      success: true,
      user: user || req.user,
      profile,
      farm,
      currentCrop,
    });
  } catch (error) {
    console.error('getMe error:', error);
    const storeData = persistentStore.getDashboardForUser(req.user?._id || req.user?.id);
    res.json({
      success: true,
      user: req.user,
      profile: storeData?.profile || null,
      farm: storeData?.farm || null,
      currentCrop: storeData?.currentCrop || null,
    });
  }
};

// @desc Send OTP for password recovery
// @route POST /api/auth/forgot-password/send-otp
const forgotPasswordSendOtp = async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) {
      return res.status(400).json({ success: false, code: 'MISSING_PHONE', message: 'Please provide your registered mobile number.' });
    }

    const parsedPhone = normalizePhone(phone);
    if (!parsedPhone.isValid) {
      return res.status(400).json({ success: false, code: 'INVALID_PHONE', message: parsedPhone.error });
    }
    const { cleanPhone } = parsedPhone;

    // Verify whether account exists in MongoDB or persistent store
    const { user } = await findUserByPhoneAcrossStores(cleanPhone);

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'ACCOUNT_NOT_FOUND',
        message: 'No account found with this mobile number. Please check the number or register.',
      });
    }

    const otpResult = await otpService.sendOtp(cleanPhone, { email: user.email || '' });
    return res.json({
      success: true,
      message: otpResult.message || 'OTP sent successfully to registered mobile number.',
      deliveryChannel: otpResult.deliveryChannel,
      cooldownSeconds: otpResult.cooldownSeconds,
      debugOtp: otpResult.debugOtp,
    });
  } catch (err) {
    if (err.code === 'COOLDOWN_ACTIVE') {
      return res.status(429).json({
        success: false,
        code: 'COOLDOWN_ACTIVE',
        message: err.message,
        remainingSeconds: err.remainingSeconds,
      });
    }
    const statusCode = err.statusCode || 500;
    console.error('sendOtp error:', err.message);
    return res.status(statusCode).json({
      success: false,
      code: err.code || 'SERVER_ERROR',
      message: err.message || 'Failed to send OTP. Please try again.',
    });
  }
};

// @desc Verify OTP for password recovery
// @route POST /api/auth/forgot-password/verify-otp
const forgotPasswordVerifyOtp = async (req, res) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) {
      return res.status(400).json({ success: false, code: 'MISSING_FIELDS', message: 'Please provide phone number and OTP.' });
    }

    const cleanPhone = to10DigitPhone(phone);
    const result = await otpService.verifyOtpAsync(cleanPhone, otp);

    if (!result.success) {
      const status = result.code === 'MAX_ATTEMPTS_EXCEEDED' ? 429 : 400;
      return res.status(status).json(result);
    }

    return res.json({
      success: true,
      code: 'OTP_VERIFIED',
      message: 'OTP verified successfully.',
      resetToken: result.resetToken,
    });
  } catch (err) {
    console.error('verifyOtp error:', err.message);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Verification error.' });
  }
};

// @desc Reset password using verified resetToken
// @route POST /api/auth/forgot-password/reset-password
const forgotPasswordReset = async (req, res) => {
  try {
    const { phone, resetToken, newPassword } = req.body;
    if (!phone || !resetToken || !newPassword) {
      return res.status(400).json({ success: false, code: 'MISSING_FIELDS', message: 'Please provide phone, resetToken, and new password.' });
    }

    const cleanPhone = to10DigitPhone(phone);
    const e164Phone = normalizeToE164(phone);
    const isTokenValid = await otpService.verifyResetTokenAsync(cleanPhone, resetToken);
    if (!isTokenValid) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_RESET_TOKEN',
        message: 'Invalid or expired password reset session. Please request a new OTP.',
      });
    }

    if (String(newPassword).trim().length < 6) {
      return res.status(400).json({
        success: false,
        code: 'WEAK_PASSWORD',
        message: 'Password must be at least 6 characters long.',
      });
    }

    const cleanPassword = String(newPassword).trim();
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(cleanPassword, salt);

    // 1. Update in persistent store using normalized formats
    const updatedStoreUser = persistentStore.updateUserPassword(cleanPhone, hashedPassword) || persistentStore.updateUserPassword(e164Phone, hashedPassword);

    // 2. Update in MongoDB if connected across all phone variants
    let updatedMongoUser = null;
    if (isDbConnected()) {
      try {
        const variants = getPhoneLookupVariants(cleanPhone);
        updatedMongoUser = await User.findOneAndUpdate(
          { $or: [{ cleanPhone }, { phone: { $in: variants } }, { e164Phone }] },
          { password: hashedPassword, cleanPhone, e164Phone, refreshTokens: [], updatedAt: new Date() },
          { new: true }
        );
      } catch (mongoErr) {
        console.warn('MongoDB password update warning:', mongoErr.message);
      }
    }

    if (!updatedStoreUser && !updatedMongoUser) {
      return res.status(404).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' });
    }

    const resolvedId = (updatedMongoUser?._id || updatedStoreUser?._id || updatedStoreUser?.id || '').toString();
    if (resolvedId) {
      persistentStore.revokeAllUserRefreshTokens(resolvedId);
    }

    // Clear OTP state
    await otpService.clearOtpAsync(cleanPhone);
    await logLoginEvent(req, {
      userId: (updatedMongoUser?._id || updatedStoreUser?._id || '').toString() || null,
      phone: cleanPhone,
      role: (updatedMongoUser || updatedStoreUser)?.role || 'farmer',
      eventType: 'password_reset',
      sessionStatus: 'ended',
    });

    return res.json({
      success: true,
      message: 'Password reset successfully. You can now login with your new password.',
    });
  } catch (err) {
    console.error('forgotPasswordReset error:', err.message);
    return res.status(500).json({ success: false, code: 'SERVER_ERROR', message: 'Failed to reset password.' });
  }
};

// @desc Refresh access token using persistent refresh token
// @route POST /api/auth/refresh
const refreshSession = async (req, res) => {
  try {
    let refreshToken = req.body?.refreshToken || req.headers?.['x-refresh-token'];
    if (!refreshToken && req.headers?.authorization && req.headers.authorization.startsWith('Bearer')) {
      refreshToken = req.headers.authorization.split(' ')[1];
    }

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        code: 'REFRESH_TOKEN_REQUIRED',
        message: 'Refresh token is required.'
      });
    }

    // Support instant demo token refresh ONLY in non-production and NEVER for admin
    if (refreshToken.startsWith('krishi_demo_')) {
      if (IS_PRODUCTION || refreshToken.includes('admin')) {
        return res.status(401).json({
          success: false,
          code: 'REFRESH_TOKEN_INVALID',
          message: 'Demo refresh tokens are not allowed here.',
        });
      }
      const role = refreshToken.includes('expert') ? 'expert' : 'farmer';
      const demoUser = sanitizeUser(persistentStore.getUserByRole(role));
      const newAccess = `krishi_demo_jwt_token_${role}_2026`;
      return res.status(200).json({
        success: true,
        accessToken: newAccess,
        token: newAccess,
        refreshToken,
        user: demoUser
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);
    } catch (jwtErr) {
      return res.status(401).json({
        success: false,
        code: 'REFRESH_TOKEN_INVALID',
        message: 'Your session has expired. Please log in again.'
      });
    }

    if (!decoded || decoded.type !== 'refresh' || !decoded.id) {
      return res.status(401).json({
        success: false,
        code: 'REFRESH_TOKEN_INVALID',
        message: 'Invalid refresh token structure.'
      });
    }

    const userId = decoded.id;

    // Verify session in persistentStore or MongoDB
    const diskSession = persistentStore.getRefreshToken(refreshToken);
    let mongoSession = null;

    if (isDbConnected()) {
      try {
        const u = await User.findById(userId);
        if (u && Array.isArray(u.refreshTokens)) {
          mongoSession = u.refreshTokens.find(rt => rt.token === refreshToken && new Date(rt.expiresAt) > new Date());
        }
      } catch (_) {}
    }

    if (!diskSession && !mongoSession) {
      return res.status(401).json({
        success: false,
        code: 'SESSION_REVOKED',
        message: 'Session has been revoked or expired.'
      });
    }

    // Retrieve permanent user
    let user = null;
    if (isDbConnected()) {
      try {
        user = await User.findById(userId).select('-password -refreshTokens');
      } catch (_) {}
    }
    if (!user) {
      user = persistentStore.getUserById(userId);
    }

    if (!user) {
      return res.status(401).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'Account no longer exists.'
      });
    }

    if (user.accountStatus === 'suspended' || user.accountStatus === 'inactive') {
      persistentStore.revokeRefreshToken(refreshToken);
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'Account has been suspended.'
      });
    }

    const rememberMe = Boolean(decoded.rememberMe ?? true);
    const authPayload = await buildAuthenticatedPayload(user, {
      rememberMe,
      oldRefreshToken: refreshToken,
    });

    await logLoginEvent(req, {
      userId: authPayload.user.id,
      userName: authPayload.user.name,
      phone: authPayload.user.phone,
      role: authPayload.user.role,
      eventType: 'refresh',
      sessionStatus: 'refreshed',
    });

    return res.status(200).json({
      success: true,
      ...authPayload,
    });
  } catch (err) {
    console.error('[RefreshSession] Unexpected error:', err);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Failed to refresh authentication session.'
    });
  }
};

// @desc Explicit logout: revokes persistent session but keeps user account and all farm data intact
// @route POST /api/auth/logout
const logoutUser = async (req, res) => {
  try {
    const refreshToken = req.body?.refreshToken || req.headers?.['x-refresh-token'];
    const userId = req.user?._id || req.user?.id;

    if (refreshToken) {
      persistentStore.revokeRefreshToken(refreshToken);
      if (isDbConnected()) {
        try {
          await User.updateMany(
            {},
            { $pull: { refreshTokens: { token: refreshToken } } }
          );
        } catch (_) {}
      }
    } else if (userId) {
      persistentStore.revokeAllUserRefreshTokens(userId);
      if (isDbConnected()) {
        try {
          await User.findByIdAndUpdate(userId, { $set: { refreshTokens: [] } });
        } catch (_) {}
      }
    }

    if (userId || refreshToken) {
      await logLoginEvent(req, {
        userId: userId ? String(userId) : null,
        userName: req.user?.name || '',
        phone: req.user?.phone || '',
        role: req.user?.role || 'unknown',
        eventType: 'logout',
        sessionStatus: 'ended',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Logged out successfully. All user and farm data preserved.'
    });
  } catch (err) {
    console.warn('[LogoutUser] Note:', err.message);
    return res.status(200).json({ success: true, message: 'Logged out.' });
  }
};

/**
 * Shared cascade deletion helper: deletes ONLY the authenticated user's records
 * across MongoDB and persistentStore without ever touching other farmer accounts.
 */
async function performCascadeUserDeletion(req, user) {
  const userId = String(user._id || user.id);
  const cleanPhone = user.cleanPhone || to10DigitPhone(user.phone);

  if (isDbConnected()) {
    const ownerFilter = { $or: [{ farmerId: userId }, { userId }] };
    await Promise.all([
      FarmerProfile.deleteMany({ userId }).catch(() => {}),
      Farm.deleteMany({ farmerId: userId }).catch(() => {}),
      Field.deleteMany({ farmerId: userId }).catch(() => {}),
      Crop.deleteMany({ farmerId: userId }).catch(() => {}),
      CropScan.deleteMany({ farmerId: userId }).catch(() => {}),
      CropHealthRecord.deleteMany({ farmerId: userId }).catch(() => {}),
      FieldMonitoringObservation.deleteMany({ farmerId: userId }).catch(() => {}),
      FieldActionItem.deleteMany({ farmerId: userId }).catch(() => {}),
      FieldAlert.deleteMany({ farmerId: userId }).catch(() => {}),
      ActionPlan.deleteMany({ farmerId: userId }).catch(() => {}),
      CropAnalysis.deleteMany({ farmerId: userId }).catch(() => {}),
      Recommendation.deleteMany({ farmerId: userId }).catch(() => {}),
      Alert.deleteMany(ownerFilter).catch(() => {}),
      Feedback.deleteMany({ userId }).catch(() => {}),
      cleanPhone ? OtpRecord.deleteMany({ phone: cleanPhone }).catch(() => {}) : Promise.resolve(),
      User.findByIdAndDelete(userId).catch(() => {}),
    ]);
  }

  persistentStore.deleteUserAccount(userId, cleanPhone);

  await logLoginEvent(req, {
    userId,
    userName: '',
    phone: cleanPhone ? `***${cleanPhone.slice(-4)}` : '',
    role: user.role || 'farmer',
    eventType: 'account_deleted',
    sessionStatus: 'deleted',
  });
}

// @desc Permanently delete logged-in user's account and all associated farm data
// @route DELETE /api/auth/account
const deleteMyAccount = async (req, res) => {
  try {
    const userId = req.user?._id || req.user?.id;
    const password = req.body?.password;

    if (!userId) {
      return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Authentication required.' });
    }
    if (!password) {
      return res.status(400).json({
        success: false,
        code: 'PASSWORD_REQUIRED',
        message: 'Please enter your account password to confirm permanent account deletion.',
      });
    }

    let userRecord = null;
    if (isDbConnected()) {
      try {
        userRecord = await User.findById(userId);
      } catch (_) {}
    }
    if (!userRecord) {
      userRecord = persistentStore.getUserById(String(userId));
    }
    if (!userRecord) {
      return res.status(404).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' });
    }

    if (userRecord.role === 'admin') {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_PROTECTED',
        message: 'Administrator accounts cannot be self-deleted from the app.',
      });
    }

    const isPasswordValid = await verifyUserPassword(userRecord, String(password));
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_PASSWORD',
        message: 'Incorrect password. Account deletion cancelled.',
      });
    }

    await performCascadeUserDeletion(req, userRecord);

    return res.status(200).json({
      success: true,
      message: 'Your account and all associated farm records have been permanently deleted.',
    });
  } catch (err) {
    console.error('[DeleteMyAccount] Error:', err);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Unable to process account deletion right now.',
    });
  }
};

// @desc Public web account deletion endpoint for users who uninstalled the app
// @route POST /api/auth/account/delete-request
const deleteAccountByCredentials = async (req, res) => {
  try {
    const { phone, password, confirmDeletion } = req.body || {};
    if (!phone || !password || confirmDeletion !== true) {
      return res.status(400).json({
        success: false,
        code: 'MISSING_FIELDS',
        message: 'Please provide registered mobile number, password, and confirmation.',
      });
    }

    const parsedPhone = normalizePhone(phone);
    if (!parsedPhone.isValid) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_PHONE',
        message: 'Please enter a valid 10-digit registered mobile number.',
      });
    }

    const { user } = await findUserByPhoneAcrossStores(parsedPhone.cleanPhone);
    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'ACCOUNT_NOT_FOUND',
        message: 'No account found with this mobile number.',
      });
    }

    if (user.role === 'admin') {
      return res.status(403).json({
        success: false,
        code: 'ADMIN_PROTECTED',
        message: 'Administrator accounts cannot be deleted via web form.',
      });
    }

    const isPasswordValid = await verifyUserPassword(user, String(password));
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_PASSWORD',
        message: 'Incorrect password. Verification failed.',
      });
    }

    await performCascadeUserDeletion(req, user);

    return res.status(200).json({
      success: true,
      message: 'Your Fasal Drishti account and all associated farm data have been permanently deleted.',
    });
  } catch (err) {
    console.error('[DeleteAccountByCredentials] Error:', err);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Unable to delete account right now.',
    });
  }
};

module.exports = {
  register,
  login,
  adminLogin,
  loginFarmer: login,
  sanitizePhone: persistentStore.to10DigitPhone,
  demoLogin,
  getMe,
  refreshSession,
  logoutUser,
  deleteMyAccount,
  deleteAccountByCredentials,
  forgotPasswordSendOtp,
  forgotPasswordVerifyOtp,
  forgotPasswordReset,
  generateAccessToken,
  generateRefreshToken,
  syncConfiguredAdminAccount,
};
