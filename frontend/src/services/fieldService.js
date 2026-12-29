/**
 * Fasal Drishti - Field Service & Persistence
 * Dual-layer persistence: User-isolated LocalStorage + backend API synchronization.
 */
import api from './api.js';
import { calculatePolygonArea, calculatePolygonCenter, calculatePolygonPerimeter, validateFieldPolygon } from '../utils/areaUtils.js';
import { FeatureRecoveryStrategy } from '../selfHealing/FeatureRecoveryStrategy.js';
import { RecoveryManager } from '../selfHealing/RecoveryManager.js';
import { LogLevel } from '../selfHealing/ErrorClassifier.js';
import { reverseGeocode } from './geocodingService.js';

export const STORAGE_KEY_FARMS = 'farms_data';
export const STORAGE_KEY_SAVED_FIELDS = 'krishi_saved_fields';
export const STORAGE_KEY_ACTIVE_FARM_ID = 'active_farm_id';
export const STORAGE_KEY_ACTIVE_FIELD = 'krishi_active_field';

/**
 * Get current authenticated user ID from storage
 */
export function getCurrentUserId() {
  if (typeof window === 'undefined') return null;
  try {
    const rawFasal = localStorage.getItem('fasal_user_session');
    if (rawFasal) {
      const parsed = JSON.parse(rawFasal);
      if (parsed?.user?.id || parsed?.user?._id) {
        return String(parsed.user.id || parsed.user._id);
      }
    }
  } catch (_) {}
  try {
    const raw = localStorage.getItem('krishi_user');
    if (raw) {
      const u = JSON.parse(raw);
      if (u?.id || u?._id) {
        return String(u.id || u._id);
      }
    }
  } catch (_) {}
  try {
    if (localStorage.getItem('krishi_demo_role') === 'farmer') {
      return 'usr_farmer_demo_01';
    }
  } catch (_) {}
  return null;
}

/**
 * Permanent benchmark record for KIPM Paddy Farm (GIDA Gorakhpur, UP)
 * Belongs strictly to demo persona: usr_farmer_demo_01
 */
export const DEFAULT_KIPM_PADDY_FIELD = {
  id: 'field_kipm_paddy_01',
  _id: 'field_kipm_paddy_01',
  farmerId: 'usr_farmer_demo_01',
  userId: 'usr_farmer_demo_01',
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
  farmArea: '3.85',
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
  notes: 'KIPM Technical Campus GIDA Gorakhpur Paddy Block - Mapped with Sentinel-2 live telemetry',
  gpsStatus: 'GPS Connected & Verified',
  gpsAccuracy: 6,
  fieldSource: 'gps_polygon',
  createdAt: '2026-10-02T10:00:00.000Z',
  updatedAt: '2026-10-03T10:00:00.000Z'
};

/**
 * Return user-scoped storage key for farm data isolation
 */
export function getUserStorageKey(baseKey, userId) {
  const uid = userId || getCurrentUserId();
  return uid ? `${baseKey}_usr_${uid}` : baseKey;
}

/**
 * Identify legacy mock coordinates
 */
export function isLegacyMockPolygon(points) {
  if (!Array.isArray(points) || points.length === 0) return false;
  return points.some(p => {
    const lat = Number(p?.lat);
    const lng = Number(p?.lng);
    return !isNaN(lat) && !isNaN(lng) && Math.abs(lat - 20.174) < 0.05 && Math.abs(lng - 73.985) < 0.05;
  });
}

/**
 * Automated Cache & Stale State Eviction
 */
export function purgeLegacyMockStorage() {
  if (typeof window === 'undefined') return;

  try {
    const staleKeys = [
      'fieldPoints',
      'polygonCoordinates',
      'currentField',
      'boundaryPoints',
      'points',
      'cachedField',
      'lastField',
      'activeField'
    ];

    staleKeys.forEach(k => {
      try {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
      } catch (_) {}
    });

    // Clear stale mock active field cache only if it is explicitly the hardcoded demo ID or Plot A
    try {
      const rawActive = localStorage.getItem(STORAGE_KEY_ACTIVE_FIELD);
      if (rawActive) {
        const parsed = JSON.parse(rawActive);
        const name = (parsed?.name || parsed?.fieldName || '').toLowerCase();
        if (
          parsed &&
          (parsed.id === 'field_demo_01' || parsed.id === 'field_demo_maize_01' ||
           parsed._id === 'field_demo_01' || parsed._id === 'field_demo_maize_01' ||
           name.includes('plot a') || name.includes('main wheat field'))
        ) {
          localStorage.removeItem(STORAGE_KEY_ACTIVE_FIELD);
          localStorage.removeItem(STORAGE_KEY_ACTIVE_FARM_ID);
        }
      }
    } catch (_) {}

    // Purge crop health cache ONLY if it holds obsolete hardcoded Plot A mock demo
    try {
      const rawHealth = localStorage.getItem('krishi_crop_health_cache');
      if (rawHealth) {
        const parsed = JSON.parse(rawHealth);
        const name = (parsed?.fieldName || '').toLowerCase();
        if (name.includes('plot a') || parsed?.fieldId === 'field_demo_01') {
          localStorage.removeItem('krishi_crop_health_cache');
        }
      }
    } catch (_) {}
  } catch (err) {
    console.warn('[FieldService] Silent purge note:', err);
  }
}

// Execute initial silent eviction on module load
if (typeof window !== 'undefined') {
  purgeLegacyMockStorage();
}

/**
 * Clean up only explicit legacy demo mock fields, never user-created farms
 */
export function sanitizeStoredFields(fields) {
  if (!Array.isArray(fields)) return [];
  return fields.filter(f => {
    if (!f) return false;
    if (f.id === 'field_demo_maize_01' || f.id === 'field_demo_01') return false;
    if (f._id === 'field_demo_maize_01' || f._id === 'field_demo_01') return false;
    const name = (f.fieldName || f.name || '').toLowerCase();
    if (name.includes('plot a') || name.includes('main wheat field')) return false;
    return true;
  });
}

/**
 * Farm Repository: Get all saved farms from persistent storage for a specific user
 */
export function getFarms(userId) {
  if (typeof window === 'undefined') return [];
  purgeLegacyMockStorage();
  migrateLegacyBoundaries();

  const uid = userId || getCurrentUserId();
  if (!uid) return [];

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);

  try {
    let raw = localStorage.getItem(userKey);
    let parsed = [];

    if (raw) {
      try {
        const p = JSON.parse(raw);
        if (Array.isArray(p)) parsed = p;
      } catch (_) {}
    }

    // Only for demo persona (usr_farmer_demo_01): ensure KIPM Paddy Farm benchmark is available
    if (uid === 'usr_farmer_demo_01') {
      if (!parsed.some(f => f.id === 'field_kipm_paddy_01' || f.fieldName?.toLowerCase().includes('kipm') || f.name?.toLowerCase().includes('kipm'))) {
        parsed.unshift({
          ...DEFAULT_KIPM_PADDY_FIELD,
          farmerId: 'usr_farmer_demo_01',
          userId: 'usr_farmer_demo_01'
        });
      }
    } else {
      // Real user: strictly remove any leaked KIPM Paddy Farm records from previous shared storage
      parsed = parsed.filter(f => f.id !== 'field_kipm_paddy_01' && f._id !== 'field_kipm_paddy_01');
    }

    let sanitized = sanitizeStoredFields(parsed);

    // Normalize property aliases (name <-> fieldName, boundary <-> points)
    sanitized = sanitized.map(f => ({
      ...f,
      id: f.id || f._id,
      farmerId: f.farmerId || f.userId || uid,
      userId: f.userId || f.farmerId || uid,
      name: f.name || f.fieldName || 'Farm',
      fieldName: f.fieldName || f.name || 'Farm',
      boundary: f.boundary || f.points || [],
      points: f.points || f.boundary || [],
      farmArea: f.farmArea || f.areaAcres ? String(f.farmArea || f.areaAcres) : '0',
      areaAcres: typeof f.areaAcres === 'number' ? f.areaAcres : parseFloat(f.farmArea || 0),
      latitude: f.latitude || f.center?.lat || (f.points?.[0]?.lat),
      longitude: f.longitude || f.center?.lng || (f.points?.[0]?.lng),
      fieldSource: f.fieldSource || 'gps_polygon'
    }));

    // Persist only to userKey
    try {
      localStorage.setItem(userKey, JSON.stringify(sanitized));
    } catch (_) {}

    return sanitized;
  } catch (err) {
    console.error('[FieldService] Storage read error:', err);
    return [];
  }
}

export const getSavedFieldsLocal = getFarms;

/**
 * Fetch saved fields/farms from permanent backend database with local cache restoration
 */
export async function fetchSavedFields(userId) {
  purgeLegacyMockStorage();
  const uid = userId || getCurrentUserId();
  if (!uid) return [];

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);
  try {
    const res = await api.get('/farmer/fields');
    if (res.data?.success && Array.isArray(res.data?.data)) {
      const serverFields = sanitizeStoredFields(res.data.data).map(f => ({
        ...f,
        id: f.id || f._id,
        farmerId: f.farmerId || uid,
        userId: f.userId || uid,
      }));
      
      // If server returned fields, merge with local un-synced fields for this user
      const localFields = getFarms(uid);
      const mergedMap = new Map();
      localFields.forEach(f => mergedMap.set(f.id || f._id, f));
      serverFields.forEach(f => mergedMap.set(f.id || f._id, f));

      // Silently push any valid local-only farms (e.g. older mobile offline farms) to MongoDB once
      const serverIds = new Set(serverFields.flatMap(sf => [String(sf._id || ''), String(sf.id || '')].filter(Boolean)));
      const localOnlyFields = localFields.filter(lf => {
        const lid = String(lf.id || lf._id || '');
        const lname = String(lf.fieldName || lf.name || '').toLowerCase();
        if (!lid || serverIds.has(lid) || lf.isSynced === true) return false;
        if (lid === 'field_demo_01' || lname.includes('plot a')) return false;
        return Array.isArray(lf.points) && lf.points.length >= 3;
      });
      if (localOnlyFields.length > 0) {
        for (const lf of localOnlyFields) {
          try {
            const syncRes = await api.post('/farmer/fields', lf);
            if (syncRes.data?.success && syncRes.data.data) {
              const sObj = syncRes.data.data;
              const newSid = String(sObj._id || sObj.id || lf.id);
              mergedMap.delete(lf.id || lf._id);
              mergedMap.set(newSid, { ...lf, ...sObj, id: newSid, _id: newSid, clientId: lf.id, isSynced: true });
            }
          } catch (_) {}
        }
      }

      const merged = Array.from(mergedMap.values());
      try {
        localStorage.setItem(userKey, JSON.stringify(merged));
      } catch (_) {}

      // Automatically activate primary farm if none active or current active invalid
      const currentActiveId = getActiveFarmId(uid);
      const hasActive = currentActiveId && merged.some(f => f.id === currentActiveId || f._id === currentActiveId);
      if (!hasActive && merged.length > 0) {
        activateFarm(merged[0].id, uid);
      } else if (merged.length === 0) {
        // Clear active farm if user has no farms
        try {
          localStorage.removeItem(getUserStorageKey(STORAGE_KEY_ACTIVE_FARM_ID, uid));
          localStorage.removeItem(getUserStorageKey(STORAGE_KEY_ACTIVE_FIELD, uid));
        } catch (_) {}
      }

      return merged;
    }
  } catch (err) {
    console.warn('[FieldService] Backend sync warning, using local cache:', err.message);
  }
  const fallbackFarms = getFarms(uid);
  if (fallbackFarms.length > 0 && !getActiveFarmId(uid)) {
    activateFarm(fallbackFarms[0].id, uid);
  }
  return fallbackFarms;
}

/**
 * Get farm by specific ID for a user
 */
export function getFarmById(id, userId) {
  if (!id) return null;
  const farms = getFarms(userId);
  return farms.find(f => f.id === id || f._id === id) || null;
}

/**
 * Get active farm ID for a user
 */
export function getActiveFarmId(userId) {
  if (typeof window === 'undefined') return null;
  const uid = userId || getCurrentUserId();
  if (!uid) return null;

  try {
    const userActiveKey = getUserStorageKey(STORAGE_KEY_ACTIVE_FARM_ID, uid);
    const activeId = localStorage.getItem(userActiveKey);
    if (activeId) return activeId;

    const userActiveFieldKey = getUserStorageKey(STORAGE_KEY_ACTIVE_FIELD, uid);
    const rawActive = localStorage.getItem(userActiveFieldKey);
    if (rawActive) {
      const parsed = JSON.parse(rawActive);
      if (parsed?.id) return parsed.id;
    }
  } catch (_) {}
  return null;
}

/**
 * Activate a farm by ID (Exactly ONE farm active per user at a time)
 */
export function activateFarm(farmId, userId) {
  if (typeof window === 'undefined' || !farmId) return null;
  const uid = userId || getCurrentUserId();
  const farm = getFarmById(farmId, uid);
  if (!farm) return null;

  try {
    const userActiveKey = getUserStorageKey(STORAGE_KEY_ACTIVE_FARM_ID, uid);
    const userActiveFieldKey = getUserStorageKey(STORAGE_KEY_ACTIVE_FIELD, uid);
    localStorage.setItem(userActiveKey, farm.id);
    localStorage.setItem(userActiveFieldKey, JSON.stringify(farm));

    // Also synchronize active session in fasal_user_session
    const rawFasal = localStorage.getItem('fasal_user_session');
    if (rawFasal) {
      try {
        const sess = JSON.parse(rawFasal);
        sess.farm = farm;
        sess.currentCrop = { name: farm.crop, cropName: farm.crop, stage: farm.cropStage || 'Vegetative Stage' };
        localStorage.setItem('fasal_user_session', JSON.stringify(sess));
      } catch (_) {}
    }

    // Broadcast update event so homepage & components refresh instantly
    window.dispatchEvent(new CustomEvent('fasal_farm_updated', { detail: farm }));
  } catch (_) {}

  return farm;
}

export const setActiveField = activateFarm;
export const setActiveFarmId = activateFarm;

/**
 * Get active farm record for a user
 */
export function getActiveFarm(userId) {
  if (typeof window === 'undefined') return null;
  const uid = userId || getCurrentUserId();
  if (!uid) return null;

  const activeId = getActiveFarmId(uid);
  if (activeId) {
    const farm = getFarmById(activeId, uid);
    if (farm) return farm;
  }

  // If active ID is missing, default to first valid farm of THIS user
  const farms = getFarms(uid);
  if (farms.length > 0) {
    activateFarm(farms[0].id, uid);
    return farms[0];
  }
  return null;
}

export const getActiveField = getActiveFarm;

/**
 * Save or Update a Farm
 */
export async function saveFarm(farmPayload, createNew = false, userId) {
  const points = farmPayload.boundary || farmPayload.points || [];
  const validation = validateFieldPolygon(points);
  if (!validation.valid) {
    throw new Error(validation.error);
  }

  const farmName = (farmPayload.name || farmPayload.fieldName || '').trim();
  if (!farmName) {
    throw new Error('Please provide a Farm Name.');
  }

  const areaCalc = calculatePolygonArea(points);
  const perimeterCalc = calculatePolygonPerimeter(points);
  const center = calculatePolygonCenter(points);

  const uid = userId || getCurrentUserId();
  if (!uid) {
    throw new Error('Authentication required to save farm.');
  }

  const existingFarms = getFarms(uid);

  // Handle ID generation: If createNew = true or no id provided, generate collision-safe unique ID
  let id = farmPayload.id;
  const isExisting = !createNew && id && existingFarms.some(f => f.id === id);

  if (!isExisting) {
    id = `farm_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
  }

  // Preserve existing metadata when updating
  const existingRecord = isExisting ? existingFarms.find(f => f.id === id) : null;

  // Resolve geographical address from boundary centroid
  let location = farmPayload.location || existingRecord?.location || '';
  let village = farmPayload.village || existingRecord?.village || '';
  let district = farmPayload.district || existingRecord?.district || '';
  let state = farmPayload.state || existingRecord?.state || '';

  if (!location && center?.lat && center?.lng) {
    try {
      const geo = await reverseGeocode(center.lat, center.lng);
      if (geo?.formatted) {
        location = geo.formatted;
        village = geo.village || village;
        district = geo.district || district;
        state = geo.state || state;
      }
    } catch (err) {
      console.warn('[FieldService] Reverse geocode note:', err.message);
    }
  }

  if (!location && center?.lat && center?.lng) {
    location = `${center.lat.toFixed(4)}°N, ${center.lng.toFixed(4)}°E`;
  }

  const farmToSave = {
    id,
    _id: id,
    farmerId: uid,
    userId: uid,
    name: farmName,
    fieldName: farmName,
    farmerName: farmPayload.farmerName || existingRecord?.farmerName || 'Farmer',
    phone: farmPayload.phone || existingRecord?.phone || '',
    farmArea: areaCalc.acres.toFixed(2),
    areaAcres: areaCalc.acres,
    areaHectares: areaCalc.hectares,
    areaSqMeters: areaCalc.sqMeters,
    formattedAcres: areaCalc.formattedAcres,
    formattedHectares: areaCalc.formattedHectares,
    perimeterMeters: perimeterCalc.meters,
    formattedPerimeter: perimeterCalc.formattedPerimeter,
    latitude: center.lat,
    longitude: center.lng,
    center,
    location,
    village,
    district,
    state,
    fieldSource: farmPayload.fieldSource || 'gps_polygon',
    boundary: points,
    points,
    cornersCount: points.length,
    crop: farmPayload.crop !== undefined ? farmPayload.crop : (existingRecord?.crop || ''),
    cropStage: farmPayload.cropStage || existingRecord?.cropStage || 'Vegetative Stage',
    fieldCondition: farmPayload.fieldCondition || existingRecord?.fieldCondition || 'active_crop',
    fieldStatus: farmPayload.fieldStatus || existingRecord?.fieldStatus || 'active_crop',
    activeCrop: farmPayload.activeCrop !== undefined ? farmPayload.activeCrop : (existingRecord?.activeCrop !== undefined ? existingRecord.activeCrop : (farmPayload.crop || '')),
    previousCrop: farmPayload.previousCrop || existingRecord?.previousCrop || null,
    cropHistory: Array.isArray(farmPayload.cropHistory) ? farmPayload.cropHistory : (Array.isArray(existingRecord?.cropHistory) ? existingRecord.cropHistory : []),
    currentCycle: farmPayload.currentCycle || existingRecord?.currentCycle || {
      fieldCondition: farmPayload.fieldCondition || 'active_crop',
      activeCrop: farmPayload.crop || '',
      sowingDate: farmPayload.sowingDate || null
    },
    sowingDate: farmPayload.sowingDate !== undefined ? farmPayload.sowingDate : (existingRecord?.sowingDate || null),
    irrigationMethod: farmPayload.irrigationMethod !== undefined ? farmPayload.irrigationMethod : (existingRecord?.irrigationMethod || ''),
    lastObservationDate: farmPayload.lastObservationDate || existingRecord?.lastObservationDate || null,
    harvestConfirmedDate: farmPayload.harvestConfirmedDate || existingRecord?.harvestConfirmedDate || null,
    harvestSuspectedDate: farmPayload.harvestSuspectedDate || existingRecord?.harvestSuspectedDate || null,
    cropStatus: existingRecord?.cropStatus || 'pending_detection',
    varietyStatus: existingRecord?.varietyStatus || 'pending_detection',
    soilStatus: existingRecord?.soilStatus || 'pending_fetch',
    irrigationStatus: existingRecord?.irrigationStatus || 'pending_inference',
    sowingDateStatus: existingRecord?.sowingDateStatus || 'pending_inference',
    soilType: farmPayload.soilType || existingRecord?.soilType || 'Alluvial Soil',
    season: farmPayload.season || existingRecord?.season || 'Kharif',
    notes: farmPayload.notes !== undefined ? farmPayload.notes : (existingRecord?.notes || ''),
    gpsAccuracy: farmPayload.gpsAccuracy || 15,
    gpsStatus: farmPayload.gpsStatus || 'GPS Connected',
    createdAt: existingRecord?.createdAt || farmPayload.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  let updatedList;
  if (isExisting) {
    updatedList = existingFarms.map(f => f.id === id ? farmToSave : f);
  } else {
    updatedList = [farmToSave, ...existingFarms];
  }

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);
  try {
    localStorage.setItem(userKey, JSON.stringify(updatedList));
    FeatureRecoveryStrategy.storage.createShadowBackup(userKey, updatedList);
    activateFarm(id, uid);

    // Sync active session farm in fasal_user_session
    const rawFasal = localStorage.getItem('fasal_user_session');
    if (rawFasal) {
      try {
        const sess = JSON.parse(rawFasal);
        sess.farm = farmToSave;
        sess.currentCrop = { name: farmToSave.crop, cropName: farmToSave.crop, stage: farmToSave.cropStage };
        localStorage.setItem('fasal_user_session', JSON.stringify(sess));
      } catch (_) {}
    }

    // Broadcast instant update event
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('fasal_farm_updated', { detail: farmToSave }));
    }
  } catch (err) {
    console.warn('[FieldService] LocalStorage error:', err);
  }

  // Persist to backend database and align local farm ID with MongoDB _id when created
  try {
    const res = await api.post('/farmer/fields', farmToSave);
    if (res.data?.success && res.data.data) {
      const serverField = res.data.data;
      const serverId = String(serverField._id || serverField.id || id);
      farmToSave.isSynced = true;
      if (serverId !== id) {
        const previousId = id;
        farmToSave.id = serverId;
        farmToSave._id = serverId;
        farmToSave.clientId = previousId;
        const syncedList = (updatedList || []).map(f => (f.id === previousId ? farmToSave : f));
        try {
          localStorage.setItem(userKey, JSON.stringify(syncedList));
          FeatureRecoveryStrategy.storage.createShadowBackup(userKey, syncedList);
          activateFarm(serverId, uid);
          const rawFasal2 = localStorage.getItem('fasal_user_session');
          if (rawFasal2) {
            const sess2 = JSON.parse(rawFasal2);
            sess2.farm = farmToSave;
            localStorage.setItem('fasal_user_session', JSON.stringify(sess2));
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('fasal_farm_updated', { detail: farmToSave }));
          }
        } catch (_) {}
      }
    }
  } catch (syncErr) {
    console.warn('[FieldService] Backend sync note (queued locally):', syncErr.message);
    farmToSave.isSynced = false;
  }

  return farmToSave;
}

export const saveFieldData = (payload, userId) => saveFarm(payload, !payload.id, userId);

/**
 * Delete a farm by ID
 */
export async function deleteFarm(id, userId) {
  const uid = userId || getCurrentUserId();
  // Protect KIPM Paddy Farm for demo persona
  if (id === 'field_kipm_paddy_01' && uid === 'usr_farmer_demo_01') {
    console.warn('[FieldService] KIPM Paddy Farm is protected from accidental deletion.');
    return getFarms(userId);
  }

  const existingFarms = getFarms(uid);
  const filtered = existingFarms.filter(f => f.id !== id && f._id !== id);

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);
  try {
    localStorage.setItem(userKey, JSON.stringify(filtered));
  } catch (_) {}

  const activeId = getActiveFarmId(uid);
  if (activeId === id) {
    const nextActive = filtered.length > 0 ? filtered[0].id : null;
    if (nextActive) {
      activateFarm(nextActive, uid);
    } else {
      try {
        localStorage.removeItem(getUserStorageKey(STORAGE_KEY_ACTIVE_FARM_ID, uid));
        localStorage.removeItem(getUserStorageKey(STORAGE_KEY_ACTIVE_FIELD, uid));
      } catch (_) {}
    }
  }

  try {
    await api.delete(`/farmer/fields/${id}`);
  } catch (_) {}

  return filtered;
}

export const deleteFieldData = deleteFarm;

/**
 * Section 31 & 37: Legacy Boundary Migration
 * Converts old boundary points (e.g. screen x/y or normalized offsets) to geographic coordinates.
 * Saves result as farm_boundary_geo_points.
 */
export function migrateLegacyBoundaries() {
  if (typeof window === 'undefined') return null;

  try {
    const rawLegacy = localStorage.getItem('farm_boundary_points');
    if (!rawLegacy) return null;

    const parsed = JSON.parse(rawLegacy);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    // Check if points are already geographic (lat/lng)
    const isAlreadyGeo = parsed.every(p => typeof p.lat === 'number' && typeof p.lng === 'number');
    if (isAlreadyGeo) {
      localStorage.setItem('farm_boundary_geo_points', JSON.stringify(parsed));
      return parsed;
    }

    // Resolve base latitude and longitude
    let baseLat = parseFloat(localStorage.getItem('farm_location_latitude'));
    let baseLng = parseFloat(localStorage.getItem('farm_location_longitude'));

    if (isNaN(baseLat) || isNaN(baseLng)) {
      baseLat = 20.5937; // Default India center
      baseLng = 78.9629;
    }

    // Convert screen coordinates {x, y} to small geographic degree offsets (~0.0001 deg ~= 11 meters)
    const avgX = parsed.reduce((sum, p) => sum + (p.x || 0), 0) / parsed.length;
    const avgY = parsed.reduce((sum, p) => sum + (p.y || 0), 0) / parsed.length;

    const scaleFactor = 0.00001; // Scale factor for converting pixel offsets to lat/lng

    const migrated = parsed.map(p => {
      const offsetX = ((p.x || 0) - avgX) * scaleFactor;
      const offsetY = ((p.y || 0) - avgY) * scaleFactor;
      return {
        lat: Math.round((baseLat + offsetY) * 100000) / 100000,
        lng: Math.round((baseLng + offsetX) * 100000) / 100000,
        source: 'legacy_migrated'
      };
    });

    localStorage.setItem('farm_boundary_geo_points', JSON.stringify(migrated));
    return migrated;
  } catch (err) {
    console.warn('[FieldService] Legacy migration warning:', err);
    return null;
  }
}

/**
 * Load geographic boundary points for active farm
 */
export function loadGeographicBoundary() {
  if (typeof window === 'undefined') return [];
  const farm = getActiveFarm();
  if (farm && Array.isArray(farm.boundary) && farm.boundary.length > 0) {
    return farm.boundary;
  }
  try {
    const raw = localStorage.getItem('farm_boundary_geo_points');
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return [];
}

/**
 * Save geographic boundary points
 */
export function saveGeographicBoundary(points) {
  if (typeof window === 'undefined' || !Array.isArray(points)) return;
  try {
    localStorage.setItem('farm_boundary_geo_points', JSON.stringify(points));
  } catch (_) {}
}

/**
 * Record a confirmed harvest event for a farm (Transitions state to Empty Field)
 */
export function recordHarvestEvent(farmId, harvestDetails = {}, userId) {
  if (typeof window === 'undefined') return null;
  const uid = userId || getCurrentUserId();
  const farm = getFarmById(farmId, uid);
  if (!farm) return null;

  const currentCrop = farm.activeCrop || (farm.crop && !farm.crop.includes('खाली') ? farm.crop : 'Paddy');
  const harvestDate = harvestDetails.harvestDate || new Date().toISOString();
  const existingHistory = Array.isArray(farm.cropHistory) ? farm.cropHistory : [];

  const newCycleEntry = {
    cycleId: `cycle_${(currentCrop || 'crop').toLowerCase()}_${Date.now()}`,
    cropName: currentCrop,
    sowingDate: farm.sowingDate || farm.createdAt || '2026-07-15',
    harvestConfirmedDate: harvestDate,
    peakNdvi: harvestDetails.peakNdvi || 0.78,
    finalStatus: 'Harvest Confirmed',
    detectedBy: 'Copernicus Sentinel-2B MSI (Level-2A)',
    notes: harvestDetails.notes || 'Crop harvesting confirmed via multi-pass satellite analysis'
  };

  const updatedFarm = {
    ...farm,
    fieldCondition: 'empty_field',
    fieldStatus: 'empty_field',
    activeCrop: null,
    crop: 'खाली खेत (Empty Field)',
    previousCrop: currentCrop,
    cropStage: 'Bare Soil / Post-Harvest',
    harvestConfirmedDate: harvestDate,
    cropHistory: [newCycleEntry, ...existingHistory],
    currentCycle: {
      fieldCondition: 'empty_field',
      activeCrop: null,
      previousCrop: currentCrop,
      harvestConfirmedDate: harvestDate,
      lastObservationDate: harvestDate
    },
    updatedAt: new Date().toISOString()
  };

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);
  const allFarms = getFarms(uid);
  const updatedList = allFarms.map(f => (f.id === farmId || f._id === farmId) ? updatedFarm : f);
  localStorage.setItem(userKey, JSON.stringify(updatedList));

  activateFarm(farmId, uid);
  return updatedFarm;
}

/**
 * Record planting/sowing of a new crop in an existing field
 */
export function recordNewCropSowing(farmId, newCropData = {}, userId) {
  if (typeof window === 'undefined') return null;
  const uid = userId || getCurrentUserId();
  const farm = getFarmById(farmId, uid);
  if (!farm) return null;

  const cropName = newCropData.crop || 'Wheat';
  const sowingDate = newCropData.sowingDate || new Date().toISOString();

  const updatedFarm = {
    ...farm,
    fieldCondition: 'active_crop',
    fieldStatus: 'active_crop',
    activeCrop: cropName,
    crop: cropName,
    cropStage: newCropData.cropStage || 'Sowing / Emergence',
    sowingDate,
    harvestConfirmedDate: null,
    harvestSuspectedDate: null,
    currentCycle: {
      fieldCondition: 'active_crop',
      activeCrop: cropName,
      sowingDate,
      previousCrop: farm.previousCrop || null
    },
    updatedAt: new Date().toISOString()
  };

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);
  const allFarms = getFarms(uid);
  const updatedList = allFarms.map(f => (f.id === farmId || f._id === farmId) ? updatedFarm : f);
  localStorage.setItem(userKey, JSON.stringify(updatedList));

  activateFarm(farmId, uid);
  return updatedFarm;
}

/**
 * Set explicit field condition (e.g. harvest_suspected, empty_field, active_crop, insufficient_data, unknown_crop)
 */
export function setFieldCondition(farmId, condition, details = {}, userId) {
  if (typeof window === 'undefined') return null;
  const uid = userId || getCurrentUserId();
  const farm = getFarmById(farmId, uid);
  if (!farm) return null;

  if (condition === 'empty_field') {
    return recordHarvestEvent(farmId, details, uid);
  }

  const updatedFarm = {
    ...farm,
    fieldCondition: condition,
    fieldStatus: condition,
    ...details,
    updatedAt: new Date().toISOString()
  };

  const userKey = getUserStorageKey(STORAGE_KEY_FARMS, uid);
  const allFarms = getFarms(uid);
  const updatedList = allFarms.map(f => (f.id === farmId || f._id === farmId) ? updatedFarm : f);
  localStorage.setItem(userKey, JSON.stringify(updatedList));

  activateFarm(farmId, uid);
  return updatedFarm;
}
