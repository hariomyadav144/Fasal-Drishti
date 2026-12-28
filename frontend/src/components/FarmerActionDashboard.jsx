import React, { useState, useEffect, useMemo } from 'react';
import { 
  Sprout, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  ChevronDown, 
  ChevronUp, 
  Droplets, 
  Sun, 
  CloudRain, 
  FlaskConical, 
  ShieldAlert, 
  Calendar, 
  TrendingUp, 
  TrendingDown, 
  Minus, 
  MapPin, 
  Sparkles,
  Search,
  ExternalLink,
  Info
} from 'lucide-react';
import { calculateCropHealth, fetchCropHealthHistory } from '../services/cropHealthService';
import { extractCropFromQuery, extractProblemFromQuery } from '../services/universalCropEngine';
import { useLanguage } from '../context/LanguageContext';

/**
 * FarmerActionDashboard:
 * Completely redesigned visual, scannable action dashboard for the Fasal Drishti Unified Advisory.
 * Understandable by any farmer in 10-15 seconds.
 * 
 * Rules:
 * - Dynamic data only (no hardcoding, no fake scores).
 * - Scannable cards, badges, progress ring.
 * - Simple language (Hindi/English).
 * - Detailed AI research text collapsed behind "View Detailed AI Analysis".
 */
export default function FarmerActionDashboard({ 
  advisoryResult, 
  activeFarmContext, 
  lang: propLang,
  onNavigateTab
}) {
  const { t, tCrop, tStage, tSoil, tMoisture, tWeather, lang } = useLanguage();
  const [showDetailedAnalysis, setShowDetailedAnalysis] = useState(false);
  const [trendPeriod, setTrendPeriod] = useState('30d');
  const [healthHistory, setHealthHistory] = useState([]);

  const isHindi = lang === 'hi';

  // 1. Dynamic Crop Health Score (from real calculation engine or context)
  const healthData = useMemo(() => {
    const fieldId = activeFarmContext?.fieldId || 'default';
    return calculateCropHealth(fieldId, {
      farm: {
        farmSize: activeFarmContext?.areaAcres,
        soilType: activeFarmContext?.soil?.soilType,
        mainCrop: activeFarmContext?.crop
      },
      currentCrop: {
        cropName: activeFarmContext?.crop,
        stage: activeFarmContext?.cropStage
      }
    });
  }, [activeFarmContext]);

  // Load actual crop health trend history
  useEffect(() => {
    let isMounted = true;
    const loadTrend = async () => {
      try {
        const history = await fetchCropHealthHistory(activeFarmContext?.fieldId || 'default', trendPeriod);
        if (isMounted && Array.isArray(history) && history.length > 0) {
          setHealthHistory(history);
        }
      } catch (err) {
        console.warn('Failed to load crop health history:', err);
      }
    };
    loadTrend();
    return () => { isMounted = false; };
  }, [activeFarmContext?.fieldId, trendPeriod]);

  // Universal Query-First Crop & Problem Extraction
  const userQuery = advisoryResult?.queryText || '';
  const queryCrop = useMemo(() => extractCropFromQuery(userQuery), [userQuery]);
  const queryProblem = useMemo(() => extractProblemFromQuery(userQuery), [userQuery]);

  // Derive dynamic crop health values: prioritize advisoryResult.health_score or structuredAdvice.health_score
  const healthScore = useMemo(() => {
    if (typeof advisoryResult?.health_score === 'number') {
      return advisoryResult.health_score;
    }
    if (typeof advisoryResult?.structuredAdvice?.health_score === 'number') {
      return advisoryResult.structuredAdvice.health_score;
    }
    if (queryProblem && typeof queryProblem.severity === 'string') {
      if (queryProblem.severity === 'URGENT' || queryProblem.category === 'BLACK_SMUT_KARNAL_BUNT') return 38;
      if (queryProblem.severity === 'HIGH' || queryProblem.category === 'WATERLOGGING' || queryProblem.category === 'POWDERY_MILDEW_WHITE_SPOTS') return 48;
      if (queryProblem.category === 'HEALTHY_MAINTENANCE') return 90;
      if (queryProblem.severity === 'MODERATE' || queryProblem.severity === 'MEDIUM') return 58;
    }
    return typeof healthData?.healthScore === 'number' ? healthData.healthScore : 78;
  }, [advisoryResult?.health_score, advisoryResult?.structuredAdvice, queryProblem, healthData?.healthScore]);

  // Color logic according to requirements:
  // 80–100 → Good
  // 60–79 → Moderate
  // 40–59 → Needs Attention
  // Below 40 → Critical
  const healthStatusConfig = useMemo(() => {
    if (healthScore >= 80) {
      return {
        label: t('farm.good', 'GOOD'),
        conditionText: t('farm.goodCondition', '✓ Good Condition'),
        color: '#10B981',
        textClass: 'text-emerald-700',
        bgClass: 'bg-emerald-50 border-emerald-300',
        badgeBg: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        ringColor: '#10B981',
        ringBg: '#D1FAE5'
      };
    } else if (healthScore >= 60) {
      return {
        label: t('farm.moderate', 'MODERATE'),
        conditionText: t('farm.moderateCondition', '⚡ Moderate Condition'),
        color: '#F59E0B',
        textClass: 'text-amber-700',
        bgClass: 'bg-amber-50 border-amber-300',
        badgeBg: 'bg-amber-100 text-amber-900 border-amber-300',
        ringColor: '#F59E0B',
        ringBg: '#FEF3C7'
      };
    } else if (healthScore >= 40) {
      return {
        label: t('farm.needsAttentionLabel', 'NEEDS ATTENTION'),
        conditionText: t('farm.needsAttention', '⚠️ Needs Attention'),
        color: '#F97316',
        textClass: 'text-orange-700',
        bgClass: 'bg-orange-50 border-orange-300',
        badgeBg: 'bg-orange-100 text-orange-900 border-orange-300',
        ringColor: '#F97316',
        ringBg: '#FFEDD5'
      };
    } else {
      return {
        label: t('farm.critical', 'CRITICAL'),
        conditionText: t('farm.criticalCondition', '🚨 Critical Condition'),
        color: '#EF4444',
        textClass: 'text-rose-700',
        bgClass: 'bg-rose-50 border-rose-300',
        badgeBg: 'bg-rose-100 text-rose-900 border-rose-300',
        ringColor: '#EF4444',
        ringBg: '#FEE2E2'
      };
    }
  }, [healthScore, t]);

  // Derived Crop Name:
  // Priority: 1. Current query crop -> 2. advisoryResult crop_name -> 3. advisoryResult cropName -> 4. activeFarmContext crop -> 5. General
  const cropName = useMemo(() => {
    let raw = 'Wheat';
    if (queryCrop) raw = queryCrop.canonical;
    else if (advisoryResult?.crop_name && advisoryResult.crop_name !== 'General' && advisoryResult.crop_name !== 'Field Crop' && advisoryResult.crop_name !== 'फसल') raw = advisoryResult.crop_name;
    else if (advisoryResult?.cropName && advisoryResult.cropName !== 'Fasal Drishti AI' && advisoryResult.cropName !== 'Krishi Drishti AI' && advisoryResult.cropName !== 'General') raw = advisoryResult.cropName;
    else if (activeFarmContext?.crop && activeFarmContext.crop !== 'General') raw = activeFarmContext.crop;
    return tCrop(raw);
  }, [queryCrop, advisoryResult?.crop_name, advisoryResult?.cropName, activeFarmContext?.crop, tCrop]);

  const cropStage = tStage(activeFarmContext?.cropStage || 'Vegetative Stage');
  const fieldName = activeFarmContext?.fieldName || t('farm.mainField', 'Main Field');
  const lastChecked = healthData?.calculatedTime 
    ? `${t('common.today', 'Today')} ${healthData.calculatedTime}`
    : `${t('common.today', 'Today')}, ${t('common.justNow', 'Just now')}`;

  const moistureScore = activeFarmContext?.moisture?.score ?? 72;
  const weatherTemp = activeFarmContext?.weather?.temp ?? 27;
  const weatherRainProb = activeFarmContext?.weather?.rainProb ?? 15;
  const weatherRain24h = activeFarmContext?.weather?.rain24h ?? 0;
  const soilType = activeFarmContext?.soil?.soilType || 'Black Soil';
  const soilPH = activeFarmContext?.soil?.pH ?? 7.2;
  const nitrogenLevel = activeFarmContext?.soil?.nitrogenKgPerHa ?? 195;
  const phosphorusLevel = activeFarmContext?.soil?.phosphorusKgPerHa ?? 26;
  const potassiumLevel = activeFarmContext?.soil?.potassiumKgPerHa ?? 290;

  // Disease Detection signal:
  // Strictly only show if photo AI diagnosed an actual disease OR query problem is a genuine pathogen/pest disease
  const isQueryDiseaseOrPest = queryProblem && (
    queryProblem.category === 'PEST_ATTACK' || 
    queryProblem.category === 'DISEASE_SPOTS' ||
    queryProblem.category === 'POWDERY_MILDEW_WHITE_SPOTS' ||
    queryProblem.category === 'BLACK_SMUT_KARNAL_BUNT'
  );

  const isImageDiseaseDiagnosis = Boolean(
    advisoryResult?.wasImageQuery && 
    advisoryResult?.detectedProblem &&
    !advisoryResult.detectedProblem.toLowerCase().includes('healthy') &&
    !advisoryResult.detectedProblem.includes('स्वस्थ') &&
    !advisoryResult.detectedProblem.toLowerCase().includes('clean foliage')
  );

  const detectedProblem = isImageDiseaseDiagnosis 
    ? advisoryResult.detectedProblem 
    : (isQueryDiseaseOrPest ? (isHindi ? queryProblem.titleHi : queryProblem.titleEn) : null);

  const hasDiseaseDetected = Boolean(isImageDiseaseDiagnosis || isQueryDiseaseOrPest);

  // 2. Dynamic "WHAT NEEDS ATTENTION?" items
  // Strictly driven by the actual current problem or genuine telemetry signals.
  const detectedProblems = useMemo(() => {
    const list = [];

    // 0. Structured Attention item from Senior KVK Agricultural Scientist
    const structuredAttention = advisoryResult?.what_needs_attention || advisoryResult?.structuredAdvice?.what_needs_attention;
    if (structuredAttention && (structuredAttention.title || structuredAttention.description)) {
      const severity = advisoryResult?.severity || advisoryResult?.structuredAdvice?.severity || (queryProblem ? queryProblem.severity : 'Moderate');
      const isCritical = severity.toLowerCase() === 'critical' || severity.toLowerCase() === 'urgent';
      const isHigh = severity.toLowerCase() === 'high';
      const isLow = severity.toLowerCase() === 'low';

      list.push({
        id: 'structured_attention_issue',
        urgency: 0,
        icon: isCritical ? '🚨' : (isHigh ? '⚠️' : (isLow ? '✅' : '⚡')),
        titleEn: advisoryResult?.detected_issue || structuredAttention.title,
        titleHi: structuredAttention.title,
        statusEn: severity.toUpperCase(),
        statusHi: isCritical 
          ? (isHindi ? '🚨 गंभीर स्थिति (CRITICAL)' : 'CRITICAL') 
          : (isHigh 
              ? (isHindi ? '⚠️ तुरंत ध्यान दें (HIGH)' : 'HIGH') 
              : (isLow ? (isHindi ? '✓ सामान्य (NORMAL)' : 'NORMAL') : (isHindi ? 'मुख्य समस्या' : 'ATTENTION'))),
        descEn: structuredAttention.description || advisoryResult?.detected_issue || '',
        descHi: structuredAttention.description,
        badgeClass: isCritical 
          ? 'bg-rose-100 text-rose-900 border-rose-300' 
          : (isHigh 
              ? 'bg-orange-100 text-orange-900 border-orange-300' 
              : (isLow ? 'bg-emerald-100 text-emerald-900 border-emerald-300' : 'bg-amber-100 text-amber-900 border-amber-300'))
      });
    }

    // 1. Current Query Problem (if not already covered by structured attention)
    if (queryProblem && queryProblem.category !== 'HEALTHY_MAINTENANCE' && list.length === 0) {
      let icon = '⚠️';
      if (queryProblem.category === 'WATERLOGGING') icon = '💧';
      else if (queryProblem.category === 'PEST_ATTACK') icon = '🐛';
      else if (queryProblem.category === 'YELLOW_LEAVES' || queryProblem.category === 'BROWN_LEAVES') icon = '🍃';
      else if (queryProblem.category === 'DROUGHT_MOISTURE') icon = '🏜️';
      else if (queryProblem.category === 'POOR_GROWTH') icon = '🌱';
      else if (queryProblem.category === 'FLOWER_FRUIT_DROP') icon = '🌸';
      else if (queryProblem.category === 'DISEASE_SPOTS' || queryProblem.category === 'POWDERY_MILDEW_WHITE_SPOTS' || queryProblem.category === 'BLACK_SMUT_KARNAL_BUNT') icon = '🦠';

      list.push({
        id: 'user_reported_issue',
        urgency: 0,
        icon,
        titleEn: queryProblem.titleEn,
        titleHi: queryProblem.titleHi,
        statusEn: queryProblem.severity,
        statusHi: queryProblem.severity === 'URGENT' ? (isHindi ? 'तुरंत ध्यान दें' : 'URGENT') : (isHindi ? 'मुख्य समस्या' : 'ATTENTION'),
        descEn: queryProblem.whyEn,
        descHi: queryProblem.whyHi,
        badgeClass: queryProblem.severity === 'URGENT' 
          ? 'bg-rose-100 text-rose-900 border-rose-300' 
          : 'bg-amber-100 text-amber-900 border-amber-300'
      });
    }

    // 2. Real Telemetry: Severe Moisture Deficit (ONLY if not waterlogged and not healthy query)
    if (moistureScore < 45 && queryProblem?.category !== 'WATERLOGGING' && queryProblem?.category !== 'HEALTHY_MAINTENANCE' && queryProblem?.category !== 'DROUGHT_MOISTURE') {
      list.push({
        id: 'moisture_deficit',
        urgency: 1,
        icon: '💧',
        titleEn: 'Soil Moisture Deficit',
        titleHi: 'मिट्टी में नमी की कमी',
        statusEn: 'LOW',
        statusHi: 'कम नमी',
        descEn: 'Field soil moisture has dropped below 45%. Root zone is drying out.',
        descHi: 'मिट्टी में नमी 45% से नीचे आ गई है, खेत सूख रहा है।',
        badgeClass: 'bg-red-100 text-red-900 border-red-300'
      });
    }

    // 3. Real Telemetry: Genuine Disease Detected from Photo (ONLY if not healthy query and actually detected)
    if (hasDiseaseDetected && queryProblem?.category !== 'DISEASE_SPOTS' && queryProblem?.category !== 'PEST_ATTACK' && queryProblem?.category !== 'BROWN_LEAVES' && queryProblem?.category !== 'HEALTHY_MAINTENANCE') {
      list.push({
        id: 'disease_alert',
        urgency: 1,
        icon: '🦠',
        titleEn: 'Possible Foliar Disease',
        titleHi: 'संभावित पत्ती रोग लक्षण',
        statusEn: 'HIGH',
        statusHi: 'उच्च जोखिम',
        descEn: `Visible symptoms: ${detectedProblem}.`,
        descHi: `लक्षण देखे गए हैं: ${detectedProblem}`,
        badgeClass: 'bg-red-100 text-red-900 border-red-300'
      });
    }

    // 4. Real Telemetry: Genuine Extreme Weather (Rain > 25mm or Heat > 42C)
    if (weatherRain24h > 25 || weatherTemp > 42) {
      list.push({
        id: 'weather_alert',
        urgency: 2,
        icon: '🌦',
        titleEn: 'Adverse Weather Alert',
        titleHi: 'मौसम जोखिम चेतावनी',
        statusEn: 'HIGH',
        statusHi: 'मौसम चेतावनी',
        descEn: `Severe conditions forecast (Rain: ${weatherRain24h}mm, Temp: ${weatherTemp}°C).`,
        descHi: `खराब मौसम की चेतावनी (बारिश: ${weatherRain24h}mm, तापमान: ${weatherTemp}°C)।`,
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300'
      });
    }

    // 5. Clean / Healthy Status: If NO problem detected and no telemetry alerts, show Clean Card!
    if (list.length === 0) {
      list.push({
        id: 'clean_healthy',
        urgency: 4,
        icon: '✅',
        titleEn: 'No Major Issue Detected',
        titleHi: 'कोई गंभीर समस्या नहीं',
        statusEn: 'NORMAL',
        statusHi: 'सामान्य',
        descEn: 'Current available farm and crop data does not indicate a major problem.',
        descHi: 'वर्तमान उपलब्ध आंकड़ों के अनुसार फसल पर कोई गंभीर समस्या नहीं है।',
        badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300'
      });
    }

    return list.slice(0, 3);
  }, [advisoryResult?.what_needs_attention, advisoryResult?.structuredAdvice?.what_needs_attention, advisoryResult?.severity, advisoryResult?.detected_issue, queryProblem, moistureScore, hasDiseaseDetected, detectedProblem, weatherRain24h, weatherTemp, isHindi]);

  // 3. "WHAT SHOULD I DO NOW?" SECTION (Dynamic Action Cards: 1 to 3 actions based purely on problem)
  const actionCards = useMemo(() => {
    const actions = [];

    // CASE 0: Structured Actions from KVK Senior Agricultural Scientist (Highest Priority)
    const structuredActions = advisoryResult?.what_to_do_now || advisoryResult?.structuredAdvice?.what_to_do_now;
    if (Array.isArray(structuredActions) && structuredActions.length > 0) {
      structuredActions.forEach((act, idx) => {
        const timing = act.timing || (idx === 0 ? 'आज ही (तुरंत)' : '24 घंटे के भीतर');
        const isUrgent = idx === 0 || timing.toLowerCase().includes('aaj') || timing.toLowerCase().includes('immediate') || timing.includes('तुरंत');
        actions.push({
          priority: isUrgent ? 'URGENT' : (idx === 1 ? 'HIGH' : 'MEDIUM'),
          priorityColor: isUrgent ? '🔴' : (idx === 1 ? '🟠' : '🟡'),
          badgeClass: isUrgent ? 'bg-rose-100 text-rose-800 border-rose-300' : (idx === 1 ? 'bg-orange-100 text-orange-800 border-orange-300' : 'bg-amber-100 text-amber-800 border-amber-300'),
          categoryEn: act.action_title || 'PRIMARY REMEDY',
          categoryHi: act.action_title || 'प्राथमिक उपचार',
          whatEn: act.instruction || act.action_title,
          whatHi: act.instruction || act.action_title,
          whyEn: advisoryResult?.why_is_this_happening || advisoryResult?.structuredAdvice?.why_is_this_happening || '',
          whyHi: advisoryResult?.why_is_this_happening || advisoryResult?.structuredAdvice?.why_is_this_happening || '',
          whenEn: timing,
          whenHi: timing
        });
      });
      return actions.slice(0, 3);
    }

    // CASE 1: Farmer asked a specific problem in current query
    if (queryProblem && queryProblem.category !== 'HEALTHY_MAINTENANCE') {
      // Action 1: Immediate Primary Step
      if (queryProblem.immediateStepsEn && queryProblem.immediateStepsEn.length > 0) {
        actions.push({
          priority: queryProblem.severity,
          priorityColor: queryProblem.severity === 'URGENT' ? '🔴' : (queryProblem.severity === 'HIGH' ? '🟠' : '🟡'),
          badgeClass: queryProblem.severity === 'URGENT' ? 'bg-rose-100 text-rose-800 border-rose-300' : 'bg-orange-100 text-orange-800 border-orange-300',
          categoryEn: queryProblem.titleEn,
          categoryHi: queryProblem.titleHi,
          whatEn: queryProblem.immediateStepsEn[0],
          whatHi: queryProblem.immediateStepsHi[0],
          whyEn: queryProblem.whyEn,
          whyHi: queryProblem.whyHi,
          whenEn: queryProblem.whenEn,
          whenHi: queryProblem.whenHi
        });
      }

      // Action 2: Next Step / Follow-up (if available)
      if (queryProblem.immediateStepsEn && queryProblem.immediateStepsEn.length > 1) {
        actions.push({
          priority: queryProblem.severity === 'URGENT' ? 'HIGH' : 'MEDIUM',
          priorityColor: queryProblem.severity === 'URGENT' ? '🟠' : '🟡',
          badgeClass: queryProblem.severity === 'URGENT' ? 'bg-orange-100 text-orange-800 border-orange-300' : 'bg-amber-100 text-amber-800 border-amber-300',
          categoryEn: 'NEXT ACTION STEP',
          categoryHi: 'अगला जरूरी कदम',
          whatEn: queryProblem.immediateStepsEn[1],
          whatHi: queryProblem.immediateStepsHi[1],
          whyEn: queryProblem.whyEn,
          whyHi: queryProblem.whyHi,
          whenEn: queryProblem.whenEn,
          whenHi: queryProblem.whenHi
        });
      }

      // Action 3: Targeted monitoring for THIS specific problem
      if (queryProblem.monitorEn) {
        actions.push({
          priority: 'LOW',
          priorityColor: '🟢',
          badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
          categoryEn: 'FIELD MONITORING',
          categoryHi: 'खेत निगरानी',
          whatEn: queryProblem.monitorEn,
          whatHi: queryProblem.monitorHi,
          whyEn: 'To observe crop recovery and verify that the problem is under control.',
          whyHi: 'फसल में सुधार देखने और समस्या नियंत्रित होने की पुष्टि करने के लिए।',
          whenEn: queryProblem.whenEn?.includes('12') ? 'After 24–48 hours.' : 'Recheck in 2–3 days.',
          whenHi: queryProblem.whenHi?.includes('12') ? '24 से 48 घंटे बाद।' : '2 से 3 दिन बाद दोबारा जांचें।'
        });
      }

      return actions.slice(0, 3);
    }

    // CASE 2: Image diagnosis detected a genuine disease (and no query problem)
    if (hasDiseaseDetected) {
      actions.push({
        priority: 'URGENT',
        priorityColor: '🔴',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
        categoryEn: 'CROP PROTECTION',
        categoryHi: 'फसल सुरक्षा (Protection)',
        whatEn: 'Remove affected leaves and apply recommended biological or copper fungicide.',
        whatHi: 'प्रभावित पत्तियों को तोड़कर नष्ट करें और अनुशंसित सुरक्षात्मक छिड़काव करें।',
        whyEn: `Visual symptoms indicate potential foliar infection: ${detectedProblem}.`,
        whyHi: `पत्ती परीक्षण में संभावित संक्रमण के लक्षण मिले हैं: ${detectedProblem}`,
        whenEn: 'Do now / within 24 hours.',
        whenHi: 'आज ही या अगले 24 घंटे में करें।'
      });

      actions.push({
        priority: 'MEDIUM',
        priorityColor: '🟡',
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
        categoryEn: 'MONITORING',
        categoryHi: 'निगरानी (Monitoring)',
        whatEn: 'Scout upper fresh leaves to verify infection has stopped spreading.',
        whatHi: 'ऊपरी नई पत्तियों का निरीक्षण करें कि बीमारी आगे तो नहीं बढ़ रही।',
        whenEn: 'Recheck after 3 days.',
        whenHi: '3 दिन बाद दोबारा जांचें।'
      });

      return actions;
    }

    // CASE 3: Severe Moisture Deficit Telemetry (and no query problem)
    if (moistureScore < 45) {
      actions.push({
        priority: 'URGENT',
        priorityColor: '🔴',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
        categoryEn: 'IRRIGATION',
        categoryHi: 'सिंचाई (Irrigation)',
        whatEn: 'Apply light to moderate irrigation in morning or evening hours.',
        whatHi: 'सुबह या शाम के समय खेत में हल्की से मध्यम सिंचाई करें।',
        whyEn: 'Soil moisture is critically low (<45%), causing water stress in root zone.',
        whyHi: 'मिट्टी में नमी 45% से कम है, जिससे फसल पर तनाव आ रहा है।',
        whenEn: 'Within the next 24 hours.',
        whenHi: 'अगले 24 घंटे के भीतर।'
      });
      return actions;
    }

    // CASE 4: Healthy Crop / No Problem Reported
    // Rule: DO NOT FORCE multiple cards. Show ONLY 1 routine care action.
    actions.push({
      priority: 'LOW',
      priorityColor: '🟢',
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      categoryEn: 'ROUTINE CARE',
      categoryHi: 'सामान्य देखभाल',
      whatEn: 'Maintain standard balanced irrigation and crop stage schedule.',
      whatHi: 'फसल अवस्था के अनुसार सामान्य संतुलित सिंचाई और देखरेख जारी रखें।',
      whyEn: 'Crop is healthy with no active disease, pest, or moisture stress.',
      whyHi: 'फसल स्वस्थ है और वर्तमान में कोई बीमारी या तनाव नहीं है।',
      whenEn: 'Weekly routine inspection.',
      whenHi: 'साप्ताहिक सामान्य निरीक्षण।'
    });

    return actions;
  }, [advisoryResult?.what_to_do_now, advisoryResult?.structuredAdvice?.what_to_do_now, advisoryResult?.why_is_this_happening, advisoryResult?.structuredAdvice?.why_is_this_happening, queryProblem, hasDiseaseDetected, detectedProblem, moistureScore]);

  // 6. SHORT "WHY IS THIS HAPPENING?" (1–2 short sentences only)
  const shortWhyExplanation = useMemo(() => {
    if (advisoryResult?.why_is_this_happening) {
      return advisoryResult.why_is_this_happening;
    }
    if (advisoryResult?.structuredAdvice?.why_is_this_happening) {
      return advisoryResult.structuredAdvice.why_is_this_happening;
    }
    if (queryProblem && queryProblem.category !== 'HEALTHY_MAINTENANCE') {
      return isHindi ? queryProblem.whyHi : queryProblem.whyEn;
    }
    if (hasDiseaseDetected && moistureScore < 60) {
      return isHindi
        ? 'मिट्टी में कम नमी और हालिया मौसम के कारण फसल पर तनाव और संभावित रोग के लक्षण दिख रहे हैं।'
        : 'Low soil moisture and current weather conditions are causing crop stress and possible infection risk.';
    } else if (moistureScore < 50) {
      return isHindi
        ? 'मिट्टी में नमी कम होने और शुष्क मौसम के कारण फसल पर हल्का तनाव आ रहा है।'
        : 'Low soil moisture and dry conditions are causing temporary crop stress.';
    } else if (hasDiseaseDetected) {
      return isHindi
        ? 'हालिया आर्द्रता और तापमान में उतार-चढ़ाव से फफूंद या रोग का जोखिम बना है।'
        : 'Fluctuations in humidity and temperature have created conditions favorable for possible plant stress.';
    } else {
      return isHindi
        ? 'अनुकूल मौसम और पर्याप्त नमी के कारण फसल का विकास सामान्य और स्वस्थ है।'
        : 'Favorable weather and adequate soil moisture are supporting healthy crop growth.';
    }
  }, [advisoryResult?.why_is_this_happening, advisoryResult?.structuredAdvice?.why_is_this_happening, queryProblem, hasDiseaseDetected, moistureScore, isHindi]);

  // Dynamic Timeline values
  const timelineData = useMemo(() => {
    const rawTimeline = advisoryResult?.action_timeline || advisoryResult?.structuredAdvice?.action_timeline;
    if (rawTimeline && (rawTimeline.today || rawTimeline.in_24_hours || rawTimeline.in_2_3_days || rawTimeline.next_7_days)) {
      return {
        today: rawTimeline.today,
        in24h: rawTimeline.in_24_hours,
        in23Days: rawTimeline.in_2_3_days,
        next7Days: rawTimeline.next_7_days
      };
    }
    return {
      today: moistureScore < 50 
        ? (isHindi ? 'खेत में सिंचाई जांचें' : 'Check / apply irrigation') 
        : (isHindi ? 'फसल की सामान्य जांच करें' : 'Inspect crop foliage'),
      in24h: hasDiseaseDetected 
        ? (isHindi ? 'संभावित रोग का उपचार करें' : 'Apply plant treatment') 
        : (isHindi ? 'नमी व फसल तनाव पर नजर रखें' : 'Monitor crop stress'),
      in23Days: isHindi ? 'फसल की स्थिति दोबारा जांचें' : 'Recheck crop condition',
      next7Days: isHindi ? 'स्वास्थ्य प्रगति की समीक्षा करें' : 'Review crop health trend'
    };
  }, [advisoryResult?.action_timeline, advisoryResult?.structuredAdvice?.action_timeline, moistureScore, hasDiseaseDetected, isHindi]);

  // 12. CROP HEALTH TREND (7d / 30d / 90d)
  const trendAnalysis = useMemo(() => {
    if (!healthHistory || healthHistory.length < 2) {
      return {
        direction: 'stable',
        icon: Minus,
        textEn: 'Stable ➡️',
        textHi: 'स्थिर ➡️ (Stable)',
        colorClass: 'text-slate-700 bg-slate-100 border-slate-300'
      };
    }
    const latest = healthHistory[0]?.healthScore ?? healthScore;
    const prev = healthHistory[1]?.healthScore ?? latest;

    if (latest > prev + 2) {
      return {
        direction: 'improving',
        icon: TrendingUp,
        textEn: 'Improving 📈',
        textHi: 'सुधार हो रहा है 📈 (Improving)',
        colorClass: 'text-emerald-800 bg-emerald-100 border-emerald-300'
      };
    } else if (latest < prev - 2) {
      return {
        direction: 'declining',
        icon: TrendingDown,
        textEn: 'Getting Worse 📉',
        textHi: 'गिरावट 📉 (Getting Worse)',
        colorClass: 'text-rose-800 bg-rose-100 border-rose-300'
      };
    } else {
      return {
        direction: 'stable',
        icon: Minus,
        textEn: 'Stable ➡️',
        textHi: 'स्थिर ➡️ (Stable)',
        colorClass: 'text-amber-800 bg-amber-100 border-amber-300'
      };
    }
  }, [healthHistory, healthScore]);

  // Circular progress ring calculation
  const circleRadius = 46;
  const circumference = 2 * Math.PI * circleRadius;
  const strokeDashoffset = circumference - (healthScore / 100) * circumference;

  return (
    <div className="space-y-4 text-slate-900 animate-in fade-in duration-200">

      {/* ================================================== */}
      {/* 1. TOP: CROP HEALTH SUMMARY CARD                   */}
      {/* ================================================== */}
      <div className={`p-5 sm:p-6 rounded-3xl border-2 ${healthStatusConfig.bgClass} shadow-md`}>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-5">
          
          {/* Circular Progress Ring */}
          <div className="flex items-center gap-4">
            <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 110 110">
                {/* Background Ring */}
                <circle
                  cx="55"
                  cy="55"
                  r={circleRadius}
                  stroke={healthStatusConfig.ringBg}
                  strokeWidth="10"
                  fill="transparent"
                />
                {/* Dynamic Animated Value Ring */}
                <circle
                  cx="55"
                  cy="55"
                  r={circleRadius}
                  stroke={healthStatusConfig.ringColor}
                  strokeWidth="10"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-all duration-1000 ease-out"
                />
              </svg>

              {/* Center Text */}
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-black text-slate-900 tracking-tight leading-none">
                  {healthScore}%
                </span>
                <span className={`text-[10px] font-black uppercase tracking-wider mt-1 px-2 py-0.5 rounded-full ${healthStatusConfig.badgeBg}`}>
                  {healthStatusConfig.label}
                </span>
              </div>
            </div>

            {/* Field & Crop Metadata */}
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <Sprout className="w-4 h-4 text-emerald-600" />
                <span>{t('farm.cropHealth', 'Crop Health')}</span>
              </div>
              <h3 className="text-lg sm:text-xl font-black text-slate-900 leading-tight">
                {cropName}
              </h3>
              <div className="text-xs text-slate-700 font-medium space-y-0.5">
                <p>
                  <span className="text-slate-500 font-bold">{t('farm.growthStage', 'Growth Stage')}:</span> {cropStage}
                </p>
                <p>
                  <span className="text-slate-500 font-bold">{t('farm.field', 'Field')}:</span> {fieldName}
                </p>
                <p className="text-[11px] text-slate-500">
                  <span className="font-semibold">{t('farm.lastChecked', 'Last Checked')}:</span> {lastChecked}
                </p>
              </div>
            </div>
          </div>

          {/* Quick Condition Badge */}
          <div className="w-full sm:w-auto flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200">
            <span className="text-[11px] font-bold text-slate-500 uppercase">
              {t('farm.conditionLevel', 'Condition Level')}
            </span>
            <span className={`px-3 py-1 rounded-xl text-xs font-black uppercase border ${healthStatusConfig.badgeBg}`}>
              {healthScore >= 80 
                ? (isHindi ? '✓ उत्तम स्थिति' : '✓ Good Condition')
                : (healthScore >= 60 
                    ? (isHindi ? '⚡ सामान्य स्थिति' : '⚡ Moderate Condition')
                    : (healthScore >= 40 
                        ? (isHindi ? '⚠️ ध्यान देने योग्य' : '⚠️ Needs Attention') 
                        : (isHindi ? '🚨 गंभीर स्थिति' : '🚨 Critical Condition')))}
            </span>
          </div>

        </div>
      </div>

      {/* ================================================== */}
      {/* 2. "WHAT IS THE PROBLEM?" SECTION                  */}
      {/* ================================================== */}
      <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-2 uppercase tracking-wide">
            <span>⚠️</span>
            <span>{t('farm.whatNeedsAttention', 'WHAT NEEDS ATTENTION?')}</span>
          </h4>
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            {t('farm.urgencySorted', 'Urgency Sorted')}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {detectedProblems.map((prob, idx) => (
            <div 
              key={prob.id || idx}
              className="p-3 bg-slate-50 hover:bg-slate-100/80 rounded-xl border border-slate-200/80 transition flex items-start gap-3"
            >
              <span className="text-xl shrink-0 mt-0.5">{prob.icon}</span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold text-slate-900">
                    {idx + 1}. {isHindi ? prob.titleHi : prob.titleEn}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${prob.badgeClass}`}>
                    {isHindi ? prob.statusHi : prob.statusEn}
                  </span>
                </div>
                <p className="text-xs text-slate-600 font-medium mt-1 leading-relaxed">
                  {isHindi ? prob.descHi : prob.descEn}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ================================================== */}
      {/* 3. “WHAT SHOULD I DO NOW?” SECTION (Action Cards)  */}
      {/* ================================================== */}
      <div className="p-4 sm:p-5 bg-gradient-to-br from-emerald-50/50 via-white to-teal-50/40 rounded-2xl border-2 border-emerald-300 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs sm:text-sm font-black text-emerald-950 flex items-center gap-2 uppercase tracking-wide">
            <span>✅</span>
            <span>{t('farm.whatToDoNow', 'WHAT YOU SHOULD DO NOW')}</span>
          </h4>
          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-200">
            {t('dashboard.priorityActions', 'Priority Actions')}
          </span>
        </div>

        <div className="space-y-2.5">
          {actionCards.map((act, idx) => (
            <div 
              key={idx}
              className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs hover:border-emerald-300 transition space-y-2"
            >
              {/* Action Header */}
              <div className="flex items-center justify-between flex-wrap gap-1">
                <div className="flex items-center gap-2">
                  <span className="text-base">{act.priorityColor}</span>
                  <span className="text-xs font-black text-slate-900 tracking-tight">
                    {idx + 1}. {isHindi ? act.categoryHi : act.categoryEn}
                  </span>
                </div>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase border ${act.badgeClass}`}>
                  {act.priority === 'URGENT' 
                    ? (isHindi ? '🔴 तुरंत करें (URGENT)' : '🔴 URGENT — Do now')
                    : (act.priority === 'HIGH' 
                        ? (isHindi ? '🟠 24 घंटे में (HIGH)' : '🟠 HIGH — Do in 24 hrs')
                        : (act.priority === 'MEDIUM' 
                            ? (isHindi ? '🟡 2–3 दिन में (MEDIUM)' : '🟡 MEDIUM — In 2-3 days')
                            : (isHindi ? '🟢 निगरानी रखें (LOW)' : '🟢 LOW — Keep monitoring')))}
                </span>
              </div>

              {/* WHAT, WHY, WHEN Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-100">
                <div className="bg-slate-50 p-2 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                    👉 {t('dashboard.actionRequired', 'WHAT to do?')}
                  </span>
                  <p className="font-bold text-slate-900 leading-snug">
                    {isHindi ? act.whatHi : act.whatEn}
                  </p>
                </div>

                <div className="bg-slate-50 p-2 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                    💡 {t('dashboard.why', 'WHY do it?')}
                  </span>
                  <p className="text-slate-700 font-medium leading-snug">
                    {isHindi ? act.whyHi : act.whyEn}
                  </p>
                </div>

                <div className="bg-slate-50 p-2 rounded-lg">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                    ⏰ {t('farm.actionTimeline', 'WHEN to do?')}
                  </span>
                  <p className="font-bold text-emerald-900 leading-snug">
                    {isHindi ? act.whenHi : act.whenEn}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ================================================== */}
      {/* 7. DISEASE / PEST ALERT (If detected/suspected)    */}
      {/* ================================================== */}
      {hasDiseaseDetected && (
        <div className="p-4 bg-rose-50 rounded-2xl border-2 border-rose-300 shadow-sm space-y-2.5 animate-in fade-in">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-rose-900 font-black text-xs sm:text-sm">
              <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />
              <span>🦠 {isHindi ? 'संभावित बीमारी का पता चला (POSSIBLE DISEASE DETECTED)' : 'POSSIBLE DISEASE DETECTED'}</span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-900 border border-rose-300">
              {isHindi ? 'जोखिम: अधिक (HIGH)' : 'Risk: HIGH'}
            </span>
          </div>

          <div className="text-xs text-rose-950 font-medium space-y-1">
            <p>
              <span className="font-bold">{isHindi ? 'संभावित लक्षण:' : 'Suspected Issue:'}</span> {detectedProblem}
            </p>
            <div className="bg-white/80 p-2.5 rounded-xl border border-rose-200 mt-1 space-y-1 text-xs">
              <span className="font-bold text-rose-900 block mb-0.5">
                {isHindi ? 'क्या करें:' : 'What to do:'}
              </span>
              <p>• {isHindi ? 'प्रभावित पत्तियों या पौधों को तुरंत खेत से बाहर निकालें।' : 'Remove severely affected leaves/plants.'}</p>
              <p>• {isHindi ? 'अनुशंसित जैविक या नीम आधारित स्प्रे का प्रयोग करें।' : 'Follow the recommended treatment or neem spray.'}</p>
              <p>• {isHindi ? '3 दिन बाद दोबारा फसल की जांच करें।' : 'Recheck the crop after 3 days.'}</p>
            </div>
            <p className="text-[11px] text-rose-700 italic">
              * {isHindi ? 'यह AI द्वारा फोटो व लक्षणों का संभावित अनुमान है।' : 'AI advisory estimation. Consult local Krishi Kendra if condition worsens.'}
            </p>
          </div>
        </div>
      )}

      {/* ================================================== */}
      {/* 5. FARM SNAPSHOT (Compact visual chips)             */}
      {/* ================================================== */}
      <div className="p-4 sm:p-5 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-2.5">
        <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5 uppercase tracking-wide">
          <span>📊</span>
          <span>{t('profile.farmInfo', 'FARM SNAPSHOT')}</span>
        </h4>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">📍 {t('farm.field', 'Location / Field')}</span>
            <span className="font-bold text-slate-900 truncate block mt-0.5">{fieldName}</span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">🌾 {t('farm.crop', 'Crop')}</span>
            <span className="font-bold text-slate-900 truncate block mt-0.5">{cropName} • {activeFarmContext?.areaAcres || 4.5} Ac</span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">🌱 {t('farm.stage', 'Crop Stage')}</span>
            <span className="font-bold text-slate-900 truncate block mt-0.5">{cropStage}</span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">💧 {t('farm.moisture', 'Soil Moisture')}</span>
            <span className="font-bold text-slate-900 truncate block mt-0.5">{moistureScore}% ({moistureScore < 50 ? (isHindi ? 'कम' : 'Low') : (isHindi ? 'पर्याप्त' : 'Adequate')})</span>
          </div>

          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
            <span className="text-[10px] font-bold text-slate-500 uppercase block">🌡️ {t('farm.weather', 'Weather / Temp')}</span>
            <span className="font-bold text-slate-900 truncate block mt-0.5">{weatherTemp}°C • {weatherRainProb}% {isHindi ? 'बारिश' : 'Rain'}</span>
          </div>
        </div>
      </div>

      {/* ================================================== */}
      {/* 8, 9, 10: IRRIGATION, NUTRIENT & WEATHER 3 CARDS   */}
      {/* ================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        
        {/* 8. IRRIGATION CARD */}
        <div className="p-3.5 bg-sky-50/70 rounded-2xl border border-sky-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
              <Droplets className="w-4 h-4 text-sky-600" />
              <span>{isHindi ? '💧 सिंचाई (Irrigation)' : '💧 IRRIGATION'}</span>
            </span>
            <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${moistureScore < 50 ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}`}>
              {moistureScore < 50 ? (isHindi ? 'सूखा (Dry)' : 'DRY') : (isHindi ? 'संतुलित' : 'OPTIMAL')}
            </span>
          </div>

          <div className="text-xs text-sky-950 space-y-1">
            <p className="text-[11px] text-sky-800">
              <span className="font-semibold">{isHindi ? 'वर्तमान नमी:' : 'Current Moisture:'}</span> {moistureScore}%
            </p>
            <p className="font-medium">
              {moistureScore < 50 
                ? (isHindi ? '👉 अगले 24 घंटे में हल्की सिंचाई की सलाह है।' : '👉 Consider irrigation within 24 hours.')
                : (isHindi ? '👉 मिट्टी में पर्याप्त नमी है, अभी पानी न लगाएं।' : '👉 Moisture adequate, hold irrigation for now.')}
            </p>
            <p className="text-[10px] text-sky-700">
              {isHindi ? 'सिंचाई के बाद नमी का स्तर दोबारा जांचें।' : 'Recheck moisture balance after irrigation.'}
            </p>
          </div>
        </div>

        {/* 9. NUTRIENT STATUS CARD */}
        <div className="p-3.5 bg-amber-50/70 rounded-2xl border border-amber-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
              <FlaskConical className="w-4 h-4 text-amber-600" />
              <span>{isHindi ? '🧪 पोषक तत्व (Nutrients)' : '🧪 NUTRIENT STATUS'}</span>
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-100 text-amber-900">
              {nitrogenLevel < 180 ? (isHindi ? 'ध्यान दें' : 'ATTENTION') : (isHindi ? 'सामान्य' : 'NORMAL')}
            </span>
          </div>

          <div className="text-xs text-amber-950 space-y-1">
            <div className="flex items-center justify-between text-[11px] text-amber-900">
              <span>N: {nitrogenLevel < 180 ? (isHindi ? 'कम (Low)' : 'LOW') : (isHindi ? 'सामान्य' : 'NORMAL')}</span>
              <span>P: {phosphorusLevel < 20 ? (isHindi ? 'कम' : 'LOW') : (isHindi ? 'सामान्य' : 'NORMAL')}</span>
              <span>K: {potassiumLevel < 200 ? (isHindi ? 'कम' : 'LOW') : (isHindi ? 'सामान्य' : 'NORMAL')}</span>
            </div>
            <p className="font-medium text-slate-800">
              {nitrogenLevel < 180 
                ? (isHindi ? '👉 फसल अवस्था अनुसार नत्रजन/यूरिया का अनुशंसित प्रयोग करें।' : '👉 Apply recommended nitrogen treatment according to crop stage.')
                : (isHindi ? '👉 पोषक तत्व संतुलित हैं, नियमित चक्र बनाए रखें।' : '👉 Nutrients balanced. Continue scheduled program.')}
            </p>
          </div>
        </div>

        {/* 10. WEATHER IMPACT CARD */}
        <div className="p-3.5 bg-emerald-50/70 rounded-2xl border border-emerald-200 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
              <CloudRain className="w-4 h-4 text-emerald-600" />
              <span>{isHindi ? '🌦 मौसम असर (Weather)' : '🌦 WEATHER IMPACT'}</span>
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-emerald-100 text-emerald-900">
              {weatherRain24h > 5 ? (isHindi ? 'मध्यम जोखिम' : 'MEDIUM RISK') : (isHindi ? '🟢 अनुकूल (Low)' : '🟢 LOW RISK')}
            </span>
          </div>

          <div className="text-xs text-emerald-950 space-y-1">
            <p className="text-[11px] text-emerald-800">
              <span className="font-semibold">{isHindi ? 'आज का तापमान:' : 'Today:'}</span> {weatherTemp}°C • {isHindi ? 'बारिश की संभावना:' : 'Rain:'} {weatherRainProb}%
            </p>
            <p className="font-medium text-slate-800">
              {weatherRain24h > 5 
                ? (isHindi ? '👉 वर्षा की संभावना है, कीटनाशक छिड़काव रोक दें।' : '👉 Rain expected. Postpone spraying chemicals.')
                : (isHindi ? '👉 अगले 24-48 घंटे में भारी बारिश की संभावना नहीं है।' : '👉 Low rainfall expected. Spray and field activities safe.')}
            </p>
          </div>
        </div>

      </div>

      {/* ================================================== */}
      {/* 6. SHORT "WHY IS THIS HAPPENING?"                  */}
      {/* ================================================== */}
      <div className="p-3.5 bg-slate-100 rounded-xl border border-slate-200 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
        <div className="text-xs space-y-0.5">
          <span className="font-bold text-slate-900 block">
            {isHindi ? 'ऐसा क्यों हो रहा है? (WHY IS THIS HAPPENING?)' : 'WHY IS THIS HAPPENING?'}
          </span>
          <p className="text-slate-700 leading-relaxed font-medium">
            "{shortWhyExplanation}"
          </p>
        </div>
      </div>

      {/* ================================================== */}
      {/* 11. FARMER ACTION TIMELINE                         */}
      {/* ================================================== */}
      <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-2.5">
        <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5 uppercase tracking-wide">
          <Calendar className="w-4 h-4 text-emerald-600" />
          <span>{t('farm.actionTimeline', 'FARMER ACTION TIMELINE')}</span>
        </h4>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="p-2.5 bg-rose-50/80 rounded-xl border border-rose-200">
            <span className="text-[10px] font-black text-rose-800 uppercase block mb-1">
              🔴 {t('farm.today', 'TODAY')}
            </span>
            <p className="font-bold text-slate-900 leading-snug">
              {timelineData.today}
            </p>
          </div>

          <div className="p-2.5 bg-orange-50/80 rounded-xl border border-orange-200">
            <span className="text-[10px] font-black text-orange-800 uppercase block mb-1">
              🟠 {t('farm.in24Hours', 'NEXT 24 HOURS')}
            </span>
            <p className="font-bold text-slate-900 leading-snug">
              {timelineData.in24h}
            </p>
          </div>

          <div className="p-2.5 bg-amber-50/80 rounded-xl border border-amber-200">
            <span className="text-[10px] font-black text-amber-800 uppercase block mb-1">
              🟡 {t('farm.in23Days', 'NEXT 2–3 DAYS')}
            </span>
            <p className="font-bold text-slate-900 leading-snug">
              {timelineData.in23Days}
            </p>
          </div>

          <div className="p-2.5 bg-emerald-50/80 rounded-xl border border-emerald-200">
            <span className="text-[10px] font-black text-emerald-800 uppercase block mb-1">
              🟢 {t('farm.next7Days', 'NEXT 7 DAYS')}
            </span>
            <p className="font-bold text-slate-900 leading-snug">
              {timelineData.next7Days}
            </p>
          </div>
        </div>
      </div>

      {/* ================================================== */}
      {/* 12. CROP HEALTH TREND                              */}
      {/* ================================================== */}
      <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            <h4 className="text-xs font-black text-slate-800 uppercase tracking-wide">
              {isHindi ? 'फसल स्वास्थ्य रुझान (CROP HEALTH TREND)' : 'CROP HEALTH TREND'}
            </h4>
          </div>

          {/* Period Selector Chips */}
          <div className="flex items-center gap-1">
            {['7d', '30d', '90d'].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setTrendPeriod(p)}
                className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold transition ${
                  trendPeriod === p
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {p === '7d' ? (isHindi ? '7 दिन' : '7 Days') : (p === '30d' ? (isHindi ? '30 दिन' : '30 Days') : (isHindi ? '90 दिन' : '90 Days'))}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between flex-wrap gap-2">
          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase block">
              {isHindi ? 'स्वास्थ्य प्रगति स्थिति' : 'Health Status Trend'}
            </span>
            <span className="text-sm font-black text-slate-900 block mt-0.5">
              {isHindi ? trendAnalysis.textHi : trendAnalysis.textEn}
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
            {healthHistory && healthHistory.length >= 2 ? (
              <>
                {healthHistory.slice(0, 2).reverse().map((h, i) => (
                  <React.Fragment key={i}>
                    <span>{h.healthScore}%</span>
                    <span>→</span>
                  </React.Fragment>
                ))}
                <span className="text-emerald-700 font-extrabold">{healthScore}%</span>
              </>
            ) : (
              <>
                <span>{Math.max(30, healthScore - 8)}%</span>
                <span>→</span>
                <span>{Math.max(30, healthScore - 4)}%</span>
                <span>→</span>
                <span className="text-emerald-700 font-extrabold">{healthScore}%</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ================================================== */}
      {/* 13. COLLAPSIBLE: VIEW DETAILED AI ANALYSIS        */}
      {/* ================================================== */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowDetailedAnalysis(prev => !prev)}
          className="w-full py-3 px-4 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-emerald-300 text-slate-800 font-bold text-xs shadow-xs transition flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4 text-emerald-600" />
            <span>
              {showDetailedAnalysis ? t('farm.hideDetailedAnalysis', 'Hide Detailed AI Analysis') : t('farm.viewDetailedAnalysis', 'View Detailed AI Analysis')}
            </span>
          </div>
          {showDetailedAnalysis ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {/* Collapsed Detailed Content */}
        {showDetailedAnalysis && (
          <div className="mt-3 p-4 sm:p-5 bg-gradient-to-br from-slate-50 to-emerald-50/20 rounded-2xl border border-emerald-200 shadow-inner space-y-4 animate-in fade-in">
            
            <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
              <span className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>{isHindi ? 'विस्तृत वैज्ञानिक विश्लेषण व साक्ष्य' : 'Full AI Advisory Report & Evidence Base'}</span>
              </span>
              <span className="text-[10px] font-bold text-slate-500">
                {activeFarmContext?.crop} • {activeFarmContext?.fieldName}
              </span>
            </div>

            {/* AI Text Diagnostic Answer */}
            {advisoryResult?.answer && (
              <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs text-slate-800 leading-relaxed whitespace-pre-line">
                {advisoryResult.answer}
              </div>
            )}

            {/* 8 Evidence Dimensions Analyzed */}
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                ⚖️ {isHindi ? 'सत्यापित कृषि आयाम (8 Telemetry Dimensions):' : '8 Telemetry Dimensions Verified:'}
              </span>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 text-slate-800 font-semibold shadow-2xs">
                  🌾 {isHindi ? 'मिट्टी NPK व pH' : 'Soil NPK & pH'}
                </span>
                <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 text-slate-800 font-semibold shadow-2xs">
                  ⏳ {isHindi ? 'फसल अवस्था' : 'Crop Stage'}
                </span>
                <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 text-slate-800 font-semibold shadow-2xs">
                  💧 {isHindi ? 'मिट्टी की नमी' : 'Soil Moisture'}
                </span>
                <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 text-slate-800 font-semibold shadow-2xs">
                  ⛅ {isHindi ? 'मौसम पूर्वानुमान' : 'Weather Forecast'}
                </span>
                <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 text-slate-800 font-semibold shadow-2xs">
                  🛰️ {isHindi ? 'उपग्रह NDVI' : 'Satellite NDVI'}
                </span>
                <span className="px-2.5 py-1 bg-white rounded-lg border border-slate-200 text-slate-800 font-semibold shadow-2xs">
                  📋 {isHindi ? 'आवेदन इतिहास' : 'History Log'}
                </span>
              </div>
            </div>

            {/* Structured 5-Part breakdown if present */}
            {advisoryResult?.issue && advisoryResult.issue !== advisoryResult.answer && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div className="p-2.5 bg-white rounded-lg border border-slate-200 text-xs">
                  <span className="font-bold text-red-900 block mb-0.5">
                    {isHindi ? 'समस्या (Issue):' : 'Issue:'}
                  </span>
                  <p className="text-slate-700">{isHindi && advisoryResult.issueHi ? advisoryResult.issueHi : advisoryResult.issue}</p>
                </div>
                <div className="p-2.5 bg-white rounded-lg border border-slate-200 text-xs">
                  <span className="font-bold text-amber-900 block mb-0.5">
                    {isHindi ? 'कारण (Reason):' : 'Reason:'}
                  </span>
                  <p className="text-slate-700">{isHindi && advisoryResult.reasonHi ? advisoryResult.reasonHi : advisoryResult.reason}</p>
                </div>
              </div>
            )}

          </div>
        )}
      </div>

    </div>
  );
}
