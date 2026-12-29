import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import api from '../services/api';
import CropCard from '../components/CropCard';
import WeatherWidget from '../components/WeatherWidget';
import ActionPlanChecklist from '../components/ActionPlanChecklist';
import VoiceReader from '../components/VoiceReader';
import QuickActionBtn from '../components/QuickActionBtn';
import {
  MOCK_PROFILE,
  MOCK_FARM,
  MOCK_CURRENT_CROP,
  MOCK_CROPS,
  MOCK_WEATHER,
  MOCK_OUTBREAKS,
  MOCK_ACTION_PLANS,
  MOCK_ALERTS,
  generateMockScanResult,
} from '../services/mockFallback';
import { 
  ScanLine, 
  Sparkles, 
  CloudSun, 
  Layers, 
  Bell, 
  ArrowRight, 
  ShieldAlert, 
  CheckCircle2, 
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  Calculator,
  Satellite,
  Building2,
  DollarSign,
  Radio,
  History,
  Clock,
  Activity,
  Check,
  Map
} from 'lucide-react';
import { fetchCropHistoryStats } from '../services/cropScanService';
import { 
  fetchMonitoringDashboardSummary,
  fetchFieldActions,
  updateActionStatus,
  triggerMonitoringRun
} from '../services/fieldMonitoringService';
import CropHealthCircle from '../components/CropHealthCircle';
import CropHealthModal from '../components/CropHealthModal';
import ShareFasalDrishti from '../components/ShareFasalDrishti';
import { 
  fetchLatestCropHealth, 
  fetchCropHealthSummary, 
  recalculateCropHealth,
  calculateCropHealth
} from '../services/cropHealthService';
import { 
  getActiveFarm, 
  getFarms, 
  activateFarm, 
  fetchSavedFields,
  getCurrentUserId 
} from '../services/fieldService';

const safeParse = (key) => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
};

const safeSet = (key, val) => {
  if (typeof window === 'undefined') return;
  try {
    if (val) localStorage.setItem(key, JSON.stringify(val));
  } catch (_) {}
};

const getInitialDashboardData = (user) => {
  const userId = user?.id || user?._id;
  const isDemo = (user?.phone === '9876543210' || user?.id === 'usr_farmer_demo_01' || userId === 'usr_farmer_demo_01') && user?.isDemo !== false;

  if (!isDemo) {
    const currentUid = userId || (typeof window !== 'undefined' ? getCurrentUserId() : null);
    const userFarms = typeof window !== 'undefined' ? getFarms(currentUid) : [];
    const activeFarm = typeof window !== 'undefined' ? getActiveFarm(currentUid) : null;
    const userFarm = activeFarm || (userFarms.length > 0 ? userFarms[0] : null);
    const userProfile = currentUid ? safeParse(`krishi_profile_${currentUid}`) : null;
    const savedCropDoc = currentUid ? safeParse(`krishi_current_crop_${currentUid}`) : null;
    const resolvedCropName = userFarm?.crop || savedCropDoc?.cropName || savedCropDoc?.name || '';
    const userCurrentCrop = resolvedCropName ? {
      name: resolvedCropName,
      cropName: resolvedCropName,
      stage: userFarm?.cropStage || savedCropDoc?.cropStage || 'Vegetative Stage'
    } : null;

    let initialScore = null;
    if (userFarm) {
      const h = calculateCropHealth(userFarm.id || 'default', {
        targetField: userFarm,
        farm: userFarm,
        currentCrop: userCurrentCrop,
        userId: currentUid,
        weatherData: safeParse(`krishi_weather_cache_${currentUid}`) || safeParse('krishi_weather_cache')
      });
      initialScore = h.healthScore;
    }

    if (user && userId) {
      const userCacheKey = `krishi_dash_cache_${userId}`;
      const cached = safeParse(userCacheKey);
      if (cached && (cached.farmer?.id === userId || cached.farmer?._id === userId)) {
        return {
          ...cached,
          farmer: { ...cached.farmer, name: user.name || cached.farmer?.name || 'Farmer', id: userId },
          farm: userFarm || cached.farm,
          currentCrop: userCurrentCrop || cached.currentCrop,
          crops: userCurrentCrop ? [userCurrentCrop] : (cached.crops || []),
          healthScore: initialScore ?? cached.healthScore
        };
      }
    }

    return {
      farmer: { id: currentUid, _id: currentUid, name: user?.name || 'Farmer', phone: user?.phone || '' },
      profile: userProfile || null,
      farm: userFarm || null,
      currentCrop: userCurrentCrop || null,
      crops: userCurrentCrop ? [userCurrentCrop] : [],
      healthScore: initialScore,
      pendingTasks: [],
      recentAnalyses: [],
      recentRecommendations: [],
      unreadAlerts: [],
    };
  }

  // Demo Persona (phone === '9876543210')
  const currentDemoUid = 'usr_farmer_demo_01';
  const demoActiveFarm = typeof window !== 'undefined' ? getActiveFarm(currentDemoUid) : null;
  const demoFarms = typeof window !== 'undefined' ? getFarms(currentDemoUid) : [];
  const activeDemoMappedFarm = demoActiveFarm || (demoFarms.length > 0 ? demoFarms[0] : null);

  const effectiveFarm = activeDemoMappedFarm || {
    ...MOCK_FARM,
    farmName: 'Kipm paddy',
    name: 'Kipm paddy',
    crop: 'Paddy',
    location: 'Sahajanwa, Gorakhpur, Uttar Pradesh, India',
  };

  const effectiveCrop = activeDemoMappedFarm ? {
    name: activeDemoMappedFarm.crop || 'Paddy',
    cropName: activeDemoMappedFarm.crop || 'Paddy',
    stage: activeDemoMappedFarm.cropStage || 'Vegetative Stage'
  } : {
    ...MOCK_CURRENT_CROP,
    cropName: 'Paddy',
    name: 'Paddy',
  };

  const effectiveHealthScore = activeDemoMappedFarm
    ? calculateCropHealth(activeDemoMappedFarm.id || 'default', {
        farm: activeDemoMappedFarm,
        currentCrop: effectiveCrop,
        userId: currentDemoUid,
        weatherData: safeParse('krishi_weather_cache') || MOCK_WEATHER
      }).healthScore
    : null;

  return {
    farmer: { name: user?.name || 'Hariom yadav' },
    profile: {
      ...MOCK_PROFILE,
      village: activeDemoMappedFarm?.village || 'Sahajanwa',
      district: activeDemoMappedFarm?.district || 'Gorakhpur',
      state: activeDemoMappedFarm?.state || 'Uttar Pradesh',
      location: activeDemoMappedFarm?.location || 'Sahajanwa, Gorakhpur, Uttar Pradesh, India',
    },
    farm: effectiveFarm,
    currentCrop: effectiveCrop,
    crops: [effectiveCrop],
    healthScore: effectiveHealthScore,
    pendingTasks: (MOCK_ACTION_PLANS?.tasks || []).filter((p) => !p.isCompleted),
    recentAnalyses: [generateMockScanResult('Paddy').data],
    recentRecommendations: [
      {
        _id: 'rec_01',
        query: 'Paddy health monitoring',
        aiResponse: 'Crop is in healthy tillering stage with optimal moisture.',
        createdAt: new Date().toISOString(),
      },
    ],
    unreadAlerts: MOCK_ALERTS,
  };
};

export default function FarmerDashboard({ setActiveTab }) {
  const { user } = useAuth();
  const { lang, t, tCrop, tStage, tSoil, tMoisture, tWeather } = useLanguage();
  
  const [dashboardData, setDashboardData] = useState(() => getInitialDashboardData(user));
  const [weatherData, setWeatherData] = useState(() => safeParse('krishi_weather_cache') || MOCK_WEATHER);
  const [mandiSpotlight, setMandiSpotlight] = useState(() => safeParse('krishi_mandi_cache') || null);
  const [outbreakAlerts, setOutbreakAlerts] = useState(() => safeParse('krishi_outbreak_cache') || MOCK_OUTBREAKS);
  const [historyStats, setHistoryStats] = useState(null);
  const [monitoringSummaries, setMonitoringSummaries] = useState([]);
  const [fieldActions, setFieldActions] = useState([]);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [isManualRunning, setIsManualRunning] = useState(false);
  const [loading, setLoading] = useState(false);

  // Real-Time Crop Health States: strictly user-isolated
  const [cropHealthData, setCropHealthData] = useState(() => {
    const currentUid = user?.id || user?._id || (typeof window !== 'undefined' ? getCurrentUserId() : null);
    const activeFarm = typeof window !== 'undefined' ? getActiveFarm(currentUid) : null;
    const userFarms = typeof window !== 'undefined' ? getFarms(currentUid) : [];
    const targetFarm = activeFarm || (userFarms.length > 0 ? userFarms[0] : null);

    if (targetFarm) {
      const targetCropName = targetFarm.crop || (currentUid ? safeParse(`krishi_current_crop_${currentUid}`)?.cropName : '') || '';
      return calculateCropHealth(targetFarm.id || 'default', {
        targetField: targetFarm,
        farm: targetFarm,
        currentCrop: targetCropName ? { name: targetCropName, cropName: targetCropName, stage: targetFarm.cropStage || 'Vegetative Stage' } : null,
        userId: currentUid,
        weatherData: safeParse(`krishi_weather_cache_${currentUid}`) || safeParse('krishi_weather_cache')
      });
    }

    const isDemo = (user?.phone === '9876543210' || user?.id === 'usr_farmer_demo_01') && user?.isDemo !== false;
    if (isDemo) {
      const initialDash = getInitialDashboardData(user);
      return calculateCropHealth('default', {
        farm: initialDash.farm,
        currentCrop: initialDash.currentCrop,
        recentAnalyses: initialDash.recentAnalyses,
        weatherData: safeParse('krishi_weather_cache') || MOCK_WEATHER
      });
    }

    return {
      hasField: false,
      healthScore: null,
      status: 'Insufficient Data',
      message: 'Welcome to Fasal Drishti! Add your first farm to begin.',
    };
  });
  const [healthFieldsSummary, setHealthFieldsSummary] = useState([]);
  const [selectedHealthFieldId, setSelectedHealthFieldId] = useState(null);
  const [isHealthModalOpen, setIsHealthModalOpen] = useState(false);
  const [isRecalculatingHealth, setIsRecalculatingHealth] = useState(false);

  const fetchDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const preUid = user?._id || user?.id || (typeof window !== 'undefined' ? getCurrentUserId() : '');
      const preActiveFarm = preUid ? getActiveFarm(preUid) : null;
      const requestedFieldId = selectedHealthFieldId || preActiveFarm?.id || preActiveFarm?._id || 'default';
      const activeCropQuery = String(preActiveFarm?.crop || dashboardData?.currentCrop?.cropName || 'Wheat').split('(')[0].trim();
      const normalizedMandiCrop = activeCropQuery && !activeCropQuery.includes('खाली') ? activeCropQuery : 'Wheat';
      const weatherParams = {};
      if (preActiveFarm?.latitude && preActiveFarm?.longitude) {
        weatherParams.latitude = preActiveFarm.latitude;
        weatherParams.longitude = preActiveFarm.longitude;
      } else if (preActiveFarm?.center?.lat && preActiveFarm?.center?.lng) {
        weatherParams.latitude = preActiveFarm.center.lat;
        weatherParams.longitude = preActiveFarm.center.lng;
      }
      if (preActiveFarm?.district) weatherParams.district = preActiveFarm.district;
      if (preActiveFarm?.state) weatherParams.state = preActiveFarm.state;

      const [
        dashRes, 
        weatherRes, 
        mandiRes, 
        outbreakRes, 
        historyRes, 
        monitoringRes,
        syncedFieldsRes,
        healthSummaryRes,
        latestHealthRes,
        actionsRes
      ] = await Promise.all([
        api.get('/farmer/dashboard'),
        api.get('/weather', { params: weatherParams }),
        api.get(`/mandi/prices?commodity=${encodeURIComponent(normalizedMandiCrop)}`),
        api.get('/tools/outbreaks'),
        fetchCropHistoryStats().catch(() => null),
        fetchMonitoringDashboardSummary().catch(() => []),
        (preUid ? fetchSavedFields(preUid).catch(() => []) : Promise.resolve([])),
        fetchCropHealthSummary().catch(() => []),
        fetchLatestCropHealth(requestedFieldId, {
          targetField: preActiveFarm || dashboardData?.farm,
          farm: preActiveFarm || dashboardData?.farm,
          currentCrop: preActiveFarm?.crop ? { name: preActiveFarm.crop, cropName: preActiveFarm.crop, stage: preActiveFarm.cropStage || '' } : dashboardData?.currentCrop,
          recentAnalyses: dashboardData?.recentAnalyses,
          weatherData
        }).catch(() => null),
        fetchFieldActions('all').catch(() => [])
      ]);

      const isDemo = (user?.phone === '9876543210' || user?.id === 'usr_farmer_demo_01') && user?.isDemo !== false;
      const currentUid = user?._id || user?.id || (typeof window !== 'undefined' ? getCurrentUserId() : '');
      const userFarms = currentUid ? getFarms(currentUid) : [];
      const hasUserFarms = userFarms.length > 0;
      const activeFarm = getActiveFarm(currentUid) || (hasUserFarms ? userFarms[0] : null);

      if (dashRes?.data?.success && dashRes.data?.data) {
        let respData = dashRes.data.data;
        if (currentUid && respData.currentCrop?.cropName) {
          safeSet(`krishi_current_crop_${currentUid}`, respData.currentCrop);
        }
        if (!isDemo && activeFarm) {
          const syncedCropName = activeFarm.crop || respData.currentCrop?.cropName || respData.currentCrop?.name || '';
          const syncedCropObj = syncedCropName ? {
            name: syncedCropName,
            cropName: syncedCropName,
            stage: activeFarm.cropStage || respData.currentCrop?.cropStage || 'Vegetative Stage'
          } : respData.currentCrop;
          respData = {
            ...respData,
            farm: { ...activeFarm, crop: syncedCropName || activeFarm.crop },
            currentCrop: syncedCropObj,
            crops: syncedCropObj ? [syncedCropObj] : (respData.crops || [])
          };
        } else if (!isDemo && !hasUserFarms && !respData.currentCrop) {
          respData = {
            ...respData,
            farm: null,
            currentCrop: null,
            crops: [],
            healthScore: null,
          };
        }
        setDashboardData(respData);
        safeSet(`krishi_dash_cache_${currentUid || 'anonymous'}`, respData);
      } else if (!isDemo && activeFarm && activeFarm.crop) {
        setDashboardData(prev => ({
          ...prev,
          farm: activeFarm,
          currentCrop: { name: activeFarm.crop, cropName: activeFarm.crop, stage: activeFarm.cropStage || 'Vegetative Stage' },
          crops: [{ name: activeFarm.crop, cropName: activeFarm.crop, stage: activeFarm.cropStage || 'Vegetative Stage' }]
        }));
      }
      if (weatherRes?.data?.success) {
        setWeatherData(weatherRes.data.data);
        safeSet('krishi_weather_cache', weatherRes.data.data);
      }
      if (mandiRes?.data?.success && Array.isArray(mandiRes.data?.data) && mandiRes.data.data.length > 0) {
        setMandiSpotlight(mandiRes.data.data[0]);
        safeSet('krishi_mandi_cache', mandiRes.data.data[0]);
      }
      if (outbreakRes?.data?.success) {
        setOutbreakAlerts(outbreakRes.data);
        safeSet('krishi_outbreak_cache', outbreakRes.data);
      }
      if (historyRes) {
        setHistoryStats(historyRes);
      }
      if (Array.isArray(monitoringRes)) {
        if (!isDemo && !hasUserFarms) {
          setMonitoringSummaries([]);
        } else {
          const cleanMonitoring = monitoringRes.filter(m => {
            if (!m) return false;
            const mn = (m.fieldName || '').toLowerCase();
            if (!isDemo && (m.fieldId === 'field_kipm_paddy_01' || mn.includes('kipm'))) {
              return userFarms.some(uf => uf.id === m.fieldId || uf._id === m.fieldId || uf.fieldName?.toLowerCase() === mn);
            }
            return true;
          });
          setMonitoringSummaries(cleanMonitoring);
        }
      }
      if (Array.isArray(actionsRes)) {
        if (!isDemo && !hasUserFarms) {
          setFieldActions([]);
        } else {
          setFieldActions(actionsRes);
        }
      }
      const effectiveWeather = weatherRes?.data?.success ? weatherRes.data.data : weatherData;
      const refreshedFarms = Array.isArray(syncedFieldsRes) && syncedFieldsRes.length > 0 ? syncedFieldsRes : userFarms;
      if (Array.isArray(healthSummaryRes)) {
        const cleanSummaries = healthSummaryRes.filter(f => {
          if (!f) return false;
          const n = (f.fieldName || f.name || '').toLowerCase();
          if (n.includes('plot a') && !n.includes('main wheat') && f.fieldId !== 'field_demo_01' && f._id !== 'field_demo_01') return false;
          if (!isDemo && (f.fieldId === 'field_kipm_paddy_01' || f._id === 'field_kipm_paddy_01' || n.includes('kipm'))) {
            return refreshedFarms.some(uf => uf.id === f.fieldId || uf._id === f.fieldId || uf.fieldName?.toLowerCase() === n);
          }
          return true;
        });
        if (cleanSummaries.length > 0) {
          setHealthFieldsSummary(cleanSummaries);
        } else if (refreshedFarms.length > 0) {
          const fallbackSummaries = refreshedFarms.map(f => {
            const h = calculateCropHealth(f.id || f._id, { targetField: f, userId: currentUid, weatherData: effectiveWeather });
            return {
              fieldId: f.id || f._id,
              fieldName: f.fieldName || f.name || 'Farm',
              crop: f.crop || h.crop || '',
              cropStage: f.cropStage || h.cropStage || '',
              location: f.location || '',
              healthScore: h.healthScore,
              insufficientData: h.insufficientData,
              assessmentStatus: h.assessmentStatus,
              status: h.status,
              statusHi: h.statusHi,
            };
          });
          setHealthFieldsSummary(fallbackSummaries);
        }
      }
      if (!isDemo && !hasUserFarms && !(latestHealthRes && latestHealthRes.hasField)) {
        setCropHealthData({
          hasField: false,
          insufficientData: true,
          assessmentStatus: 'insufficient_data',
          healthScore: null,
          status: 'Insufficient Data',
          statusHi: 'पर्याप्त डेटा उपलब्ध नहीं है',
          message: 'Welcome to Fasal Drishti! Add your first farm to begin.',
        });
      } else if (latestHealthRes && !latestHealthRes.fieldName?.toLowerCase()?.includes('plot a')) {
        setCropHealthData({ ...latestHealthRes, location: activeFarm?.location || latestHealthRes.location });
      } else if (activeFarm) {
        const computed = calculateCropHealth(activeFarm.id || 'default', {
          targetField: activeFarm,
          farm: activeFarm,
          currentCrop: activeFarm.crop ? { name: activeFarm.crop, cropName: activeFarm.crop, stage: activeFarm.cropStage || 'Vegetative Stage' } : null,
          userId: currentUid,
          weatherData
        });
        setCropHealthData(computed);
      }
    } catch (e) {
      console.warn('Dashboard background refresh note:', e.message);
    } finally {
      setLoading(false);
    }
  }, [selectedHealthFieldId]);

  // Re-sync dashboard state immediately when authenticated user changes
  useEffect(() => {
    const isDemo = (user?.phone === '9876543210' || user?.id === 'usr_farmer_demo_01') && user?.isDemo !== false;
    const newDash = getInitialDashboardData(user);
    setDashboardData(newDash);

    if (!isDemo) {
      const uid = user?.id || user?._id || getCurrentUserId();
      const userFarms = getFarms(uid);
      const activeFarm = getActiveFarm(uid) || (userFarms.length > 0 ? userFarms[0] : null);
      if (activeFarm) {
        const cName = activeFarm.crop || safeParse(`krishi_current_crop_${uid}`)?.cropName || '';
        const calculated = calculateCropHealth(activeFarm.id || 'default', {
          targetField: activeFarm,
          farm: activeFarm,
          currentCrop: cName ? { name: cName, cropName: cName, stage: activeFarm.cropStage || 'Vegetative Stage' } : null,
          userId: uid,
          weatherData
        });
        setCropHealthData(calculated);
      } else {
        setCropHealthData({
          hasField: false,
          healthScore: null,
          status: 'Insufficient Data',
          message: 'Welcome to Fasal Drishti! Add your first farm to begin.',
        });
        setMonitoringSummaries([]);
        setFieldActions([]);
        setHealthFieldsSummary([]);
      }
    }
  }, [user?.id, user?._id, weatherData]);

  // Instant real-time listener for mapped farm updates
  useEffect(() => {
    const handleFarmSync = (event) => {
      const currentUid = user?.id || user?._id || getCurrentUserId();
      const updatedFarm = event?.detail || getActiveFarm(currentUid);
      if (updatedFarm) {
        const isFarmEmpty = updatedFarm.fieldCondition === 'empty_field' || updatedFarm.fieldStatus === 'empty_field';
        setDashboardData(prev => ({
          ...prev,
          farm: updatedFarm,
          currentCrop: { 
            name: isFarmEmpty ? 'खाली खेत (Empty Field)' : (updatedFarm.crop || ''), 
            cropName: isFarmEmpty ? 'खाली खेत (Empty Field)' : (updatedFarm.crop || ''), 
            stage: isFarmEmpty ? 'Bare Soil / Post-Harvest' : (updatedFarm.cropStage || '') 
          },
          crops: [{ 
            name: isFarmEmpty ? 'खाली खेत (Empty Field)' : (updatedFarm.crop || ''), 
            cropName: isFarmEmpty ? 'खाली खेत (Empty Field)' : (updatedFarm.crop || ''), 
            stage: isFarmEmpty ? 'Bare Soil / Post-Harvest' : (updatedFarm.cropStage || '') 
          }]
        }));

        const syncedId = updatedFarm.id || updatedFarm._id || null;
        if (syncedId) setSelectedHealthFieldId(syncedId);
        const newHealth = calculateCropHealth(syncedId || 'default', {
          targetField: updatedFarm,
          farm: updatedFarm,
          currentCrop: { 
            name: updatedFarm.crop || '', 
            cropName: updatedFarm.crop || '', 
            stage: updatedFarm.cropStage || '' 
          },
          userId: currentUid,
          weatherData
        });
        setCropHealthData(newHealth);
      }
      fetchDashboard();
    };

    window.addEventListener('fasal_farm_updated', handleFarmSync);
    window.addEventListener('storage', handleFarmSync);
    window.addEventListener('focus', handleFarmSync);
    return () => {
      window.removeEventListener('fasal_farm_updated', handleFarmSync);
      window.removeEventListener('storage', handleFarmSync);
      window.removeEventListener('focus', handleFarmSync);
    };
  }, [user?.id, user?._id, weatherData, fetchDashboard]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const handleSelectHealthField = async (fieldId) => {
    setSelectedHealthFieldId(fieldId);
    const currentUid = user?.id || user?._id || getCurrentUserId();
    const activated = activateFarm(fieldId, currentUid);

    const targetFarm = activated || dashboardData?.farm;
    const targetCropName = activated?.crop || dashboardData?.currentCrop?.cropName || '';
    const targetCrop = activated && targetCropName
      ? { name: targetCropName, cropName: targetCropName, stage: activated.cropStage || 'Vegetative Stage' }
      : dashboardData?.currentCrop;

    // Instant dynamic recalculation for selected field
    const immediateData = calculateCropHealth(fieldId, {
      targetField: targetFarm,
      farm: targetFarm,
      currentCrop: targetCrop,
      userId: currentUid,
      weatherData
    });
    setCropHealthData(immediateData);

    if (activated && targetCrop) {
      setDashboardData(prev => ({
        ...prev,
        farm: activated,
        currentCrop: targetCrop,
        crops: [targetCrop]
      }));
    }

    try {
      const data = await fetchLatestCropHealth(fieldId, {
        targetField: targetFarm,
        farm: targetFarm,
        currentCrop: targetCrop,
        recentAnalyses: dashboardData?.recentAnalyses,
        weatherData
      });
      if (data && data.hasField !== undefined) {
        setCropHealthData(data);
      }
    } catch (err) {
      console.warn('Field health switch note:', err);
    }
  };

  const handleRecalculateHealth = async () => {
    setIsRecalculatingHealth(true);
    try {
      const updated = await recalculateCropHealth(selectedHealthFieldId || 'default', {
        farm: dashboardData?.farm,
        currentCrop: dashboardData?.currentCrop,
        recentAnalyses: dashboardData?.recentAnalyses,
        weatherData
      });
      if (updated && updated.hasField !== undefined) {
        setCropHealthData(updated);
      }
      fetchCropHealthSummary().then(res => {
        if (Array.isArray(res) && res.length > 0) {
          const clean = res.filter(f => {
            const n = (f.fieldName || f.name || '').toLowerCase();
            return !n.includes('plot a') && !n.includes('main wheat') && f.fieldId !== 'field_demo_01' && f._id !== 'field_demo_01';
          });
          setHealthFieldsSummary(clean);
        }
      });
    } catch (err) {
      console.error('Recalculate error:', err);
    } finally {
      setIsRecalculatingHealth(false);
    }
  };

  const handleToggleTask = async (taskId) => {
    try {
      await api.put(`/action-plans/${taskId}/toggle`);
      fetchDashboard();
    } catch (e) {
      console.error('Error toggling task:', e);
    }
  };

  const handleCompleteAction = async (actionId) => {
    try {
      setActionLoadingId(actionId);
      await updateActionStatus(actionId, 'completed', 'Action completed by farmer from dashboard');
      const updated = await fetchFieldActions('all').catch(() => []);
      setFieldActions(updated);
      await fetchDashboard();
    } catch (err) {
      console.error('Action completion error:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRunAllMonitoring = async () => {
    if (isManualRunning) return;
    try {
      setIsManualRunning(true);
      if (monitoringSummaries.length > 0) {
        await Promise.all(
          monitoringSummaries.map(f => triggerMonitoringRun(f.fieldId).catch(() => null))
        );
      }
      await fetchDashboard();
    } catch (err) {
      console.warn('Manual monitoring run error:', err);
    } finally {
      setIsManualRunning(false);
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.greetingMorning');
    if (hour < 17) return t('dashboard.greetingAfternoon');
    return t('dashboard.greetingEvening');
  };

  if (loading && !dashboardData) {
    return (
      <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-4">
        <div className="h-20 bg-slate-200 animate-pulse rounded-3xl"></div>
        <div className="h-44 bg-slate-200 animate-pulse rounded-3xl"></div>
        <div className="h-32 bg-slate-200 animate-pulse rounded-3xl"></div>
      </div>
    );
  }

  const { farmer, profile, farm, currentCrop, pendingTasks, recentAnalyses, recentRecommendations, summary } = dashboardData || {};

  const farmLocation = farm?.location || [farm?.village, farm?.district, farm?.state].filter(Boolean).join(', ') || [profile?.village, profile?.district, profile?.state].filter(Boolean).join(', ') || 'Prayagraj, Uttar Pradesh';
  const farmArea = farm?.areaAcres || farm?.farmArea || farm?.farmSize || '2.5';
  const soilType = farm?.soilType || 'Alluvial Soil';
  const farmDisplayName = farm?.name || farm?.fieldName || farm?.farmName || (lang === 'hi' ? 'मेरा खेत' : 'My Farm');

  return (
    <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-3 sm:py-5 space-y-3.5 sm:space-y-5 pb-28 md:pb-10 overflow-x-hidden">
      
      {/* 1. Brand & Farmer Header Banner */}
      <div className="bg-gradient-to-r from-[#14532d] via-[#166534] to-[#15803d] text-white p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl shadow-sm border border-emerald-600/30 flex items-center justify-between gap-2.5 relative overflow-hidden w-full max-w-full">
        <div className="relative z-10 flex items-center gap-2.5 sm:gap-4 min-w-0 flex-1">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white border border-white/25 flex items-center justify-center p-0.5 shrink-0 shadow-inner overflow-hidden">
            <img
              src="./logo.png"
              alt="Fasal Drishti Logo"
              className="w-full h-full object-contain rounded-lg sm:rounded-xl"
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="font-extrabold text-[12px] sm:text-xs tracking-wider text-emerald-300 uppercase flex items-center gap-1">
                <span>🌱</span>
                <span>FASAL DRISHTI</span>
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider bg-white/20 px-2.5 py-0.5 rounded-full backdrop-blur-xs">
                {farm && (farm.name || farm.fieldName || farm.farmName)
                  ? (farm.fieldCondition === 'empty_field' || farm.fieldStatus === 'empty_field'
                    ? 'MAPPED FARM · EMPTY FIELD'
                    : (farm.fieldCondition === 'harvest_suspected' ? 'MAPPED FARM · HARVEST SUSPECTED' : 'Mapped Farm'))
                  : (lang === 'hi' ? 'खेत नहीं जुड़ा' : 'Unmapped')}
              </span>
            </div>
            <h2 className="text-base sm:text-2xl font-black tracking-tight leading-snug truncate">
              {getGreeting()}
            </h2>
            {farm && (farm.name || farm.fieldName || farm.farmName) ? (
              <div className="mt-1 space-y-0.5">
                <p className="text-xs sm:text-sm text-emerald-100 font-bold truncate">
                  {farmDisplayName} · {farmLocation}
                </p>
                <p className="text-[11px] sm:text-xs text-emerald-200/90 font-medium truncate">
                  {farmArea} Acres · {soilType}
                  {(farm.fieldCondition === 'empty_field' || farm.fieldStatus === 'empty_field')
                    ? ' · खाली खेत (कटाई पूर्ण)'
                    : (farm.fieldCondition === 'harvest_suspected' ? ' · कटाई संभावित' : '')}
                </p>
              </div>
            ) : (
              <p className="text-[11px] sm:text-xs text-emerald-200/90 font-medium truncate mt-0.5">
                <button
                  onClick={() => setActiveTab('field-mapping')}
                  className="underline hover:text-white transition"
                >
                  {lang === 'hi' ? 'शुरू करने के लिए अपना पहला खेत जोड़ें →' : 'Add your first farm to begin →'}
                </button>
              </p>
            )}
          </div>
        </div>

        <button
          onClick={fetchDashboard}
          className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-white/15 hover:bg-white/25 text-white backdrop-blur-xs transition active:rotate-180 flex items-center justify-center shrink-0 shadow-2xs"
          title={lang === 'hi' ? 'डैशबोर्ड रीफ्रेश करें' : 'Refresh Dashboard'}
        >
          <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
      </div>

      {/* 2. HOMEPAGE HERO — LARGE CROP HEALTH CIRCLE */}
      <CropHealthCircle
        healthData={cropHealthData}
        fieldsSummary={healthFieldsSummary}
        selectedFieldId={selectedHealthFieldId}
        fallbackLocation={farmLocation}
        onSelectField={handleSelectHealthField}
        onOpenDetails={() => setIsHealthModalOpen(true)}
        onRefresh={handleRecalculateHealth}
        onAddField={() => setActiveTab('field-mapping')}
        isRefreshing={isRecalculatingHealth}
      />

      {/* 3. AUTONOMOUS CONTINUOUS MONITORING STATUS BANNER */}
      <div className="bg-slate-900 text-white rounded-2xl p-4 border border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 font-bold shrink-0">
            <Activity className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className={`w-2 h-2 rounded-full ${monitoringSummaries.length > 0 ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'}`} />
              <h4 className="font-extrabold text-xs sm:text-sm text-white uppercase tracking-wider">
                {t('dashboard.autonomousMonitoring')}
              </h4>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full border border-emerald-500/30 font-bold">
                {monitoringSummaries.length > 0
                  ? `${monitoringSummaries.length} ${t('dashboard.plotsActive')}`
                  : (lang === 'hi' ? 'कोई सक्रिय प्लॉट नहीं' : '0 Plots Active')}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5 flex flex-wrap items-center gap-2">
              {monitoringSummaries.length > 0 ? (
                <>
                  <span>{t('dashboard.lastCheckedToday')}</span>
                  <span>•</span>
                  <span>{t('dashboard.nextCheckIn6h')}</span>
                  <span>•</span>
                  <span className="text-emerald-300 font-semibold">{t('dashboard.dataSourceSummary')}</span>
                </>
              ) : (
                <span>
                  {lang === 'hi'
                    ? 'निगरानी शुरू करने के लिए अपने खेत को मैप करें।'
                    : 'Map your field to activate autonomous monitoring.'}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleRunAllMonitoring}
            disabled={isManualRunning}
            className="w-full sm:w-auto px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isManualRunning ? 'animate-spin' : ''}`} />
            <span>{isManualRunning ? t('dashboard.checking') : t('dashboard.runCheckNow')}</span>
          </button>
        </div>
      </div>

      {/* 4. ⚠️ WHAT NEEDS ACTION? (CLOSED-LOOP PROBLEM -> ACTION -> RESULT LOOP) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="text-base">⚠️</span>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 uppercase tracking-wide">
                {t('dashboard.whatNeedsAction')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {lang === 'hi'
                  ? 'स्वतः पहचानी गई समस्याएं एवं समाधान (कार्रवाई के बाद स्वचालित सत्यापन)'
                  : 'Proactively detected issues with closed-loop verification'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setActiveTab('field-monitoring')}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1"
          >
            <span>{t('dashboard.viewAllFields')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Dynamic Action Items Feed */}
        {fieldActions && fieldActions.length > 0 ? (
          <div className="space-y-3">
            {fieldActions.map((item) => {
              const isResolved = item.resolutionStatus === 'resolved' || item.status === 'resolved';
              const isVerifying = item.resolutionStatus === 'verifying';
              const isUrgent = item.severity === 'critical' || item.severity === 'high';

              return (
                <div
                  key={item._id}
                  className={`rounded-2xl p-4 sm:p-5 border transition shadow-xs ${
                    isResolved
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : isUrgent
                      ? 'bg-red-50/60 border-red-200'
                      : 'bg-amber-50/60 border-amber-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                          isResolved
                            ? 'bg-emerald-600 text-white'
                            : isUrgent
                            ? 'bg-red-600 text-white'
                            : 'bg-amber-600 text-white'
                        }`}>
                          {isResolved
                            ? t('farm.problemResolved')
                            : isUrgent
                            ? t('farm.urgentAction')
                            : t('farm.attention')}
                        </span>
                        <span className="font-bold text-xs text-slate-800">
                          {item.fieldName || t('farm.mainField')} • {tCrop(item.crop)}
                        </span>
                        <span className="text-[10px] text-slate-500 font-medium">
                          {item.dataSource || '🛰️ Satellite + 🌦️ Weather'}
                        </span>
                      </div>

                      {/* Problem Statement (WHAT) */}
                      <h4 className="font-extrabold text-sm sm:text-base text-slate-900 leading-snug">
                        {lang === 'hi' ? item.problemDescriptionHi || item.problemDescription : item.problemDescription}
                      </h4>

                      {/* Evidence / Reason (WHY) */}
                      {(item.evidenceHi || item.evidence) && (
                        <p className="text-xs text-slate-600 leading-relaxed">
                          <strong>{t('dashboard.why')} </strong>
                          {lang === 'hi' ? item.evidenceHi || item.evidence : item.evidence}
                        </p>
                      )}

                      {/* Recommended Action (ACTION) */}
                      <div className="p-3 rounded-xl bg-white/90 border border-slate-200/80 text-xs text-slate-800 space-y-1 mt-2">
                        <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                          <span>👉</span>
                          <span>{t('dashboard.actionRequired')}</span>
                        </div>
                        <p className="font-medium leading-relaxed">
                          {lang === 'hi' ? item.recommendedActionHi || item.recommendedAction : item.recommendedAction}
                        </p>
                      </div>

                      {/* Verification / Resolution Feedback Note */}
                      {isVerifying && (
                        <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-xs font-semibold flex items-center gap-2">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-600" />
                          <span>
                            {lang === 'hi'
                              ? 'कार्रवाई दर्ज की गई। अगले निगरानी चक्र में स्थिति सुधरने का सत्यापन होगा।'
                              : 'Action completed. Autonomous engine is monitoring for soil/crop recovery.'}
                          </span>
                        </div>
                      )}

                      {isResolved && (
                        <div className="p-2.5 rounded-xl bg-emerald-100/80 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                          <span>
                            {lang === 'hi'
                              ? 'सत्यापित: मिट्टी में नमी सामान्य स्तर पर वापस आ गई है।'
                              : 'Verified: Soil moisture and vegetative indicators restored to optimal range.'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Action Execution Button (Closed-Loop) */}
                    <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0 pt-2 sm:pt-0">
                      {!isResolved && !isVerifying && (
                        <button
                          onClick={() => handleCompleteAction(item._id)}
                          disabled={actionLoadingId === item._id}
                          className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-black text-xs transition shadow-sm flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {actionLoadingId === item._id ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {item.actionType === 'irrigation'
                              ? t('common.markIrrigationDone')
                              : t('common.markDone')}
                          </span>
                        </button>
                      )}

                      <button
                        onClick={() => {
                          if (typeof window !== 'undefined' && item.fieldId) {
                            window.location.hash = `#/field-monitoring?fieldId=${item.fieldId}`;
                          }
                          setActiveTab('field-monitoring');
                        }}
                        className="px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition flex items-center gap-1"
                      >
                        <span>{t('common.viewField')}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Default Healthy State when no issues detected */
          <div className="rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border border-emerald-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold text-xl shrink-0">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-emerald-200/80 text-emerald-900 text-[10px] font-extrabold uppercase">
                    {t('dashboard.allFieldsHealthy')}
                  </span>
                </div>
                <h4 className="font-extrabold text-xs sm:text-sm text-slate-900 mt-0.5">
                  {lang === 'hi'
                    ? 'वर्तमान में किसी आपातकालीन कार्रवाई की आवश्यकता नहीं है।'
                    : 'No critical field actions required today.'}
                </h4>
                <p className="text-[11px] text-slate-600">
                  {lang === 'hi'
                    ? 'मिट्टी की नमी और फसल वृद्धि सामान्य सीमा में है। उपग्रह व मौसम निगरानी स्वतः जारी है।'
                    : 'Moisture reserves, canopy vigor, and weather parameters are within optimal ranges.'}
                </p>
              </div>
            </div>

            <button
              onClick={() => setActiveTab('field-monitoring')}
              className="hidden sm:flex px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-emerald-800 border border-emerald-300 text-xs font-bold items-center gap-1.5 transition shadow-2xs"
            >
              <span>{t('dashboard.telemetry')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 5. 8 Quick Action Power Buttons Grid (Moved up for instant farmer access) */}
      <div>
        <div className="flex items-center justify-between mb-2.5 px-1">
          <h3 className="font-extrabold text-sm text-slate-900">
            {t('dashboard.quickActions', 'त्वरित सेवाएं')}
          </h3>
          <span className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider">
            {t('appTagline', 'From Space to Soil')}
          </span>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
          <QuickActionBtn
            icon={ScanLine}
            title={t('nav.diagnose')}
            subtitle={t('common.takePhoto')}
            onClick={() => setActiveTab('diagnose')}
            color="emerald"
          />
          <QuickActionBtn
            icon={Sparkles}
            title={t('nav.advice')}
            subtitle={t('swar.name')}
            onClick={() => setActiveTab('advice')}
            color="amber"
          />
          <QuickActionBtn
            icon={TrendingUp}
            title={t('nav.mandi')}
            subtitle={t('mandi.modalPrice')}
            onClick={() => setActiveTab('mandi')}
            color="teal"
          />
          <QuickActionBtn
            icon={Calculator}
            title={t('dashboard.fertilizer')}
            subtitle={t('dashboard.npkCalc')}
            onClick={() => setActiveTab('fertilizer')}
            color="emerald"
          />
          <QuickActionBtn
            icon={Satellite}
            title={t('dashboard.satellite')}
            subtitle={t('dashboard.ndviRadar')}
            onClick={() => setActiveTab('satellite')}
            color="blue"
          />
          <QuickActionBtn
            icon={Building2}
            title={t('dashboard.schemes')}
            subtitle={t('dashboard.subsidies')}
            onClick={() => setActiveTab('schemes')}
            color="amber"
          />
          <QuickActionBtn
            icon={CloudSun}
            title={t('dashboard.weather')}
            subtitle={t('dashboard.fiveDay')}
            onClick={() => setActiveTab('weather')}
            color="blue"
          />
          <QuickActionBtn
            icon={ShieldAlert}
            title={t('dashboard.outbreak')}
            subtitle={t('dashboard.radar')}
            onClick={() => setActiveTab('outbreak')}
            color="purple"
          />
        </div>
      </div>

      {/* 4. Agro-Weather Forecast (Directly visible near top) */}
      <WeatherWidget
        weatherData={weatherData}
        onSeeFullForecast={() => setActiveTab('weather')}
      />

      {/* 5. Upcoming Tasks & Action Plan */}
      <ActionPlanChecklist
        tasks={pendingTasks}
        onToggleTask={handleToggleTask}
        onSeeAllTasks={() => setActiveTab('plans')}
      />

      {/* 6. Recent AI Crop Scans */}
      {recentAnalyses && recentAnalyses.length > 0 && (
        <div className="agri-card p-5 bg-white border-slate-200">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-bold text-slate-900 text-sm">{t('dashboard.recentAnalyses')}</h4>
            <button
              onClick={() => setActiveTab('insights')}
              className="text-xs font-semibold text-agri-700 hover:text-agri-800 flex items-center gap-1"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>{t('nav.insights')}</span>
            </button>
          </div>

          <div className="space-y-3">
            {recentAnalyses.map((item) => (
              <div
                key={item._id || item.id || Math.random()}
                onClick={() => setActiveTab('diagnose')}
                className="p-3 rounded-xl border border-slate-100 bg-slate-50/60 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer transition"
              >
                <div className="flex items-center gap-3">
                  <img
                    src={item.imageUrl || 'https://images.unsplash.com/photo-1592417817098-8f3d6eb22509?w=300&auto=format&fit=crop&q=80'}
                    alt={item.cropName || item.crop || 'Crop'}
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                    onError={(e) => {
                      e.target.src = 'https://images.unsplash.com/photo-1592417817098-8f3d6eb22509?w=300&auto=format&fit=crop&q=80';
                    }}
                  />
                  <div>
                    <h5 className="font-bold text-xs text-slate-900">
                      {lang === 'hi' ? (item.detectedProblemHi || item.diseaseHi || 'अगेती झुलसा') : (item.detectedProblem || item.disease || 'Early Blight')}
                    </h5>
                    <p className="text-[11px] text-slate-500">
                      {item.cropName || item.crop || 'Tomato'} • {item.confidence || '94.6%'} Confidence
                    </p>
                  </div>
                </div>

                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${
                  item.severity === 'Critical' || item.severity === 'High'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}>
                  {item.severity}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7. Other existing sections: Live Field Mapping, Mandi & Satellite Live Tickers Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        
        {/* Field Intelligence Spotlight */}
        <div 
          onClick={() => setActiveTab('field-mapping')}
          className="agri-card p-3.5 bg-gradient-to-r from-emerald-950 to-[#12381F] text-white border-emerald-700/60 shadow-sm cursor-pointer hover:border-emerald-400 transition"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
              <Map className="w-3 h-3" />
              Field Intelligence
            </span>
            <span className="text-[9px] bg-emerald-500/30 text-emerald-300 border border-emerald-400/40 font-bold px-2 py-0.5 rounded-full">
              GPS Spatial ✓
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <div>
              <h5 className="font-bold text-xs">Farm Boundary & Crop Area</h5>
              <p className="text-[11px] text-emerald-200/80">Satellite Map & Live Polygon</p>
            </div>
            <span className="text-xs font-bold text-emerald-300 underline">Map →</span>
          </div>
        </div>

        {/* Mandi Spotlight */}
        <div 
          onClick={() => setActiveTab('mandi')}
          className="agri-card p-3.5 bg-gradient-to-r from-emerald-900 to-slate-900 text-white border-emerald-700/50 shadow-sm cursor-pointer hover:border-emerald-400 transition"
        >
          {mandiSpotlight ? (
            <>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  {t('dashboard.mandiSpotlight')}
                </span>
                <span className="text-[9px] bg-emerald-500/30 text-emerald-300 border border-emerald-400/40 font-bold px-2 py-0.5 rounded-full">
                  Govt Data ✓
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <div>
                  <h5 className="font-bold text-xs">{mandiSpotlight.commodityHi || mandiSpotlight.commodity} ({mandiSpotlight.market})</h5>
                  <p className="text-[11px] text-emerald-200/80">Range: ₹{mandiSpotlight.minPrice} - ₹{mandiSpotlight.maxPrice}</p>
                </div>
                <div className="text-right">
                  <span className="text-lg font-black text-amber-300">₹{mandiSpotlight.modalPrice}</span>
                  <span className="text-[10px] text-emerald-300 block">/ Quintal</span>
                </div>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-between py-1">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300 flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" />
                  {t('dashboard.mandiSpotlight')}
                </span>
                <p className="text-xs font-bold text-white mt-0.5">Live APMC Mandi Rates</p>
                <p className="text-[10px] text-emerald-300/80">Official Government of India Data</p>
              </div>
              <span className="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-xl">
                View Rates →
              </span>
            </div>
          )}
        </div>

        {/* Outbreak Radar Alert Badge */}
        <div 
          onClick={() => setActiveTab('outbreak')}
          className="agri-card p-3.5 bg-gradient-to-r from-rose-950 to-slate-900 text-white border-rose-800/50 shadow-sm cursor-pointer hover:border-rose-400 transition"
        >
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-300 flex items-center gap-1">
              <Radio className="w-3 h-3 animate-ping" />
              {t('dashboard.pestWarning')}
            </span>
            <span className="text-[10px] bg-red-600 text-white font-bold px-2 py-0.5 rounded-full">
              {outbreakAlerts?.activeAlertsCount || 3} Detected
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <div>
              <h5 className="font-bold text-xs">Fall Armyworm & Mildew</h5>
              <p className="text-[11px] text-rose-200/80">8-14 km away in Gorakhpur Block</p>
            </div>
            <span className="text-xs font-bold text-rose-300 underline">View Radar →</span>
          </div>
        </div>

      </div>

      {/* Today's Smart Advice Banner */}
      <div className="agri-card p-4 sm:p-5 bg-gradient-to-br from-amber-500/10 via-white to-emerald-500/10 border-amber-200 shadow-sm relative">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-400 text-white flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="font-extrabold text-sm text-slate-900">
                  {t('dashboard.todaySmartAdvice')}
                </h4>
                <span className="text-[10px] bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded-full">
                  {currentCrop?.cropName || 'Tomato'} Advisory
                </span>
              </div>
              <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                {lang === 'hi'
                  ? 'फूल आने की अवस्था में 19:19:19 और सूक्ष्म पोषक तत्वों का सुबह छिड़काव करें। कल बारिश की संभावना के कारण आज भारी सिंचाई से बचें।'
                  : 'Foliar spray of NPK 19:19:19 (5g/L) recommended today during cool morning hours. Avoid heavy flood irrigation due to expected rain tomorrow.'}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-3 pt-3 border-t border-amber-100 flex items-center justify-between flex-wrap gap-2">
          <VoiceReader
            textToRead="Foliar spray of NPK 19 19 19 recommended today during cool morning hours. Avoid heavy flood irrigation due to expected rain tomorrow."
            textToReadHi="फूल आने की अवस्था में 19 19 19 और सूक्ष्म पोषक तत्वों का सुबह छिड़काव करें। कल बारिश की संभावना के कारण आज भारी सिंचाई से बचें।"
          />
          <button
            onClick={() => setActiveTab('advice')}
            className="text-xs font-bold text-amber-900 hover:text-amber-950 flex items-center gap-1"
          >
            <span>{t('dashboard.askAdvisor')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* MY FIELD MONITORING (AUTONOMOUS CONTINUOUS MONITORING) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="text-base">🛰️</span>
            <div>
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900">
                {t('dashboard.myFieldMonitoring')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {lang === 'hi'
                  ? 'उपग्रह एवं पर्यावरण आधारित निरंतर स्वतः निगरानी'
                  : 'Autonomous continuous satellite & environmental telemetry'}
              </p>
            </div>
          </div>
          <button
            onClick={() => setActiveTab('field-monitoring')}
            className="text-xs font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1"
          >
            <span>{t('dashboard.fullTelemetry')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {monitoringSummaries.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {monitoringSummaries.map((f) => (
              <div
                key={f.fieldId}
                className="bg-white rounded-3xl p-5 border border-slate-200 shadow-sm hover:shadow-md transition space-y-4"
              >
                {/* Field Header */}
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h4 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-1.5">
                      <span>🌾</span>
                      <span>{f.fieldName}</span>
                    </h4>
                    <p className="text-xs text-slate-500">
                      {f.crop} • {f.area ? `${f.area} ${f.areaUnit}` : 'Surveyed Plot'} • {f.cropStage}
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold uppercase tracking-wide">
                    {f.cropHealth || 'Healthy'}
                  </span>
                </div>

                {/* 6 Mini Indicator Badges */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 block mb-0.5">🌱 CROP HEALTH</span>
                    <strong className="text-slate-900 block truncate">{f.cropHealth} ({f.healthScore}/100)</strong>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 block mb-0.5">💧 MOISTURE</span>
                    <strong className="text-slate-900 block truncate">
                      {tMoisture(f.moistureStatus)}
                    </strong>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 block mb-0.5">🌧 RAIN FORECAST</span>
                    <strong className="text-slate-900 block truncate">{f.rainForecast || 0}mm ({f.rainProbability || 0}%)</strong>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 block mb-0.5">🚜 IRRIGATION</span>
                    <strong className={f.irrigationRecommendation === 'Recommended' ? 'text-rose-600 block truncate' : 'text-emerald-700 block truncate'}>
                      {lang === 'hi'
                        ? (f.irrigationRecommendation === 'Recommended' ? 'सिंचाई आवश्यक' : 'आज जरूरत नहीं')
                        : f.irrigationRecommendation}
                    </strong>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 block mb-0.5">🌿 NUTRIENTS</span>
                    <strong className="text-slate-900 block truncate">
                      {lang === 'hi' ? f.nutrientStatusHi : f.nutrientStatus}
                    </strong>
                  </div>

                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 block mb-0.5">🦠 DISEASE RISK</span>
                    <strong className="text-slate-900 block truncate">{f.diseaseRisk || 'Low'} Risk</strong>
                  </div>
                </div>

                {/* Footer Action */}
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-[10px] text-slate-400">
                    {f.lastSatelliteObservation
                      ? `Sentinel-2: ${f.lastSatelliteObservation}`
                      : 'Sentinel-2 Revisit Monitoring Active'}
                  </span>
                  <button
                    onClick={() => {
                      if (typeof window !== 'undefined') {
                        window.location.hash = `#/field-monitoring?fieldId=${f.fieldId}`;
                      }
                      setActiveTab('field-monitoring');
                    }}
                    className="text-xs font-bold text-emerald-800 hover:text-emerald-950 flex items-center gap-1"
                  >
                    <span>{t('dashboard.openFieldMonitor')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-3xl p-6 border border-dashed border-emerald-300 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto text-xl font-bold">
              🗺️
            </div>
            <h4 className="font-bold text-sm text-slate-900">
              {t('dashboard.noFieldMonitored')}
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {lang === 'hi'
                ? 'नक्शे पर अपने खेत की सीमा बनाएं। फ़सल दृष्टि उपग्रह और मौसम डेटा के साथ स्वतः निगरानी शुरू करेगा।'
                : 'Mark your field polygon on the map to unlock automated 24/7 satellite & environmental monitoring.'}
            </p>
            <button
              onClick={() => setActiveTab('field-mapping')}
              className="px-4 py-2 rounded-xl bg-emerald-700 text-white font-bold text-xs shadow-sm hover:bg-emerald-600 transition"
            >
              {t('dashboard.markFieldMap')}
            </button>
          </div>
        )}
      </div>

      {/* Current Active Crop Card */}
      <CropCard
        crop={currentCrop}
        onScanClick={() => setActiveTab('diagnose')}
        onViewDetails={() => setActiveTab('profile')}
      />

      {/* Crop Health History Widget (Permanent MongoDB Atlas Archival) */}
      <div className="agri-card p-5 bg-white border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center shadow-xs shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                <span>{t('dashboard.cropHistoryTitle')}</span>
                <span className="text-2xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                  MongoDB Cloud
                </span>
              </h4>
              <p className="text-2xs text-slate-500 font-medium">
                {t('dashboard.cropHistoryDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('history')}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition shadow-xs flex items-center gap-1.5"
            >
              <span>{t('dashboard.viewHistory')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setActiveTab('history')}
              className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-extrabold text-xs transition"
            >
              <span>⚖️ {t('dashboard.compare')}</span>
            </button>
          </div>
        </div>

        {/* 4 Stat Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
            <span className="text-2xs font-bold uppercase text-slate-400 block">
              {t('dashboard.totalScans')}
            </span>
            <span className="text-lg font-black text-slate-800">
              {historyStats?.totalScans ?? (recentAnalyses?.length || 4)}
            </span>
          </div>

          <div className="bg-slate-50 p-3 rounded-2xl border border-slate-150">
            <span className="text-2xs font-bold uppercase text-slate-400 block">
              {t('dashboard.activeCrops')}
            </span>
            <span className="text-lg font-black text-slate-800">
              {historyStats?.activeCropsCount ?? 2}
            </span>
          </div>

          <div className="bg-emerald-50/70 p-3 rounded-2xl border border-emerald-200">
            <span className="text-2xs font-bold uppercase text-emerald-600 block">
              {t('dashboard.healthyCrops')}
            </span>
            <span className="text-lg font-black text-emerald-700">
              {historyStats?.healthyCount ?? 3}
            </span>
          </div>

          <div className="bg-rose-50/70 p-3 rounded-2xl border border-rose-200">
            <span className="text-2xs font-bold uppercase text-rose-600 block">
              {t('dashboard.needsCare')}
            </span>
            <span className="text-lg font-black text-rose-700">
              {historyStats?.attentionCount ?? 1}
            </span>
          </div>
        </div>
      </div>

      {/* Share Fasal Drishti QR Code Section */}
      <ShareFasalDrishti variant="light" className="mt-6" />

      {/* Detailed Crop Health Diagnostic Modal */}
      <CropHealthModal
        isOpen={isHealthModalOpen}
        onClose={() => setIsHealthModalOpen(false)}
        healthData={cropHealthData}
        onRecalculate={handleRecalculateHealth}
        isRecalculating={isRecalculatingHealth}
      />

    </div>
  );
}
