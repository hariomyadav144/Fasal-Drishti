import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';
import api, { normalizeToE164, to10DigitPhone, normalizeBackendApiUrl, DEFAULT_PRODUCTION_API_URL } from '../services/api';
import { fetchSavedFields, getActiveFarmId, activateFarm } from '../services/fieldService';
import {
  MOCK_FARMER_USER,
  MOCK_EXPERT_USER,
  MOCK_PROFILE,
  MOCK_FARM,
  MOCK_CURRENT_CROP,
} from '../services/mockFallback';
import { RecoveryManager, LogLevel } from '../selfHealing/index.js';

const AuthContext = createContext();

const safeParse = (key) => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
};

const safeSet = (key, val) => {
  if (typeof window === 'undefined') return;
  try {
    if (val === null || val === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(val));
    }
  } catch (_) {}
};

/**
 * Normalizes any Indian mobile number into strict 10 digits
 */
const sanitize10DigitPhone = (phone) => {
  if (!phone) return '';
  return String(phone).replace(/\D/g, '').slice(-10);
};

/**
 * 1. Checks and restores permanent session from localStorage ('fasal_user_session' or legacy 'krishi_*')
 * Auto-login on app launch with NO auto-expiration TTL.
 */
const loadInitialSession = () => {
  if (typeof window === 'undefined') return null;
  try {
    // 1. Primary permanent session
    const rawFasal = localStorage.getItem('fasal_user_session');
    if (rawFasal) {
      const parsed = JSON.parse(rawFasal);
      if (parsed && (parsed.token || parsed.user || parsed.refreshToken)) {
        const uid = parsed.user?.id || parsed.user?._id;
        const isDemo = parsed.user?.phone === '9876543210' || parsed.user?.id === 'usr_farmer_demo_01';
        let userFarm = parsed.farm;
        if (!userFarm && uid) {
          const userFarms = safeParse(`farms_data_usr_${uid}`) || [];
          if (userFarms.length > 0) userFarm = userFarms[0];
          else if (isDemo) userFarm = safeParse('krishi_farm');
        }
        return {
          ...parsed,
          farm: userFarm || null,
          profile: parsed.profile || (uid ? safeParse(`krishi_profile_${uid}`) : null) || (isDemo ? safeParse('krishi_profile') : null),
          currentCrop: parsed.currentCrop || (userFarm?.crop ? { name: userFarm.crop, cropName: userFarm.crop } : null),
        };
      }
    }
  } catch (e) {
    console.warn('[AuthContext] Error reading fasal_user_session:', e);
  }

  // 2. Legacy fallback
  try {
    const legacyToken = localStorage.getItem('krishi_token');
    const legacyRefresh = localStorage.getItem('fasal_refresh_token');
    const legacyUser = safeParse('krishi_user');
    if (legacyToken || legacyUser || legacyRefresh) {
      const uid = legacyUser?.id || legacyUser?._id;
      const isDemo = legacyUser?.phone === '9876543210' || legacyUser?.id === 'usr_farmer_demo_01';
      let userFarm = null;
      if (uid) {
        const userFarms = safeParse(`farms_data_usr_${uid}`) || [];
        if (userFarms.length > 0) userFarm = userFarms[0];
        else if (isDemo) userFarm = safeParse('krishi_farm');
      }
      return {
        token: legacyToken || null,
        refreshToken: legacyRefresh || null,
        user: legacyUser || null,
        profile: uid ? safeParse(`krishi_profile_${uid}`) : (isDemo ? safeParse('krishi_profile') : null),
        farm: userFarm || null,
        currentCrop: userFarm?.crop ? { name: userFarm.crop, cropName: userFarm.crop } : null,
      };
    }
  } catch (_) {}

  return null;
};

/**
 * 2. Save session permanently with strict user isolation
 * Clearing authentication credentials removes shared cache keys while preserving all user-scoped farms
 */
const persistSession = (token, user, profile, farm, currentCrop, refreshToken = null) => {
  if (typeof window === 'undefined') return;
  try {
    if (!token && !user) {
      // Clear ONLY authentication credentials and temporary active keys
      localStorage.removeItem('fasal_user_session');
      localStorage.removeItem('krishi_token');
      localStorage.removeItem('fasal_refresh_token');
      localStorage.removeItem('krishi_user');
      localStorage.removeItem('krishi_demo_role');
      localStorage.removeItem('krishi_active_field');
      localStorage.removeItem('active_farm_id');
      localStorage.removeItem('farm_data');
      localStorage.removeItem('krishi_farm');
      localStorage.removeItem('krishi_current_crop');
      localStorage.removeItem('krishi_crop_health_cache');
      localStorage.removeItem('krishi_dash_cache');
      localStorage.removeItem('krishi_farm_coords');
      return;
    }

    const uid = user?.id || user?._id;
    const isDemo = user?.phone === '9876543210' || user?.id === 'usr_farmer_demo_01';
    if (!isDemo) {
      localStorage.removeItem('krishi_demo_role');
      localStorage.removeItem('krishi_farm');
      localStorage.removeItem('krishi_current_crop');
      localStorage.removeItem('krishi_active_field');
      localStorage.removeItem('farm_data');
    }

    const existingSession = safeParse('fasal_user_session') || {};
    const effectiveRefreshToken = refreshToken !== null ? refreshToken : (localStorage.getItem('fasal_refresh_token') || existingSession.refreshToken || null);

    const payload = {
      token: token || null,
      refreshToken: effectiveRefreshToken,
      user: user || null,
      profile: profile || null,
      farm: farm || null,
      currentCrop: currentCrop || null,
      savedAt: new Date().toISOString(),
    };

    localStorage.setItem('fasal_user_session', JSON.stringify(payload));
    if (token) localStorage.setItem('krishi_token', token);
    if (effectiveRefreshToken) localStorage.setItem('fasal_refresh_token', effectiveRefreshToken);
    if (user) safeSet('krishi_user', user);
    if (profile && uid) safeSet(`krishi_profile_${uid}`, profile);
    if (farm && uid) safeSet(`krishi_farm_${uid}`, farm);
    if (currentCrop && uid) safeSet(`krishi_current_crop_${uid}`, currentCrop);
    if (isDemo) {
      if (profile) safeSet('krishi_profile', profile);
      if (farm) safeSet('krishi_farm', farm);
      if (currentCrop) safeSet('krishi_current_crop', currentCrop);
    }
  } catch (err) {
    console.warn('[AuthContext] Error persisting session:', err);
  }
};

/**
 * Clears legacy unverified local registry cache on app boot.
 */
const purgeLegacyLocalAuthRegistry = () => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('fasal_registered_users');
    if (localStorage.getItem('krishi_demo_role') === 'admin') {
      localStorage.removeItem('krishi_demo_role');
    }
  } catch (_) {}
};

export const AuthProvider = ({ children }) => {
  const initialSession = loadInitialSession();

  const [token, setToken] = useState(() => initialSession?.token || null);
  const [user, setUserState] = useState(() => initialSession?.user || null);
  const [profile, setProfileState] = useState(() => initialSession?.profile || null);
  const [farm, setFarmState] = useState(() => initialSession?.farm || null);
  const [currentCrop, setCurrentCropState] = useState(() => initialSession?.currentCrop || null);

  // If initial session exists, immediately boot to dashboard without blocking loading screen!
  const [isLoading, setIsLoading] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (initialSession && initialSession.user) return false;
    const savedToken = localStorage.getItem('krishi_token') || safeParse('fasal_user_session')?.token;
    const savedRefresh = localStorage.getItem('fasal_refresh_token') || safeParse('fasal_user_session')?.refreshToken;
    const cachedUser = safeParse('krishi_user');
    return Boolean((savedToken || savedRefresh) && !cachedUser);
  });

  const setUser = (updater) => {
    setUserState((prev) => {
      const nextUser = typeof updater === 'function' ? updater(prev) : updater;
      persistSession(token || localStorage.getItem('krishi_token'), nextUser, profile, farm, currentCrop);
      return nextUser;
    });
  };

  const setProfile = (p) => {
    setProfileState(p);
    persistSession(token, user, p, farm, currentCrop);
  };

  const setFarm = (f) => {
    setFarmState(f);
    persistSession(token, user, profile, f, currentCrop);
  };

  const setCurrentCrop = (c) => {
    setCurrentCropState(c);
    persistSession(token, user, profile, farm, c);
  };

  // Safe watchdog: Never let isLoading remain true for more than 2 seconds
  useEffect(() => {
    if (!isLoading) return;
    const timer = setTimeout(() => {
      setIsLoading(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, [isLoading]);

  // Revalidate or restore user session in background
  useEffect(() => {
    let isMounted = true;
    purgeLegacyLocalAuthRegistry();

    const fetchUser = async () => {
      const activeToken = token || localStorage.getItem('krishi_token');
      const activeRefresh = localStorage.getItem('fasal_refresh_token') || safeParse('fasal_user_session')?.refreshToken;
      if (!activeToken && !activeRefresh) {
        if (isMounted) setIsLoading(false);
        return;
      }

      const cachedUser = user || safeParse('krishi_user');
      // Disallow client-side admin demo bypass
      if (cachedUser?.role === 'admin' && String(activeToken || '').startsWith('krishi_demo_jwt_token_')) {
        persistSession(null, null, null, null, null, null);
        if (isMounted) {
          setToken(null);
          setUserState(null);
          setIsLoading(false);
        }
        return;
      }

      const isDemoSession = activeToken && (activeToken.startsWith('krishi_demo_jwt_token_') || !!localStorage.getItem('krishi_demo_role'));

      if (!cachedUser && isDemoSession) {
        const role = localStorage.getItem('krishi_demo_role') === 'expert' ? 'expert' : 'farmer';
        const fallbackUser = role === 'expert' ? MOCK_EXPERT_USER : MOCK_FARMER_USER;
        if (isMounted) {
          setUserState(fallbackUser);
          setProfileState(MOCK_PROFILE);
          setFarmState(MOCK_FARM);
          setCurrentCropState(MOCK_CURRENT_CROP);
          persistSession(activeToken, fallbackUser, MOCK_PROFILE, MOCK_FARM, MOCK_CURRENT_CROP);
          setIsLoading(false);
        }
      }

      try {
        const res = await api.get('/auth/me');
        if (isMounted && res.data?.success && res.data?.user) {
          const freshToken = localStorage.getItem('krishi_token') || activeToken;
          setUserState(res.data.user);
          const uid = res.data.user.id || res.data.user._id;
          fetchSavedFields(uid).catch(() => {});

          if (res.data.profile) setProfileState(res.data.profile);
          if (res.data.farm) setFarmState(res.data.farm);
          if (res.data.currentCrop) setCurrentCropState(res.data.currentCrop);

          persistSession(
            freshToken,
            res.data.user,
            res.data.profile || profile,
            res.data.farm || farm,
            res.data.currentCrop || currentCrop
          );
        }
      } catch (error) {
        const status = error.response?.status;
        // Only invalidate session when backend explicitly rejects credentials (401/403);
        // keep cached session if offline/network error.
        if (status === 401 || status === 403) {
          persistSession(null, null, null, null, null, null);
          if (isMounted) {
            setToken(null);
            setUserState(null);
            setProfileState(null);
            setFarmState(null);
            setCurrentCropState(null);
          }
        } else {
          console.warn('[AuthContext] Offline/background session check note:', error.message);
          RecoveryManager.logDiagnostic({
            level: LogLevel.WARNING,
            module: 'Authentication',
            errorType: 'SESSION_BACKGROUND_CHECK',
            message: error.message || 'Background session note',
            status: 'PRESERVED_OFFLINE',
          });
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    fetchUser();

    return () => {
      isMounted = false;
    };
  }, []);

  const clearTransientActiveCaches = () => {
    setFarmState(null);
    setCurrentCropState(null);
    setProfileState(null);
    localStorage.removeItem('krishi_demo_role');
    localStorage.removeItem('krishi_active_field');
    localStorage.removeItem('active_farm_id');
    localStorage.removeItem('farm_data');
    localStorage.removeItem('krishi_farm');
    localStorage.removeItem('krishi_current_crop');
    localStorage.removeItem('krishi_crop_health_cache');
    localStorage.removeItem('krishi_dash_cache');
    localStorage.removeItem('krishi_farm_coords');
  };

  const formatAuthError = (error, defaultMsg) => {
    const respCode = error.response?.data?.code || error.code || 'UNKNOWN_ERROR';
    let errMsg = error.response?.data?.message || '';
    if (errMsg && (errMsg.includes('bufferCommands') || errMsg.includes('findOne') || errMsg.includes('initial connection'))) {
      errMsg = defaultMsg;
    } else if (!errMsg) {
      if (error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
        errMsg = 'Server response timed out. The server may be waking up, please try again.';
      } else if (error.message?.includes('Network Error') || !error.response) {
        errMsg = 'Network error. Please check your internet connection and backend availability.';
      } else {
        errMsg = defaultMsg;
      }
    }
    return { success: false, code: respCode, message: errMsg };
  };

  const applyAuthenticatedSession = async (data) => {
    const newToken = data.accessToken || data.token;
    const newRefreshToken = data.refreshToken || null;
    const newUser = data.user;
    const uid = newUser?.id || newUser?._id;

    clearTransientActiveCaches();

    let restoredProfile = data.profile || null;
    let restoredFarm = data.farm || null;
    let restoredCrop = data.currentCrop || null;

    setToken(newToken);
    setUserState(newUser);
    if (restoredProfile) setProfileState(restoredProfile);
    if (restoredCrop) setCurrentCropState(restoredCrop);

    if (newUser?.role === 'farmer') {
      try {
        const userFields = await fetchSavedFields(uid);
        if (Array.isArray(userFields) && userFields.length > 0) {
          const activeId = getActiveFarmId(uid);
          const targetFarm = (activeId && userFields.find(f => f.id === activeId || f._id === activeId)) || userFields[0];
          activateFarm(targetFarm.id || targetFarm._id, uid);
          restoredFarm = targetFarm;
          if (targetFarm.crop) {
            restoredCrop = { name: targetFarm.crop, cropName: targetFarm.crop };
            setCurrentCropState(restoredCrop);
          }
        }
      } catch (err) {
        console.warn('[AuthContext] Field restore note:', err.message);
      }
    }

    setFarmState(restoredFarm);
    persistSession(newToken, newUser, restoredProfile, restoredFarm, restoredCrop, newRefreshToken);
    refreshUser().catch(() => {});
    return newUser;
  };

  const login = async (phone, password, rememberMe = true) => {
    const cleanPhone = sanitize10DigitPhone(phone);
    try {
      const res = await api.post('/auth/login', { phone: cleanPhone, password, rememberMe });
      if (res.data?.success && res.data?.user) {
        const newUser = await applyAuthenticatedSession(res.data);
        return { success: true, user: newUser };
      }
      return { success: false, code: res.data?.code, message: res.data?.message || 'Login failed.' };
    } catch (error) {
      return formatAuthError(error, 'Invalid mobile number or password.');
    }
  };

  const adminLogin = async (phone, password) => {
    const cleanPhone = sanitize10DigitPhone(phone);
    try {
      const res = await api.post('/auth/admin/login', { phone: cleanPhone, password });
      if (res.data?.success && res.data?.user?.role === 'admin') {
        const newUser = await applyAuthenticatedSession(res.data);
        return { success: true, user: newUser };
      }
      return { success: false, code: res.data?.code, message: res.data?.message || 'Administrator authentication failed.' };
    } catch (error) {
      return formatAuthError(error, 'Invalid administrator credentials.');
    }
  };

  const register = async (formData) => {
    const cleanPhone = sanitize10DigitPhone(formData?.phone);
    // Force role to farmer on client as well (server also enforces this)
    const { role: _ignoredRole, ...safeFields } = formData || {};
    const regPayload = { ...safeFields, phone: cleanPhone, role: 'farmer' };

    try {
      const res = await api.post('/auth/register', regPayload);
      if (res.data?.success && res.data?.user) {
        const newUser = await applyAuthenticatedSession(res.data);
        return { success: true, user: newUser };
      }
      return { success: false, code: res.data?.code, message: res.data?.message || 'Registration failed.' };
    } catch (error) {
      return formatAuthError(error, 'Unable to create your account right now. Please try again.');
    }
  };

  const demoLogin = async (role = 'farmer') => {
    if (role === 'admin') {
      return {
        success: false,
        code: 'ADMIN_DEMO_DISABLED',
        message: 'Administrator demo login is disabled. Use the Administrator Portal.',
      };
    }

    const effectiveRole = role === 'expert' ? 'expert' : 'farmer';
    try {
      const res = await api.post('/auth/demo-login', { role: effectiveRole });
      if (res.data?.success && res.data?.user) {
        localStorage.setItem('krishi_demo_role', effectiveRole);
        const newUser = await applyAuthenticatedSession(res.data);
        return { success: true, user: newUser };
      }
      return { success: false, message: res.data?.message || 'Demo login failed.' };
    } catch (error) {
      return formatAuthError(error, 'Demo login unavailable.');
    }
  };

  /**
   * Explicit Logout: Only triggered when the farmer explicitly taps the "Logout" button.
   * Clears session credentials on server and client, but NEVER deletes user accounts or farm data!
   */
  const logout = async () => {
    console.log('[AuthContext] Explicit logout requested by user');
    const currentToken = localStorage.getItem('krishi_token') || token;
    const refreshToken = localStorage.getItem('fasal_refresh_token') || safeParse('fasal_user_session')?.refreshToken;
    try {
      if (refreshToken || currentToken) {
        const activeBase = normalizeBackendApiUrl(api.defaults.baseURL || DEFAULT_PRODUCTION_API_URL);
        await axios.post(
          `${activeBase}/auth/logout`,
          { refreshToken },
          {
            headers: {
              'Content-Type': 'application/json',
              ...(currentToken ? { Authorization: `Bearer ${currentToken}` } : {}),
            },
            timeout: 6000,
          }
        );
      }
    } catch (e) {
      console.warn('[AuthContext] Backend logout notification note:', e.message);
    }

    persistSession(null, null, null, null, null, null);

    setToken(null);
    setUserState(null);
    setProfileState(null);
    setFarmState(null);
    setCurrentCropState(null);

    // Clear user-specific cached dashboard, health, and active field so next user sees a clean state
    try {
      const keysToRemove = [
        'krishi_active_field',
        'active_farm_id',
        'farm_data',
        'krishi_farm',
        'krishi_current_crop',
        'krishi_profile',
        'krishi_crop_health_cache',
        'krishi_dash_cache',
        'krishi_outbreak_cache',
        'krishi_recent_scans'
      ];
      keysToRemove.forEach(k => {
        localStorage.removeItem(k);
        sessionStorage.removeItem(k);
      });
    } catch (_) {}
  };

  const refreshUser = async () => {
    try {
      const res = await api.get('/auth/me');
      if (res.data.success) {
        if (res.data.user) setUserState(res.data.user);
        if (res.data.profile) setProfileState(res.data.profile);
        if (res.data.farm) setFarmState(res.data.farm);
        if (res.data.currentCrop) setCurrentCropState(res.data.currentCrop);

        const currentToken = localStorage.getItem('krishi_token') || token;
        persistSession(
          currentToken,
          res.data.user || user,
          res.data.profile || profile,
          res.data.farm || farm,
          res.data.currentCrop || currentCrop
        );
      }
    } catch (e) {
      console.warn('Error refreshing user details:', e.message);
    }
  };

  const updateCurrentCrop = (crop) => {
    setCurrentCrop(crop);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        profile,
        farm,
        currentCrop,
        isLoading,
        isAuthenticated: !!token && !!user,
        login,
        adminLogin,
        register,
        demoLogin,
        logout,
        refreshUser,
        updateCurrentCrop,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
