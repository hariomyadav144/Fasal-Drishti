const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { normalizePhone: parsePhone, sanitizeUser } = require('./authSecurity');

// Database storage file path
const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'fasal_drishti_persistent_db.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (err) {
    console.error('[PersistentStore] Error creating data directory:', err.message);
  }
}

/**
 * Normalizes any Indian mobile number into standard E.164 format: +91XXXXXXXXXX
 */
function normalizeToE164(phone) {
  return parsePhone(phone).e164Phone;
}

/**
 * Returns clean 10-digit phone string without country code
 */
function to10DigitPhone(phone) {
  const res = parsePhone(phone);
  return res.isValid ? res.cleanPhone : '';
}

// Backward compatibility alias: returns clean 10-digit phone string
function normalizePhone(phone) {
  return to10DigitPhone(phone);
}


// Default benchmark demo accounts
const DEFAULT_DEMO_USERS = [
  {
    _id: 'usr_farmer_demo_01',
    id: 'usr_farmer_demo_01',
    name: 'Rameshwar Patil (रामेश्वर पाटिल)',
    phone: '9876543210',
    email: 'rameshwar.patil@krishidrishti.in',
    password: '', // demo account accepts demo bypass or password123
    role: 'farmer',
    isOnboarded: true,
    languagePreference: 'hi',
    isDemo: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    _id: 'usr_expert_demo_01',
    id: 'usr_expert_demo_01',
    name: 'Dr. Ananya Sharma (KVK Scientist)',
    phone: '9876500001',
    email: 'dr.ananya@kvk-agri.gov.in',
    password: '',
    role: 'expert',
    isOnboarded: true,
    languagePreference: 'en',
    isDemo: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    _id: 'usr_admin_demo_01',
    id: 'usr_admin_demo_01',
    name: 'Fasal Drishti Admin Officer',
    phone: '9876599999',
    email: 'admin@fasaldrishti.in',
    password: '',
    role: 'admin',
    isOnboarded: true,
    languagePreference: 'en',
    isDemo: true,
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

const DEFAULT_DEMO_PROFILE = {
  userId: 'usr_farmer_demo_01',
  state: 'Uttar Pradesh',
  district: 'Gorakhpur',
  village: 'Sahajanwa',
  pincode: '273209',
  location: 'Sahajanwa, Gorakhpur, Uttar Pradesh, India',
  experienceYears: 12
};

const DEFAULT_DEMO_FARM = {
  _id: 'farm_demo_01',
  farmerId: 'usr_farmer_demo_01',
  farmName: 'Kipm paddy',
  name: 'Kipm paddy',
  farmSize: 3.85,
  totalArea: 3.85,
  landUnit: 'Acres',
  soilType: 'Alluvial Loam / बलुई दोमट मिट्टी',
  irrigationMethod: 'Tube Well & Canal',
  soilPh: 6.9,
  organicMatter: 'Medium (0.75%)',
  crop: 'Paddy',
  cropVariety: 'Pusa Basmati 1509',
  cropStage: 'Tillering Stage',
  location: 'Sahajanwa, Gorakhpur, Uttar Pradesh, India'
};

const DEFAULT_DEMO_CROPS = [
  {
    _id: 'crop_demo_01',
    farmId: 'farm_demo_01',
    farmerId: 'usr_farmer_demo_01',
    cropName: 'Paddy',
    variety: 'Pusa Basmati 1509',
    cropStage: 'Tillering Stage',
    plantingDate: new Date(Date.now() - 38 * 24 * 60 * 60 * 1000).toISOString(),
    healthStatus: 'Good',
    healthScore: 90,
    areaAllocated: 3.85,
    isCurrent: true
  }
];

const DEFAULT_KIPM_PADDY_FIELD = {
  _id: 'field_kipm_paddy_01',
  id: 'field_kipm_paddy_01',
  farmerId: 'usr_farmer_demo_01',
  fieldName: 'Kipm paddy',
  name: 'Kipm paddy',
  farmerName: 'Farmer Rameshwar (KIPM Campus Block)',
  points: [
    { lat: 26.76920, lng: 83.22950 },
    { lat: 26.76950, lng: 83.23120 },
    { lat: 26.76780, lng: 83.23160 },
    { lat: 26.76740, lng: 83.22980 }
  ],
  boundary: [
    { lat: 26.76920, lng: 83.22950 },
    { lat: 26.76950, lng: 83.23120 },
    { lat: 26.76780, lng: 83.23160 },
    { lat: 26.76740, lng: 83.22980 }
  ],
  cornersCount: 4,
  areaAcres: 3.85,
  areaHectares: 1.56,
  areaSqMeters: 15580,
  formattedAcres: '3.85 acres',
  formattedHectares: '1.56 hectares',
  perimeterMeters: 685,
  formattedPerimeter: '685 meters',
  center: { lat: 26.76830, lng: 83.23030 },
  latitude: 26.76830,
  longitude: 83.23030,
  location: 'Sahajanwa, Gorakhpur, Uttar Pradesh, India',
  village: 'Sahajanwa',
  district: 'Gorakhpur',
  state: 'Uttar Pradesh',
  crop: 'Paddy',
  cropVariety: 'Pusa Basmati 1509',
  cropStage: 'Tillering Stage',
  season: 'Kharif',
  soilType: 'Alluvial Loam / बलुई दोमट मिट्टी',
  irrigationMethod: 'Tube Well & Canal',
  notes: 'KIPM Technical Campus GIDA Gorakhpur Paddy Block - High Yield Basmati Block',
  gpsStatus: 'GPS Connected & Verified',
  gpsAccuracy: 6,
  createdAt: '2026-10-02T10:00:00.000Z',
  updatedAt: new Date().toISOString()
};

let dbState = {
  users: [...DEFAULT_DEMO_USERS],
  profiles: { 'usr_farmer_demo_01': { ...DEFAULT_DEMO_PROFILE } },
  farms: { 'usr_farmer_demo_01': { ...DEFAULT_DEMO_FARM } },
  crops: { 'usr_farmer_demo_01': [...DEFAULT_DEMO_CROPS] },
  fields: { 'usr_farmer_demo_01': [{ ...DEFAULT_KIPM_PADDY_FIELD }] },
  actionPlans: [],
  alerts: [],
  cropScans: [],
  refreshTokens: [],
  passwordResetOtps: {},
  loginActivities: [],
  adminAuditLogs: [],
};

/**
 * Non-destructive normalization migration for existing users on load.
 * Preserves all IDs, passwords, fields, crops, and timestamps while unifying phone format.
 */
function migrateExistingUsersInPlace() {
  let mutated = false;
  dbState.users = (dbState.users || []).map((u) => {
    if (!u) return u;
    const copy = { ...u };
    const { isValid, cleanPhone, e164Phone } = parsePhone(copy.cleanPhone || copy.phone);
    if (isValid) {
      if (copy.phone !== cleanPhone) {
        copy.phone = cleanPhone;
        mutated = true;
      }
      if (copy.cleanPhone !== cleanPhone) {
        copy.cleanPhone = cleanPhone;
        mutated = true;
      }
      if (copy.e164Phone !== e164Phone) {
        copy.e164Phone = e164Phone;
        mutated = true;
      }
    }
    if (!copy.accountStatus) {
      copy.accountStatus = 'active';
      mutated = true;
    }
    if (typeof copy.isDemo !== 'boolean') {
      copy.isDemo = String(copy._id || copy.id || '').includes('_demo_');
      mutated = true;
    }
    if (copy.isDemo && !copy.password) {
      // Non-admin demo accounts use standard demo password; demo admin only seeded in non-production without ADMIN_PHONE
      const demoDefaultPwd = copy.role === 'admin'
        ? (process.env.ADMIN_BOOTSTRAP_PASSWORD || 'FasalAdmin@2026!')
        : 'password123';
      copy.password = bcrypt.hashSync(demoDefaultPwd, 10);
      mutated = true;
    }
    return copy;
  });
  return mutated;
}

/**
 * Load database atomically from disk
 */
function loadDatabase() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users)) {
        dbState = {
          users: parsed.users || [],
          profiles: parsed.profiles || {},
          farms: parsed.farms || {},
          crops: parsed.crops || {},
          fields: parsed.fields || {},
          actionPlans: parsed.actionPlans || [],
          alerts: parsed.alerts || [],
          cropScans: parsed.cropScans || [],
          refreshTokens: parsed.refreshTokens || [],
          passwordResetOtps: parsed.passwordResetOtps || {},
          loginActivities: parsed.loginActivities || [],
          adminAuditLogs: parsed.adminAuditLogs || [],
        };
        // Ensure default demo farmer/expert users exist if missing; omit demo admin in production or when ADMIN_PHONE is configured
        const omitDemoAdmin = process.env.NODE_ENV === 'production' || Boolean(process.env.ADMIN_PHONE);
        DEFAULT_DEMO_USERS.forEach(demo => {
          if (demo.role === 'admin' && omitDemoAdmin) return;
          if (!dbState.users.some(u => (u.cleanPhone || to10DigitPhone(u.phone)) === demo.phone)) {
            dbState.users.unshift({ ...demo });
          }
        });
        const migrated = migrateExistingUsersInPlace();
        if (!dbState.profiles['usr_farmer_demo_01']) {
          dbState.profiles['usr_farmer_demo_01'] = { ...DEFAULT_DEMO_PROFILE };
        }
        if (!dbState.farms['usr_farmer_demo_01']) {
          dbState.farms['usr_farmer_demo_01'] = { ...DEFAULT_DEMO_FARM };
        }
        if (!dbState.crops['usr_farmer_demo_01'] || dbState.crops['usr_farmer_demo_01'].length === 0) {
          dbState.crops['usr_farmer_demo_01'] = [...DEFAULT_DEMO_CROPS];
        }
        if (!dbState.fields['usr_farmer_demo_01'] || dbState.fields['usr_farmer_demo_01'].length === 0) {
          dbState.fields['usr_farmer_demo_01'] = [{ ...DEFAULT_KIPM_PADDY_FIELD }];
        } else if (!dbState.fields['usr_farmer_demo_01'].some(f => f.id === 'field_kipm_paddy_01' || f.fieldName?.toLowerCase().includes('kipm'))) {
          dbState.fields['usr_farmer_demo_01'].unshift({ ...DEFAULT_KIPM_PADDY_FIELD });
        }
        if (migrated) {
          persistDatabase();
        }
        console.log(`[PersistentStore] Successfully loaded persistent database. Total users: ${dbState.users.length}`);
        return;
      }
    }
  } catch (err) {
    console.error('[PersistentStore] Error loading DB from disk, initializing fresh:', err.message);
  }

  migrateExistingUsersInPlace();
  // Initialize file if not found
  persistDatabase();
}

/**
 * Persist database to disk using atomic temporary file write and rename
 */
function persistDatabase() {
  try {
    const tmpFile = `${DB_FILE}.tmp.${Date.now()}`;
    fs.writeFileSync(tmpFile, JSON.stringify(dbState, null, 2), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch (err) {
    console.error('[PersistentStore] Error persisting database to disk:', err.message);
    try {
      // Direct fallback
      fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), 'utf8');
    } catch (directErr) {
      console.error('[PersistentStore] Direct write error:', directErr.message);
    }
  }
}

// Initial load
loadDatabase();

const persistentStore = {
  normalizePhone,
  normalizeToE164,
  to10DigitPhone,

  // Reload from disk (useful for testing or multi-process sync)

  reload: loadDatabase,

  // Force sync to disk
  save: persistDatabase,

  // User queries
  getAllUsers({ includeFieldsCount = false } = {}) {
    return dbState.users.map(u => {
      const uid = (u._id || u.id || '').toString();
      const extra = includeFieldsCount ? { fieldsCount: (dbState.fields[uid] || []).length } : {};
      return sanitizeUser(u, extra);
    });
  },

  getUserById(id) {
    if (!id) return null;
    const user = dbState.users.find(u => u._id === id || u.id === id);
    if (user) return { ...user };
    if (typeof id === 'string') {
      if (id === 'usr_farmer_demo_01' || id.includes('farmer_demo')) return { ...dbState.users.find(u => u.phone === '9876543210') };
      if (id === 'usr_expert_demo_01' || id.includes('expert_demo')) return { ...dbState.users.find(u => u.phone === '9876500001') };
      if (id === 'usr_admin_demo_01' || id.includes('admin_demo')) return { ...dbState.users.find(u => u.phone === '9876599999') };
    }
    return null;
  },

  getUserByPhone(phone) {
    if (!phone) return null;
    const parsed = parsePhone(phone);
    if (!parsed.isValid) return null;

    const user = dbState.users.find(u => {
      if (!u || (!u.phone && !u.cleanPhone)) return false;
      const uParsed = parsePhone(u.cleanPhone || u.phone);
      return uParsed.cleanPhone === parsed.cleanPhone;
    });
    return user ? { ...user } : null;
  },

  getUserByEmail(email) {
    if (!email) return null;
    const clean = String(email).trim().toLowerCase();
    const user = dbState.users.find(u => u.email && u.email.toLowerCase() === clean);
    return user ? { ...user } : null;
  },

  getUserByRole(role = 'farmer') {
    const normalized = String(role || 'farmer').toLowerCase();
    const user = dbState.users.find(u => u.role === normalized && u.isDemo !== false) || dbState.users[0];
    return { ...user };
  },

  /**
   * Register a new user permanently
   */
  registerUser(userData) {
    const parsedPhone = parsePhone(userData.phone);
    if (!parsedPhone.isValid) {
      const err = new Error(parsedPhone.error || 'Please enter a valid 10-digit mobile number.');
      err.code = 'INVALID_PHONE';
      throw err;
    }
    const cleanPhone = parsedPhone.cleanPhone;

    const existingUser = this.getUserByPhone(cleanPhone);
    if (existingUser) {
      const err = new Error('This mobile number is already registered. Please login instead.');
      err.code = 'PHONE_EXISTS';
      throw err;
    }

    if (userData.email && userData.email.trim()) {
      const existingEmail = this.getUserByEmail(userData.email);
      if (existingEmail) {
        const err = new Error('This email is already registered.');
        err.code = 'EMAIL_EXISTS';
        throw err;
      }
    }

    const newId = userData._id || userData.id || `usr_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const effectiveCrop = userData.mainCrop || userData.crop || '';
    const e164Phone = parsedPhone.e164Phone;

    const newUser = {
      _id: newId,
      id: newId,
      name: (userData.name || '').trim(),
      phone: cleanPhone,
      cleanPhone: cleanPhone,
      e164Phone: e164Phone,
      email: userData.email ? userData.email.trim().toLowerCase() : '',
      password: userData.password,
      role: userData.role === 'admin' && userData.allowAdminRole ? 'admin' : (userData.role === 'expert' && userData.allowExpertRole ? 'expert' : 'farmer'),
      isOnboarded: !!(userData.state && effectiveCrop),
      languagePreference: userData.languagePreference || 'hi',
      accountStatus: 'active',
      isDemo: Boolean(userData.isDemo),
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    dbState.users.push(newUser);


    if (newUser.role === 'farmer') {
      const locationString = (userData.village && userData.district)
        ? `${userData.village}, ${userData.district}, ${userData.state || ''}`.replace(/, $/, '')
        : (userData.state || '');

      dbState.profiles[newId] = {
        userId: newId,
        state: userData.state || '',
        district: userData.district || '',
        village: userData.village || '',
        location: locationString,
        experienceYears: 0,
      };

      const hasFarmInfo = !!(userData.farmName || userData.farmSize || effectiveCrop);
      if (hasFarmInfo) {
        dbState.farms[newId] = {
          _id: `farm_${newId}`,
          farmerId: newId,
          farmName: userData.farmName ? userData.farmName.trim() : (userData.farmSize ? `${userData.name.trim()}'s Farm` : ''),
          farmSize: Number(userData.farmSize) || 0,
          landUnit: userData.landUnit || 'Acres',
          soilType: userData.soilType || '',
          irrigationMethod: userData.irrigationMethod || '',
        };

        if (effectiveCrop) {
          dbState.crops[newId] = [
            {
              _id: `crop_${newId}_01`,
              farmId: `farm_${newId}`,
              farmerId: newId,
              cropName: effectiveCrop,
              variety: 'Standard Variety',
              cropStage: 'Vegetative Stage',
              healthStatus: 'Calculating',
              healthScore: null,
              areaAllocated: Number(userData.farmSize) || 0,
              isCurrent: true,
              createdAt: new Date().toISOString(),
            }
          ];
        } else {
          dbState.crops[newId] = [];
        }
      } else {
        delete dbState.farms[newId];
        dbState.crops[newId] = [];
      }
      dbState.fields[newId] = [];

      // Welcome Alert
      dbState.alerts.unshift({
        _id: `alert_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        userId: newId,
        title: 'Welcome to Fasal Drishti! 🌱',
        titleHi: 'फ़सल दृष्टि में आपका स्वागत है! 🌱',
        message: 'Your smart farming companion is active. Scan your crop or ask AI advice anytime.',
        messageHi: 'आपका स्मार्ट कृषि साथी सक्रिय है। अपनी फसल की जांच करें या AI सलाह लें।',
        priority: 'low',
        category: 'system',
        isRead: false,
        createdAt: new Date().toISOString(),
      });
    }

    persistDatabase();
    return { ...newUser };
  },

  updateUser(id, updates = {}) {
    if (!id) return null;
    const user = dbState.users.find(u => u._id === id || u.id === id);
    if (user) {
      Object.assign(user, updates, { updatedAt: new Date().toISOString() });
      persistDatabase();
      return { ...user };
    }
    return null;
  },

  // Farmer Profiles
  getProfile(userId) {
    if (!userId) return null;
    return dbState.profiles[userId] ? { ...dbState.profiles[userId] } : null;
  },

  saveProfile(userId, profileData) {
    if (!userId) return null;
    const current = dbState.profiles[userId] || { userId };
    const updated = {
      ...current,
      ...profileData,
      userId,
      updatedAt: new Date().toISOString(),
    };
    dbState.profiles[userId] = updated;
    persistDatabase();
    return { ...updated };
  },

  // Farms
  getFarm(farmerId) {
    if (!farmerId) return null;
    return dbState.farms[farmerId] ? { ...dbState.farms[farmerId] } : null;
  },

  saveFarm(farmerId, farmData) {
    if (!farmerId) return null;
    const current = dbState.farms[farmerId] || { farmerId, _id: `farm_${farmerId}` };
    const updated = {
      ...current,
      ...farmData,
      farmerId,
      updatedAt: new Date().toISOString(),
    };
    dbState.farms[farmerId] = updated;
    persistDatabase();
    return { ...updated };
  },

  // -------------------------------------------------------------
  // FIELDS & GPS BOUNDARY MAPPINGS (PERMANENT MULTI-FARM STORAGE)
  // -------------------------------------------------------------
  getFields(farmerId) {
    if (!farmerId) return [];
    if (!dbState.fields) dbState.fields = {};
    let userFields = dbState.fields[farmerId] || [];
    
    // Always guarantee KIPM Paddy Farm is preserved for demo persona (usr_farmer_demo_01)
    if (farmerId === 'usr_farmer_demo_01') {
      if (!userFields.some(f => f.id === 'field_kipm_paddy_01' || f.fieldName?.toLowerCase().includes('kipm') || f.name?.toLowerCase().includes('kipm'))) {
        userFields = [{ ...DEFAULT_KIPM_PADDY_FIELD, farmerId: 'usr_farmer_demo_01' }, ...userFields];
        dbState.fields[farmerId] = userFields;
        persistDatabase();
      }
    }
    return userFields.map(f => ({ ...f }));
  },

  getFieldById(farmerId, fieldId) {
    if (!fieldId || !farmerId) return null;
    const fields = this.getFields(farmerId);
    return fields.find(f => f.id === fieldId || f._id === fieldId) || null;
  },

  saveField(farmerId, fieldData) {
    if (!farmerId) throw new Error('farmerId is required to save field');
    if (!dbState.fields) dbState.fields = {};
    if (!dbState.fields[farmerId]) {
      dbState.fields[farmerId] = [];
    }

    const fieldId = fieldData.id || fieldData._id || fieldData.field_id || `field_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const points = fieldData.boundary || fieldData.points || [];

    const computedCenter = fieldData.center || (points.length > 0
      ? {
          lat: Number((points.reduce((s, p) => s + Number(p.lat || 0), 0) / points.length).toFixed(6)),
          lng: Number((points.reduce((s, p) => s + Number(p.lng || 0), 0) / points.length).toFixed(6)),
        }
      : null);

    const fieldRecord = {
      ...fieldData,
      _id: fieldId,
      id: fieldId,
      farmerId,
      fieldName: fieldData.fieldName || fieldData.name || 'Primary Farm',
      name: fieldData.name || fieldData.fieldName || 'Primary Farm',
      farmerName: fieldData.farmerName || '',
      points,
      boundary: points,
      cornersCount: points.length,
      areaAcres: Number(fieldData.areaAcres) || 0,
      areaHectares: Number(fieldData.areaHectares) || 0,
      areaSqMeters: Number(fieldData.areaSqMeters) || 0,
      formattedAcres: fieldData.formattedAcres || `${Number(fieldData.areaAcres || 0).toFixed(2)} acres`,
      formattedHectares: fieldData.formattedHectares || `${Number(fieldData.areaHectares || 0).toFixed(2)} hectares`,
      perimeterMeters: Number(fieldData.perimeterMeters) || 0,
      formattedPerimeter: fieldData.formattedPerimeter || '',
      center: computedCenter,
      latitude: fieldData.latitude || computedCenter?.lat || null,
      longitude: fieldData.longitude || computedCenter?.lng || null,
      crop: fieldData.crop !== undefined && fieldData.crop !== null ? String(fieldData.crop).trim() : '',
      cropVariety: fieldData.cropVariety !== undefined && fieldData.cropVariety !== null ? String(fieldData.cropVariety).trim() : '',
      season: fieldData.season !== undefined && fieldData.season !== null ? String(fieldData.season).trim() : '',
      soilType: fieldData.soilType !== undefined && fieldData.soilType !== null ? String(fieldData.soilType).trim() : '',
      irrigationMethod: fieldData.irrigationMethod !== undefined && fieldData.irrigationMethod !== null ? String(fieldData.irrigationMethod).trim() : '',
      cropStage: fieldData.cropStage !== undefined && fieldData.cropStage !== null ? String(fieldData.cropStage).trim() : '',
      sowingDate: fieldData.sowingDate || null,
      notes: fieldData.notes || '',
      gpsStatus: fieldData.gpsStatus || 'GPS Connected',
      gpsAccuracy: fieldData.gpsAccuracy || 15,
      createdAt: fieldData.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const idx = dbState.fields[farmerId].findIndex(f => f.id === fieldId || f._id === fieldId);
    if (idx >= 0) {
      dbState.fields[farmerId][idx] = fieldRecord;
    } else {
      dbState.fields[farmerId].unshift(fieldRecord);
    }

    persistDatabase();
    return { ...fieldRecord };
  },

  deleteField(farmerId, fieldId) {
    if (!farmerId || !dbState.fields || !dbState.fields[farmerId]) return [];
    dbState.fields[farmerId] = dbState.fields[farmerId].filter(f => f.id !== fieldId && f._id !== fieldId);
    persistDatabase();
    return [...dbState.fields[farmerId]];
  },

  updateUserPassword(phoneOrId, newHashedPassword) {
    const parsedTarget = parsePhone(phoneOrId);
    const targetClean = parsedTarget.isValid ? parsedTarget.cleanPhone : String(phoneOrId).replace(/\D/g, '').slice(-10);
    const user = dbState.users.find(u => {
      if (!u) return false;
      if (targetClean && targetClean.length === 10) {
        const uParsed = parsePhone(u.cleanPhone || u.phone);
        if (uParsed.cleanPhone === targetClean) return true;
      }
      return String(u._id) === String(phoneOrId) || String(u.id) === String(phoneOrId);
    });
    if (!user) return null;
    user.password = newHashedPassword;
    if (targetClean && targetClean.length === 10) {
      user.cleanPhone = targetClean;
      user.e164Phone = `+91${targetClean}`;
    }
    user.updatedAt = new Date().toISOString();
    persistDatabase();
    return { ...user };
  },

  // Persistent Password Reset OTP storage
  saveOtpRecord(cleanPhone, record) {
    if (!cleanPhone || !record) return;
    if (!dbState.passwordResetOtps || typeof dbState.passwordResetOtps !== 'object') {
      dbState.passwordResetOtps = {};
    }
    dbState.passwordResetOtps[cleanPhone] = { ...record };
    persistDatabase();
  },

  getOtpRecord(cleanPhone) {
    if (!cleanPhone || !dbState.passwordResetOtps) return null;
    const rec = dbState.passwordResetOtps[cleanPhone];
    return rec ? { ...rec } : null;
  },

  deleteOtpRecord(cleanPhone) {
    if (!cleanPhone || !dbState.passwordResetOtps) return;
    if (dbState.passwordResetOtps[cleanPhone]) {
      delete dbState.passwordResetOtps[cleanPhone];
      persistDatabase();
    }
  },

  deleteUserAccount(userId, cleanPhone = null) {
    if (!userId && !cleanPhone) return false;
    const uid = userId ? String(userId) : '';
    const parsed = cleanPhone ? parsePhone(cleanPhone) : { cleanPhone: '' };
    const targetPhone = parsed.cleanPhone || '';
    const initialLen = dbState.users.length;

    const matchedIds = new Set();
    if (uid) matchedIds.add(uid);

    dbState.users = dbState.users.filter((u) => {
      if (!u) return false;
      const uId = String(u._id || u.id || '');
      const uPhone = u.cleanPhone || to10DigitPhone(u.phone);
      const hit = (uid && uId === uid) || (targetPhone && uPhone === targetPhone);
      if (hit && uId) matchedIds.add(uId);
      return !hit;
    });

    matchedIds.forEach((idKey) => {
      if (dbState.profiles) delete dbState.profiles[idKey];
      if (dbState.farms) delete dbState.farms[idKey];
      if (dbState.crops) delete dbState.crops[idKey];
      if (dbState.fields) delete dbState.fields[idKey];
    });

    if (Array.isArray(dbState.actionPlans)) {
      dbState.actionPlans = dbState.actionPlans.filter((p) => !matchedIds.has(String(p?.farmerId || '')));
    }
    if (Array.isArray(dbState.alerts)) {
      dbState.alerts = dbState.alerts.filter((a) => !matchedIds.has(String(a?.userId || '')));
    }
    if (Array.isArray(dbState.cropScans)) {
      dbState.cropScans = dbState.cropScans.filter((s) => !matchedIds.has(String(s?.farmerId || '')));
    }
    if (Array.isArray(dbState.refreshTokens)) {
      dbState.refreshTokens = dbState.refreshTokens.filter((rt) => !matchedIds.has(String(rt?.userId || '')));
    }
    if (targetPhone && dbState.passwordResetOtps?.[targetPhone]) {
      delete dbState.passwordResetOtps[targetPhone];
    }

    persistDatabase();
    return dbState.users.length < initialLen || matchedIds.size > 0;
  },

  updateUserLastLogin(id) {
    const user = dbState.users.find(u => u._id === id || u.id === id);
    if (user) {
      user.lastLoginAt = new Date().toISOString();
      persistDatabase();
    }
  },

  // -------------------------------------------------------------
  // REFRESH TOKENS & PERSISTENT SESSION MANAGEMENT
  // -------------------------------------------------------------
  saveRefreshToken(userId, tokenString, expiresAt, rememberMe = true) {
    if (!userId || !tokenString) return null;
    if (!Array.isArray(dbState.refreshTokens)) dbState.refreshTokens = [];

    const now = new Date();
    // Prune expired tokens across the database
    dbState.refreshTokens = dbState.refreshTokens.filter(rt => {
      if (!rt || !rt.expiresAt) return false;
      return new Date(rt.expiresAt) > now;
    });

    const sessionRecord = {
      tokenId: `rt_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      userId: String(userId),
      token: tokenString,
      expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : new Date(expiresAt).toISOString(),
      rememberMe: Boolean(rememberMe),
      createdAt: now.toISOString()
    };

    dbState.refreshTokens.push(sessionRecord);
    persistDatabase();
    return sessionRecord;
  },

  getRefreshToken(tokenString) {
    if (!tokenString || !Array.isArray(dbState.refreshTokens)) return null;
    const now = new Date();
    const record = dbState.refreshTokens.find(rt => rt && rt.token === tokenString);
    if (!record) return null;
    if (new Date(record.expiresAt) <= now) {
      this.revokeRefreshToken(tokenString);
      return null;
    }
    return { ...record };
  },

  revokeRefreshToken(tokenString) {
    if (!tokenString || !Array.isArray(dbState.refreshTokens)) return false;
    const initialLen = dbState.refreshTokens.length;
    dbState.refreshTokens = dbState.refreshTokens.filter(rt => rt && rt.token !== tokenString);
    if (dbState.refreshTokens.length !== initialLen) {
      persistDatabase();
      return true;
    }
    return false;
  },

  revokeAllUserRefreshTokens(userId) {
    if (!userId || !Array.isArray(dbState.refreshTokens)) return false;
    const target = String(userId);
    const initialLen = dbState.refreshTokens.length;
    dbState.refreshTokens = dbState.refreshTokens.filter(rt => rt && rt.userId !== target);
    if (dbState.refreshTokens.length !== initialLen) {
      persistDatabase();
      return true;
    }
    return false;
  },

  // Crops
  getCrops(farmerId) {
    if (!farmerId) return [];
    if (farmerId === 'usr_farmer_demo_01') {
      return [...(dbState.crops['usr_farmer_demo_01'] || DEFAULT_DEMO_CROPS)];
    }
    return dbState.crops[farmerId] ? [...dbState.crops[farmerId]] : [];
  },

  addCrop(farmerId, cropData) {
    if (!farmerId) return null;
    if (!dbState.crops[farmerId]) {
      dbState.crops[farmerId] = [];
    }
    const newCrop = {
      _id: `crop_${farmerId}_${Date.now()}`,
      farmId: dbState.farms[farmerId]?._id || `farm_${farmerId}`,
      farmerId,
      cropName: cropData.cropName || 'General Crop',
      variety: cropData.variety || 'Standard Hybrid',
      cropStage: cropData.cropStage || 'Vegetative Stage',
      healthStatus: cropData.healthStatus || 'Good',
      healthScore: cropData.healthScore || 85,
      areaAllocated: Number(cropData.areaAllocated) || 1.0,
      isCurrent: dbState.crops[farmerId].length === 0 ? true : !!cropData.isCurrent,
      createdAt: new Date().toISOString(),
    };
    if (newCrop.isCurrent) {
      dbState.crops[farmerId].forEach(c => c.isCurrent = false);
    }
    dbState.crops[farmerId].push(newCrop);
    persistDatabase();
    return { ...newCrop };
  },

  deleteCrop(cropId, farmerId) {
    if (!farmerId || !dbState.crops[farmerId]) return [];
    dbState.crops[farmerId] = dbState.crops[farmerId].filter(c => c._id !== cropId && c.id !== cropId);
    persistDatabase();
    return [...dbState.crops[farmerId]];
  },

  // Alerts
  getAlerts(userId) {
    if (!userId) return [];
    return dbState.alerts.filter(a => a.userId === userId);
  },

  addAlert(alertData) {
    const alert = {
      _id: `alert_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      createdAt: new Date().toISOString(),
      isRead: false,
      ...alertData,
    };
    dbState.alerts.unshift(alert);
    persistDatabase();
    return { ...alert };
  },

  // Action Plans
  getActionPlans(farmerId) {
    const userPlans = farmerId
      ? dbState.actionPlans.filter(t => t.farmerId === farmerId)
      : dbState.actionPlans.filter(t => t.farmerId === 'usr_farmer_demo_01');
    const completed = userPlans.filter(t => t.isCompleted).length;
    const total = userPlans.length;
    return {
      tasks: [...userPlans],
      stats: {
        total,
        completed,
        pending: total - completed,
        completionRate: total > 0 ? Math.round((completed / total) * 100) : 100,
      },
    };
  },

  toggleActionPlan(taskId) {
    const task = dbState.actionPlans.find(t => t._id === taskId);
    if (task) {
      task.isCompleted = !task.isCompleted;
      persistDatabase();
      return { ...task };
    }
    return null;
  },

  // Isolated Dashboard for user
  getDashboardForUser(userId) {
    if (!userId) return null;
    const user = this.getUserById(userId);
    if (!user) return null;

    const profile = this.getProfile(userId);
    const farm = this.getFarm(userId);
    const userFields = this.getFields(userId);

    let resolvedFarm = null;

    if (userFields && userFields.length > 0) {
      const primary = userFields[0];
      resolvedFarm = {
        _id: primary.id || primary._id,
        id: primary.id || primary._id,
        farmerId: userId,
        farmName: primary.fieldName || primary.name || 'Farm',
        name: primary.fieldName || primary.name || 'Farm',
        farmSize: Number(primary.farmArea || primary.areaAcres !== undefined ? (primary.farmArea || primary.areaAcres) : (farm?.farmSize || 0)),
        totalArea: Number(primary.farmArea || primary.areaAcres !== undefined ? (primary.farmArea || primary.areaAcres) : (farm?.farmSize || 0)),
        landUnit: 'Acres',
        soilType: primary.soilType || farm?.soilType || '',
        irrigationMethod: primary.irrigationMethod || farm?.irrigationMethod || '',
        latitude: primary.latitude || primary.center?.lat || null,
        longitude: primary.longitude || primary.center?.lng || null,
        center: primary.center || (primary.latitude && primary.longitude ? { lat: primary.latitude, lng: primary.longitude } : null),
        boundary: primary.boundary || primary.points || [],
        points: primary.points || primary.boundary || [],
        crop: primary.crop || farm?.crop || '',
        cropVariety: primary.cropVariety || farm?.cropVariety || '',
        cropStage: primary.cropStage || farm?.cropStage || '',
      };
    } else if (farm && farm.farmName && (Number(farm.farmSize) > 0 || (farm.points && farm.points.length > 0))) {
      resolvedFarm = {
        ...farm,
        farmSize: Number(farm.farmSize !== undefined ? farm.farmSize : 0),
        totalArea: Number(farm.farmSize !== undefined ? farm.farmSize : 0),
      };
    }

    const userCrops = resolvedFarm ? this.getCrops(userId) : [];
    if (resolvedFarm && userCrops.length === 0 && resolvedFarm?.crop) {
      userCrops.push({
        _id: `crop_${userId}_01`,
        farmId: resolvedFarm._id,
        farmerId: userId,
        cropName: resolvedFarm.crop,
        variety: resolvedFarm.cropVariety || 'Standard Variety',
        cropStage: resolvedFarm.cropStage || 'Vegetative Stage',
        healthStatus: 'Good',
        healthScore: null,
        areaAllocated: Number(resolvedFarm.farmSize) || 1.0,
        isCurrent: true,
      });
    }

    const currentCrop = resolvedFarm ? (userCrops.find(c => c.isCurrent) || userCrops[0] || null) : null;
    const userTasks = dbState.actionPlans.filter(p => p.farmerId === userId);
    const userScans = dbState.cropScans.filter(s => s.farmerId === userId);
    const userAlerts = dbState.alerts.filter(a => a.userId === userId);

    return {
      farmer: {
        id: user._id,
        _id: user._id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
        isOnboarded: user.isOnboarded,
      },
      profile,
      farm: resolvedFarm,
      fields: userFields,
      crops: userCrops,
      currentCrop,
      healthScore: currentCrop && typeof currentCrop.healthScore === 'number' ? currentCrop.healthScore : null,
      pendingTasks: userTasks.filter(p => !p.isCompleted),
      recentAnalyses: userScans.slice(0, 5),
      recentRecommendations: [],
      unreadAlerts: userAlerts.filter(a => !a.isRead),
    };
  },

  // Scans
  addCropScan(scanData) {
    const scan = {
      _id: `scan_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      createdAt: new Date().toISOString(),
      ...scanData,
    };
    dbState.cropScans.unshift(scan);
    persistDatabase();
    return { ...scan };
  },

  getCropScans(farmerId) {
    if (!farmerId) return [];
    return dbState.cropScans.filter(s => s.farmerId === farmerId);
  },

  // Security & Admin Audit Logs
  recordLoginActivity(entry = {}) {
    if (!Array.isArray(dbState.loginActivities)) dbState.loginActivities = [];
    const record = {
      _id: `lact_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      userId: entry.userId || null,
      userName: entry.userName || '',
      phone: entry.phone || '',
      role: entry.role || 'unknown',
      eventType: entry.eventType || 'login_success',
      sessionStatus: entry.sessionStatus || 'active',
      failureReason: entry.failureReason || '',
      deviceInfo: entry.deviceInfo || { browser: 'Unknown', os: 'Unknown', deviceType: 'unknown', userAgentSummary: '' },
      networkTag: entry.networkTag || '',
      locationNotice: 'Not collected (privacy-by-default; device metadata only)',
      timestamp: entry.timestamp || new Date().toISOString(),
    };
    dbState.loginActivities.unshift(record);
    if (dbState.loginActivities.length > 500) {
      dbState.loginActivities = dbState.loginActivities.slice(0, 500);
    }
    persistDatabase();
    return { ...record };
  },

  getLoginActivities(limit = 100) {
    if (!Array.isArray(dbState.loginActivities)) return [];
    return dbState.loginActivities.slice(0, limit);
  },

  recordAdminAuditLog(entry = {}) {
    if (!Array.isArray(dbState.adminAuditLogs)) dbState.adminAuditLogs = [];
    const record = {
      _id: `aaud_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
      adminId: entry.adminId || null,
      adminName: entry.adminName || '',
      action: entry.action || 'view',
      targetUserId: entry.targetUserId || null,
      details: entry.details || {},
      deviceInfo: entry.deviceInfo || { browser: 'Unknown', os: 'Unknown', deviceType: 'unknown' },
      timestamp: entry.timestamp || new Date().toISOString(),
    };
    dbState.adminAuditLogs.unshift(record);
    if (dbState.adminAuditLogs.length > 300) {
      dbState.adminAuditLogs = dbState.adminAuditLogs.slice(0, 300);
    }
    persistDatabase();
    return { ...record };
  },

  getAdminAuditLogs(limit = 100) {
    if (!Array.isArray(dbState.adminAuditLogs)) return [];
    return dbState.adminAuditLogs.slice(0, limit);
  },

  getStoreStats() {
    const users = dbState.users || [];
    const fieldsList = Object.values(dbState.fields || {}).flat();
    const cropsList = Object.values(dbState.crops || {}).flat();
    return {
      totalUsers: users.length,
      totalFarmers: users.filter(u => (u.role || 'farmer') === 'farmer').length,
      totalExperts: users.filter(u => u.role === 'expert').length,
      totalAdmins: users.filter(u => u.role === 'admin').length,
      totalFarms: Object.keys(dbState.farms || {}).length + fieldsList.length,
      totalFields: fieldsList.length,
      totalCrops: cropsList.length,
      totalAnalyses: (dbState.cropScans || []).length,
      activeAlerts: (dbState.alerts || []).filter(a => !a.isRead).length,
      activeSessions: (dbState.refreshTokens || []).filter(rt => rt && new Date(rt.expiresAt) > new Date()).length,
    };
  },

  reload() {
    loadDatabase();
  },
  DEFAULT_KIPM_PADDY_FIELD
};

module.exports = persistentStore;
