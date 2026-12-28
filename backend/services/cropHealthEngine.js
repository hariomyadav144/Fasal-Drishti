const Field = require('../models/Field');
const Crop = require('../models/Crop');
const Farm = require('../models/Farm');
const FarmerProfile = require('../models/FarmerProfile');
const CropScan = require('../models/CropScan');
const FieldMonitoringObservation = require('../models/FieldMonitoringObservation');
const CropHealthRecord = require('../models/CropHealthRecord');
const persistentStore = require('../utils/persistentStore');
const { getFarmWeather } = require('./weatherService');
const {
  isDbConnected,
  getStatelessFields,
  getStatelessCrops,
  getStatelessCropScans,
  getStatelessLatestObservation,
  saveStatelessHealthRecord,
} = require('../utils/statelessStore');

/**
 * Configurable 6-factor scientific weighted crop health model (sum = 1.00 = 100%).
 * Missing factors are NEVER treated as healthy defaults; weights are strictly
 * normalized over genuinely available factors, and insufficient coverage (<35%)
 * returns an honest "Insufficient Data / पर्याप्त डेटा उपलब्ध नहीं है" assessment.
 */
const ENGINE_VERSION = '2.2';

const DEFAULT_FACTOR_WEIGHTS = {
  soilHealth: 0.20,          // Soil health & lab/type profile (20%)
  waterMoisture: 0.20,       // Water & soil moisture / irrigation (20%)
  weatherSuitability: 0.15,  // Crop-specific weather suitability (15%)
  vegetationSatellite: 0.20, // Vegetation & Sentinel-2 NDVI (20%)
  diseasePest: 0.15,         // Disease & pest observations / scans (15%)
  growthManagement: 0.10,    // Crop growth stage, sowing & management (10%)
};

/**
 * Crop-specific agronomic thresholds for temperature, humidity, soil pH, and water demand.
 */
const CROP_THRESHOLDS = {
  wheat: {
    optimalTempMin: 12,
    optimalTempMax: 25,
    heatStressTemp: 31,
    coldStressTemp: 5,
    optimalHumidityMin: 35,
    optimalHumidityMax: 75,
    optimalPhMin: 6.0,
    optimalPhMax: 7.5,
    waterDemand: 'medium',
    optimalMoistureMin: 48,
    optimalMoistureMax: 70,
    idealSeasons: ['rabi'],
    soilScores: { loam: 85, alluvial: 84, black: 78, clayey: 71, red: 68, sandy: 63, laterite: 57 },
    preferredSoils: ['alluvial', 'loam', 'clayey', 'black'],
    cycleDays: 125,
  },
  paddy: {
    optimalTempMin: 22,
    optimalTempMax: 34,
    heatStressTemp: 39,
    coldStressTemp: 16,
    optimalHumidityMin: 55,
    optimalHumidityMax: 90,
    optimalPhMin: 5.5,
    optimalPhMax: 7.2,
    waterDemand: 'high',
    optimalMoistureMin: 62,
    optimalMoistureMax: 88,
    idealSeasons: ['kharif'],
    soilScores: { clayey: 86, alluvial: 83, black: 78, loam: 76, red: 65, laterite: 56, sandy: 50 },
    preferredSoils: ['alluvial', 'clayey', 'loam', 'black'],
    cycleDays: 130,
  },
  mustard: {
    optimalTempMin: 10,
    optimalTempMax: 25,
    heatStressTemp: 30,
    coldStressTemp: 4,
    optimalHumidityMin: 35,
    optimalHumidityMax: 72,
    optimalPhMin: 6.0,
    optimalPhMax: 7.6,
    waterDemand: 'low',
    optimalMoistureMin: 35,
    optimalMoistureMax: 58,
    idealSeasons: ['rabi'],
    soilScores: { sandy: 85, alluvial: 83, loam: 81, red: 72, black: 68, clayey: 60, laterite: 58 },
    preferredSoils: ['alluvial', 'sandy loam', 'loam'],
    cycleDays: 115,
  },
  maize: {
    optimalTempMin: 20,
    optimalTempMax: 32,
    heatStressTemp: 37,
    coldStressTemp: 12,
    optimalHumidityMin: 45,
    optimalHumidityMax: 80,
    optimalPhMin: 5.8,
    optimalPhMax: 7.5,
    waterDemand: 'medium',
    optimalMoistureMin: 46,
    optimalMoistureMax: 72,
    idealSeasons: ['kharif', 'zaid'],
    soilScores: { loam: 84, alluvial: 82, sandy: 79, red: 73, black: 71, clayey: 64, laterite: 60 },
    preferredSoils: ['alluvial', 'sandy loam', 'loam', 'red'],
    cycleDays: 105,
  },
  cotton: {
    optimalTempMin: 21,
    optimalTempMax: 35,
    heatStressTemp: 40,
    coldStressTemp: 15,
    optimalHumidityMin: 40,
    optimalHumidityMax: 75,
    optimalPhMin: 6.0,
    optimalPhMax: 8.2,
    waterDemand: 'medium',
    optimalMoistureMin: 42,
    optimalMoistureMax: 68,
    idealSeasons: ['kharif'],
    soilScores: { black: 87, loam: 79, alluvial: 78, red: 71, clayey: 67, sandy: 61, laterite: 58 },
    preferredSoils: ['black', 'regur', 'alluvial', 'loam'],
    cycleDays: 160,
  },
  sugarcane: {
    optimalTempMin: 22,
    optimalTempMax: 35,
    heatStressTemp: 40,
    coldStressTemp: 14,
    optimalHumidityMin: 50,
    optimalHumidityMax: 85,
    optimalPhMin: 6.0,
    optimalPhMax: 7.8,
    waterDemand: 'high',
    optimalMoistureMin: 58,
    optimalMoistureMax: 84,
    idealSeasons: ['year-round', 'kharif', 'rabi'],
    soilScores: { alluvial: 85, loam: 83, black: 80, clayey: 74, red: 66, sandy: 57, laterite: 55 },
    preferredSoils: ['alluvial', 'loam', 'black'],
    cycleDays: 300,
  },
  tomato: {
    optimalTempMin: 18,
    optimalTempMax: 29,
    heatStressTemp: 35,
    coldStressTemp: 10,
    optimalHumidityMin: 45,
    optimalHumidityMax: 75,
    optimalPhMin: 5.8,
    optimalPhMax: 7.2,
    waterDemand: 'medium',
    optimalMoistureMin: 48,
    optimalMoistureMax: 72,
    idealSeasons: ['rabi', 'zaid', 'kharif'],
    soilScores: { loam: 86, sandy: 81, alluvial: 80, red: 74, black: 70, clayey: 61, laterite: 59 },
    preferredSoils: ['loam', 'sandy loam', 'alluvial', 'red'],
    cycleDays: 95,
  },
  potato: {
    optimalTempMin: 14,
    optimalTempMax: 24,
    heatStressTemp: 30,
    coldStressTemp: 6,
    optimalHumidityMin: 50,
    optimalHumidityMax: 80,
    optimalPhMin: 5.2,
    optimalPhMax: 6.8,
    waterDemand: 'medium',
    optimalMoistureMin: 50,
    optimalMoistureMax: 74,
    idealSeasons: ['rabi'],
    soilScores: { sandy: 86, loam: 84, alluvial: 80, red: 72, black: 65, clayey: 56, laterite: 57 },
    preferredSoils: ['sandy loam', 'alluvial', 'loam'],
    cycleDays: 95,
  },
  soybean: {
    optimalTempMin: 20,
    optimalTempMax: 31,
    heatStressTemp: 36,
    coldStressTemp: 13,
    optimalHumidityMin: 50,
    optimalHumidityMax: 80,
    optimalPhMin: 6.0,
    optimalPhMax: 7.2,
    waterDemand: 'medium',
    optimalMoistureMin: 45,
    optimalMoistureMax: 70,
    idealSeasons: ['kharif'],
    soilScores: { black: 86, loam: 82, alluvial: 79, red: 73, clayey: 68, sandy: 60, laterite: 58 },
    preferredSoils: ['black', 'regur', 'loam', 'alluvial'],
    cycleDays: 105,
  },
  gram: {
    optimalTempMin: 12,
    optimalTempMax: 26,
    heatStressTemp: 32,
    coldStressTemp: 6,
    optimalHumidityMin: 35,
    optimalHumidityMax: 68,
    optimalPhMin: 6.0,
    optimalPhMax: 7.8,
    waterDemand: 'low',
    optimalMoistureMin: 34,
    optimalMoistureMax: 58,
    idealSeasons: ['rabi'],
    soilScores: { loam: 84, alluvial: 82, black: 80, sandy: 77, red: 71, clayey: 63, laterite: 58 },
    preferredSoils: ['alluvial', 'black', 'sandy loam'],
    cycleDays: 110,
  },
  onion: {
    optimalTempMin: 15,
    optimalTempMax: 28,
    heatStressTemp: 35,
    coldStressTemp: 8,
    optimalHumidityMin: 45,
    optimalHumidityMax: 72,
    optimalPhMin: 6.0,
    optimalPhMax: 7.4,
    waterDemand: 'medium',
    optimalMoistureMin: 45,
    optimalMoistureMax: 68,
    idealSeasons: ['rabi', 'kharif'],
    soilScores: { sandy: 85, loam: 83, alluvial: 80, red: 74, black: 68, clayey: 58, laterite: 57 },
    preferredSoils: ['sandy loam', 'alluvial', 'loam'],
    cycleDays: 115,
  },
};

function resolveCropThresholdKey(cropName) {
  const s = String(cropName || '').toLowerCase().trim();
  if (!s) return null;
  if (s.includes('wheat') || s.includes('गेहूं') || s.includes('gehu')) return 'wheat';
  if (s.includes('paddy') || s.includes('rice') || s.includes('धान') || s.includes('चावल')) return 'paddy';
  if (s.includes('mustard') || s.includes('सरसों') || s.includes('sarson')) return 'mustard';
  if (s.includes('maize') || s.includes('corn') || s.includes('मक्का')) return 'maize';
  if (s.includes('cotton') || s.includes('कपास')) return 'cotton';
  if (s.includes('sugarcane') || s.includes('गन्ना')) return 'sugarcane';
  if (s.includes('tomato') || s.includes('टमाटर')) return 'tomato';
  if (s.includes('potato') || s.includes('आलू')) return 'potato';
  if (s.includes('soybean') || s.includes('सोयाबीन')) return 'soybean';
  if (s.includes('gram') || s.includes('chana') || s.includes('चना')) return 'gram';
  if (s.includes('onion') || s.includes('प्याज')) return 'onion';
  return null;
}

function getCropThresholds(cropName) {
  const key = resolveCropThresholdKey(cropName);
  return key ? CROP_THRESHOLDS[key] : {
    optimalTempMin: 18,
    optimalTempMax: 32,
    heatStressTemp: 38,
    coldStressTemp: 8,
    optimalHumidityMin: 40,
    optimalHumidityMax: 80,
    optimalPhMin: 6.0,
    optimalPhMax: 7.5,
    waterDemand: 'medium',
    optimalMoistureMin: 45,
    optimalMoistureMax: 72,
    idealSeasons: ['kharif', 'rabi'],
    soilScores: { alluvial: 81, loam: 82, black: 77, red: 70, clayey: 69, sandy: 63, laterite: 58 },
    preferredSoils: ['alluvial', 'loam', 'black'],
    cycleDays: 120,
  };
}

function resolveSoilClassKey(soilType) {
  const s = String(soilType || '').toLowerCase();
  if (!s) return null;
  if (s.includes('sandy')) return 'sandy';
  if (s.includes('alluvial')) return 'alluvial';
  if (s.includes('black') || s.includes('regur')) return 'black';
  if (s.includes('clay')) return 'clayey';
  if (s.includes('red') || s.includes('yellow')) return 'red';
  if (s.includes('laterite')) return 'laterite';
  if (s.includes('loam')) return 'loam';
  return 'loam';
}

/**
 * 1. Soil Health Evaluation (Weight: 20%)
 * Strictly uses real soil lab test reports, nutrient deficiency logs, and declared soil type.
 */
function evaluateSoilHealth(field, observation, telemetry = {}) {
  const soilReport = telemetry.soilTest || observation?.soilTestReport || field?.soilTestReports?.[0] || null;
  const nutrientAdv = telemetry.nutrientAdvisory || observation?.nutrientAdvisory || null;
  const soilType = String(telemetry.soilType ?? field?.soilType ?? '').trim();
  const thresholds = getCropThresholds(field?.crop);

  const hasLabData = Boolean(
    soilReport &&
    (typeof soilReport.ph === 'number' ||
      typeof soilReport.nitrogenKgPerHa === 'number' ||
      typeof soilReport.phosphorusKgPerHa === 'number' ||
      typeof soilReport.potassiumKgPerHa === 'number' ||
      typeof soilReport.organicCarbon === 'number')
  );
  const hasNutrientSignal = Boolean(nutrientAdv && nutrientAdv.status);
  const hasSoilType = Boolean(soilType && soilType.length > 1);
  const notesText = String(field?.notes || '').toLowerCase();
  const hasDeficiencyNote = /deficien|nitrogen|urea|zinc|chlorosis|कमी|पीला|उर्वरक/i.test(notesText);

  if (!hasLabData && !hasNutrientSignal && !hasSoilType && !hasDeficiencyNote) {
    return null;
  }

  let score = hasLabData ? 86 : 74;
  const detailsEn = [];
  const detailsHi = [];

  if (hasSoilType) {
    const soilKey = resolveSoilClassKey(soilType);
    const cropSoilAffinity = soilKey && thresholds.soilScores?.[soilKey]
      ? thresholds.soilScores[soilKey]
      : (thresholds.preferredSoils.some(ps => soilType.toLowerCase().includes(ps)) ? 79 : 68);

    if (!hasLabData) {
      score = cropSoilAffinity;
    } else {
      // Combine lab baseline with declared soil structural suitability
      score = Math.round(score * 0.72 + cropSoilAffinity * 0.28);
    }

    const irrLower = String(field?.irrigationMethod || '').toLowerCase();
    if (irrLower.includes('drip')) {
      score += soilKey === 'sandy' ? 5 : 2;
    } else if (irrLower.includes('rainfed')) {
      score -= thresholds.waterDemand === 'high' ? 8 : (thresholds.waterDemand === 'medium' ? 4 : 1);
    } else if (irrLower.includes('flood') && soilKey === 'clayey' && thresholds.waterDemand !== 'high') {
      score -= 4;
    }

    if (cropSoilAffinity >= 80) {
      detailsEn.push(`${soilType} well-suited for ${field?.crop || 'crop'} (${cropSoilAffinity}/100 fit)`);
      detailsHi.push(`${soilType} ${field?.crop || 'फसल'} के लिए उत्तम (${cropSoilAffinity}/100)`);
    } else if (cropSoilAffinity < 65) {
      detailsEn.push(`${soilType} suboptimal retention/texture for ${field?.crop || 'crop'}`);
      detailsHi.push(`${soilType} इस फसल के लिए कम अनुकूल है`);
    } else {
      detailsEn.push(`Soil profile: ${soilType} (${cropSoilAffinity}/100 crop fit)`);
      detailsHi.push(`मिट्टी: ${soilType} (अनुकूलता ${cropSoilAffinity}/100)`);
    }
  }

  if (hasLabData) {
    if (typeof soilReport.ph === 'number') {
      const ph = soilReport.ph;
      if (ph < thresholds.optimalPhMin - 0.8 || ph > thresholds.optimalPhMax + 0.8) {
        score -= 20;
        detailsEn.push(`Critical soil pH (${ph}) outside crop range (${thresholds.optimalPhMin}-${thresholds.optimalPhMax})`);
        detailsHi.push(`मिट्टी का pH (${ph}) असंतुलित है`);
      } else if (ph < thresholds.optimalPhMin || ph > thresholds.optimalPhMax) {
        score -= 10;
        detailsEn.push(`Slightly suboptimal soil pH (${ph})`);
        detailsHi.push(`मिट्टी का pH (${ph}) थोड़ा असमान है`);
      } else {
        score += 4;
        detailsEn.push(`Balanced soil pH (${ph})`);
        detailsHi.push(`संतुलित मिट्टी pH (${ph})`);
      }
    }
    if (typeof soilReport.organicCarbon === 'number' && soilReport.organicCarbon < 0.4) {
      score -= 10;
      detailsEn.push(`Low organic carbon (${soilReport.organicCarbon}%)`);
      detailsHi.push(`जैविक कार्बन कम (${soilReport.organicCarbon}%)`);
    }
    if (typeof soilReport.nitrogenKgPerHa === 'number' && soilReport.nitrogenKgPerHa < 140) {
      score -= 14;
      detailsEn.push('Nitrogen deficiency in soil test');
      detailsHi.push('मृदा परीक्षण में नाइट्रोजन की कमी');
    }
    if (typeof soilReport.phosphorusKgPerHa === 'number' && soilReport.phosphorusKgPerHa < 12) {
      score -= 10;
      detailsEn.push('Low available phosphorus');
      detailsHi.push('फास्फोरस स्तर कम');
    }
    if (typeof soilReport.potassiumKgPerHa === 'number' && soilReport.potassiumKgPerHa < 120) {
      score -= 10;
      detailsEn.push('Low available potassium');
      detailsHi.push('पोटाश स्तर कम');
    }
  }

  if (hasNutrientSignal) {
    if (nutrientAdv.status === 'Application Due' || nutrientAdv.status === 'Deficient') {
      score -= 18;
      detailsEn.push(nutrientAdv.recommendation || 'Nutrient/fertilizer deficiency reported');
      detailsHi.push(nutrientAdv.recommendationHi || 'खाद व पोषक तत्वों की कमी');
    } else if (nutrientAdv.status === 'Review Required') {
      score -= 10;
      detailsEn.push(nutrientAdv.recommendation || 'Micronutrient review needed');
      detailsHi.push(nutrientAdv.recommendationHi || 'सूक्ष्म पोषक तत्व जांच आवश्यक');
    } else if (nutrientAdv.status === 'Optimal') {
      score += 4;
    }
  }

  if (hasDeficiencyNote && !hasNutrientSignal) {
    score -= 16;
    detailsEn.push('Possible nutrient stress noted in farm observation');
    detailsHi.push('खेत के नोट्स में पोषक तत्व की कमी का संकेत');
  }

  return {
    score: Math.max(15, Math.min(100, Math.round(score))),
    dataQuality: hasLabData ? 'measured' : 'partial',
    detail: detailsEn.join(' • ') || 'Soil profile evaluated',
    detailHi: detailsHi.join(' • ') || 'मृदा प्रोफ़ाइल का मूल्यांकन किया गया',
    hasLabData,
  };
}

/**
 * 2. Water & Soil Moisture Evaluation (Weight: 20%)
 * Weighs moisture deficit more severely for water-intensive crops like Paddy.
 */
function evaluateWaterMoisture(field, observation, telemetry = {}, weatherInput = null) {
  const moistureObj = telemetry.moistureStatus || observation?.moistureStatus || null;
  const irrigationAdv = telemetry.irrigationAdvisory || observation?.irrigationAdvisory || null;
  const explicitMoisturePct = typeof telemetry.soilMoisturePercent === 'number'
    ? telemetry.soilMoisturePercent
    : (typeof field?.sensorData?.[0]?.soilMoisturePercent === 'number' ? field.sensorData[0].soilMoisturePercent : null);
  const irrigationHistory = Array.isArray(field?.irrigationHistory) ? field.irrigationHistory : [];
  const thresholds = getCropThresholds(field?.crop);

  const liveSatSoilVol = weatherInput?.isLive && typeof weatherInput.soilMoistureVolumetric === 'number'
    ? weatherInput.soilMoistureVolumetric
    : null;

  const explicitIrrMethod = String(field?.irrigationMethod || '').trim();
  const hasTelemetry = Boolean(
    explicitMoisturePct !== null ||
    liveSatSoilVol !== null ||
    (moistureObj && (typeof moistureObj.indicatorScore === 'number' || typeof moistureObj.moistureScore === 'number' || moistureObj.status)) ||
    (irrigationAdv && irrigationAdv.urgency)
  );
  const hasIrrigationLog = irrigationHistory.length > 0;
  const hasDeclaredIrrigation = Boolean(field?.crop && explicitIrrMethod && explicitIrrMethod.length > 1);

  if (!hasTelemetry && !hasIrrigationLog && !hasDeclaredIrrigation) {
    return null;
  }

  let score = null;
  let dataQuality = (explicitMoisturePct !== null || moistureObj) ? 'measured' : 'partial';
  const detailsEn = [];
  const detailsHi = [];

  const minM = thresholds.optimalMoistureMin || 45;
  const maxM = thresholds.optimalMoistureMax || 72;
  const midM = (minM + maxM) / 2;
  const halfM = Math.max(8, (maxM - minM) / 2);

  const scoreMoisturePercent = (pct) => {
    if (pct >= minM && pct <= maxM) {
      return Math.round(95 - (Math.abs(pct - midM) / halfM) * 10);
    }
    if (pct < minM) {
      const deficit = minM - pct;
      const slope = thresholds.waterDemand === 'high' ? 1.85 : (thresholds.waterDemand === 'low' ? 1.15 : 1.45);
      return Math.round(83 - deficit * slope);
    }
    const excess = pct - maxM;
    const excessSlope = thresholds.waterDemand === 'low' ? 1.9 : (thresholds.waterDemand === 'high' ? 0.65 : 1.25);
    return Math.round(83 - excess * excessSlope);
  };

  if (explicitMoisturePct !== null) {
    score = scoreMoisturePercent(explicitMoisturePct);
    detailsEn.push(`Measured soil moisture: ${explicitMoisturePct}%`);
    detailsHi.push(`मापी गई मिट्टी नमी: ${explicitMoisturePct}%`);
  }

  const rawIndicator = typeof moistureObj?.indicatorScore === 'number'
    ? moistureObj.indicatorScore
    : (typeof moistureObj?.moistureScore === 'number' ? moistureObj.moistureScore : null);

  if (score === null && rawIndicator !== null) {
    score = rawIndicator;
    if (thresholds.waterDemand === 'high' && rawIndicator < 60) {
      score = Math.max(15, rawIndicator - 8);
    } else if (thresholds.waterDemand === 'low' && rawIndicator > 85) {
      score = Math.max(45, rawIndicator - 10);
    }
    detailsEn.push(moistureObj.explanation || `Moisture index ${rawIndicator}%`);
    detailsHi.push(moistureObj.explanationHi || `नमी सूचकांक ${rawIndicator}%`);
  }

  if (score === null && liveSatSoilVol !== null) {
    // Convert volumetric m3/m3 (approx 0.08..0.46) into crop-available moisture % modulated by soil retention & irrigation
    const soilKey = resolveSoilClassKey(field?.soilType);
    const soilRetention = soilKey === 'clayey' ? 1.16 : (soilKey === 'black' ? 1.12 : (soilKey === 'alluvial' ? 1.05 : (soilKey === 'sandy' ? 0.80 : 1.0)));
    const irrMethod = String(field?.irrigationMethod || '').toLowerCase();
    const irrOffset = irrMethod.includes('drip') ? 10 : (irrMethod.includes('flood') || irrMethod.includes('canal') ? 8 : (irrMethod.includes('sprinkler') ? 6 : (irrMethod.includes('tube') ? 5 : 0)));
    const et0Penalty = typeof weatherInput.evapotranspirationMm === 'number' ? Math.max(0, (weatherInput.evapotranspirationMm - 4.0) * 2.2) : 0;
    const estPct = Math.max(12, Math.min(96, Math.round((liveSatSoilVol / 0.42) * 78 * soilRetention + irrOffset - et0Penalty)));
    score = scoreMoisturePercent(estPct);
    dataQuality = 'estimated';
    detailsEn.push(`Satellite root-zone moisture ~${estPct}% (ET0 ${weatherInput.evapotranspirationMm ?? 'N/A'}mm)`);
    detailsHi.push(`उपग्रह व मौसम आधारित मिट्टी नमी ~${estPct}%`);
  }

  if (score === null && moistureObj?.status) {
    const st = String(moistureObj.status).toLowerCase();
    if (st === 'adequate' || st === 'optimal') score = 88;
    else if (st === 'moderate' || st === 'decreasing') score = thresholds.waterDemand === 'high' ? 60 : 68;
    else if (st === 'becoming dry' || st === 'low') score = thresholds.waterDemand === 'high' ? 38 : 48;
    else if (st.includes('irrigation') || st === 'critical') score = 32;
    else if (st === 'waterlogged') score = thresholds.waterDemand === 'high' ? 76 : 42;
    else score = 65;

    detailsEn.push(moistureObj.explanation || `Soil moisture is ${moistureObj.status}`);
    detailsHi.push(moistureObj.explanationHi || `मिट्टी में नमी: ${moistureObj.statusHi || moistureObj.status}`);
  }

  if (score === null && irrigationAdv?.urgency) {
    const urg = irrigationAdv.urgency;
    if (urg === 'Immediate') score = thresholds.waterDemand === 'high' ? 34 : 42;
    else if (urg === 'Within 24-48h') score = 62;
    else if (urg === 'Low') score = 80;
    else if (urg === 'Hold (Rain Incoming)') score = 86;
    else score = 88;

    detailsEn.push(irrigationAdv.recommendation || `Irrigation urgency: ${urg}`);
    detailsHi.push(irrigationAdv.recommendationHi || `सिंचाई आवश्यकता: ${urg}`);
  }

  if (score === null && hasIrrigationLog) {
    const latestIrr = irrigationHistory[irrigationHistory.length - 1];
    const daysSince = latestIrr?.date ? (Date.now() - new Date(latestIrr.date).getTime()) / (1000 * 60 * 60 * 24) : 14;
    if (daysSince <= 7) score = 82;
    else if (daysSince <= 14) score = thresholds.waterDemand === 'high' ? 56 : 70;
    else score = thresholds.waterDemand === 'high' ? 38 : 52;
    detailsEn.push(`Last irrigation logged ${Math.round(daysSince)} day(s) ago (${field?.irrigationMethod || latestIrr.method || 'Standard'})`);
    detailsHi.push(`अंतिम सिंचाई ${Math.round(daysSince)} दिन पहले दर्ज`);
  }

  if (score === null && hasDeclaredIrrigation) {
    const irrLower = explicitIrrMethod.toLowerCase();
    const soilKey = resolveSoilClassKey(field?.soilType);
    if (irrLower.includes('drip')) {
      score = thresholds.waterDemand === 'high' ? 68 : 85;
    } else if (irrLower.includes('sprinkler')) {
      score = thresholds.waterDemand === 'high' ? 66 : 80;
    } else if (irrLower.includes('flood') || irrLower.includes('canal')) {
      score = thresholds.waterDemand === 'high' ? 84 : (thresholds.waterDemand === 'low' ? 64 : 74);
    } else if (irrLower.includes('tube')) {
      score = thresholds.waterDemand === 'high' ? 76 : 78;
    } else if (irrLower.includes('rainfed')) {
      score = thresholds.waterDemand === 'high' ? 38 : (thresholds.waterDemand === 'low' ? 66 : 52);
    } else {
      score = 72;
    }
    if (soilKey === 'sandy' && irrLower.includes('rainfed')) score -= 8;
    else if (soilKey === 'black' && irrLower.includes('rainfed')) score += 4;
    dataQuality = 'partial';
    detailsEn.push(`Irrigation setup: ${explicitIrrMethod} for ${thresholds.waterDemand}-water crop`);
    detailsHi.push(`सिंचाई प्रणाली: ${explicitIrrMethod}`);
  }

  if (score === null) return null;

  if (field?.irrigationMethod === 'Drip Irrigation' && explicitMoisturePct === null && liveSatSoilVol === null) {
    score = Math.min(100, score + 3);
  }

  return {
    score: Math.max(10, Math.min(100, Math.round(score))),
    dataQuality,
    detail: detailsEn.join(' • '),
    detailHi: detailsHi.join(' • '),
  };
}

/**
 * 3. Crop-Specific Weather Suitability (Weight: 15%)
 * Smooth continuous thermal & humidity scoring around crop-specific optimal ranges.
 */
function evaluateWeatherSuitability(weatherData, cropName) {
  if (!weatherData) return null;

  const temp = typeof weatherData.temperature === 'number'
    ? weatherData.temperature
    : (typeof weatherData.temp === 'number' ? weatherData.temp : null);
  const humidity = typeof weatherData.relativeHumidity === 'number'
    ? weatherData.relativeHumidity
    : (typeof weatherData.humidity === 'number' ? weatherData.humidity : null);
  const rain24h = typeof weatherData.forecastRainfall24h === 'number'
    ? weatherData.forecastRainfall24h
    : (typeof weatherData.recentRainfallMm === 'number'
      ? weatherData.recentRainfallMm
      : (typeof weatherData.precipitationSum24h === 'number'
        ? weatherData.precipitationSum24h
        : (typeof weatherData.precipitation === 'number' ? weatherData.precipitation : 0)));

  if (temp === null && humidity === null) return null;

  const t = getCropThresholds(cropName);
  let score = 94;
  const detailsEn = [];
  const detailsHi = [];

  if (temp !== null) {
    const idealTemp = (t.optimalTempMin + t.optimalTempMax) / 2;
    const halfSpan = Math.max(2, (t.optimalTempMax - t.optimalTempMin) / 2);
    detailsEn.push(`${temp}°C`);
    detailsHi.push(`${temp}°C तापमान`);

    if (temp >= t.heatStressTemp) {
      const overHeat = temp - t.optimalTempMax;
      score = Math.min(score, Math.round(84 - overHeat * 3.6 - (temp - t.heatStressTemp) * 1.4));
      detailsEn.push(`Heat stress for ${cropName || 'crop'} (>${t.heatStressTemp}°C)`);
      detailsHi.push(`${cropName || 'फसल'} के लिए अत्यधिक गर्मी तनाव`);
    } else if (temp > t.optimalTempMax) {
      const excessT = temp - t.optimalTempMax;
      score = Math.min(score, Math.round(84 - excessT * 3.1));
      detailsEn.push(`Warm for ${cropName || 'crop'} (ideal ${t.optimalTempMin}-${t.optimalTempMax}°C)`);
      detailsHi.push(`आदर्श तापमान से अधिक गर्मी`);
    } else if (temp <= t.coldStressTemp) {
      const underCold = t.optimalTempMin - temp;
      score = Math.min(score, Math.round(84 - underCold * 3.4 - (t.coldStressTemp - temp) * 1.4));
      detailsEn.push(`Cold stress for ${cropName || 'crop'} (<=${t.coldStressTemp}°C)`);
      detailsHi.push('अत्यधिक ठंड का तनाव');
    } else if (temp < t.optimalTempMin) {
      const coolT = t.optimalTempMin - temp;
      score = Math.min(score, Math.round(84 - coolT * 2.9));
      detailsEn.push(`Cooler than ideal (${t.optimalTempMin}-${t.optimalTempMax}°C)`);
      detailsHi.push('आदर्श सीमा से कम तापमान');
    } else {
      score = Math.round(96 - (Math.abs(temp - idealTemp) / halfSpan) * 10);
      detailsEn.push(`Optimal temperature for ${cropName || 'crop'}`);
      detailsHi.push('फसल के लिए उत्तम तापमान');
    }
  }

  if (humidity !== null) {
    detailsEn.push(`${humidity}% RH`);
    detailsHi.push(`${humidity}% आर्द्रता`);
    if (humidity > t.optimalHumidityMax) {
      const excessH = humidity - t.optimalHumidityMax;
      score -= Math.round(excessH * (humidity > 85 ? 0.95 : 0.45));
      if (humidity > Math.max(84, t.optimalHumidityMax + 6)) {
        detailsEn.push('High fungal humidity risk');
        detailsHi.push('उच्च नमी से फफूंद रोग जोखिम');
      }
    } else if (humidity < t.optimalHumidityMin) {
      const deficitH = t.optimalHumidityMin - humidity;
      score -= Math.round(deficitH * 0.55);
      if (humidity < t.optimalHumidityMin - 8) {
        detailsEn.push('Dry air increases crop transpiration');
        detailsHi.push('शुष्क हवा से नमी हानि');
      }
    }
  }

  if (rain24h > 40 && t.waterDemand !== 'high') {
    score -= Math.round(Math.min(24, (rain24h - 35) * 0.6));
    detailsEn.push(`Heavy rain risk (${rain24h}mm)`);
    detailsHi.push(`भारी वर्षा जोखिम (${rain24h}mm)`);
  } else if (rain24h > 65) {
    score -= 14;
    detailsEn.push(`Excessive rainfall (${rain24h}mm)`);
    detailsHi.push(`अत्यधिक वर्षा (${rain24h}mm)`);
  } else if (rain24h > 2 && rain24h <= 25 && t.waterDemand !== 'low') {
    score += 2;
  }

  return {
    score: Math.max(15, Math.min(100, Math.round(score))),
    dataQuality: 'measured',
    detail: detailsEn.join(' • '),
    detailHi: detailsHi.join(' • '),
  };
}

/**
 * 4. Vegetation & Satellite Indicators (Weight: 20%)
 * Requires genuine satellite NDVI/vegetation data; never invents default NDVI.
 */
function evaluateVegetationSatellite(satelliteData) {
  if (!satelliteData || satelliteData.available !== true) return null;

  const ndvi = typeof satelliteData.ndviMean === 'number' ? satelliteData.ndviMean : null;
  let score = typeof satelliteData.vegetationHealthScore === 'number' ? satelliteData.vegetationHealthScore : null;

  if (ndvi === null && score === null) return null;

  if (ndvi !== null && score === null) {
    if (ndvi >= 0.72) score = Math.round(84 + Math.min(14, (ndvi - 0.72) * 70));
    else if (ndvi >= 0.55) score = Math.round(68 + ((ndvi - 0.55) / 0.17) * 16);
    else if (ndvi >= 0.35) score = Math.round(45 + ((ndvi - 0.35) / 0.20) * 23);
    else score = Math.max(18, Math.round(ndvi * 115));
  }

  return {
    score: Math.max(15, Math.min(100, Math.round(score))),
    dataQuality: 'measured',
    detail: ndvi !== null
      ? `Sentinel-2 NDVI: ${ndvi.toFixed(2)} (${satelliteData.healthStatus || 'Measured Canopy'})`
      : `Vegetation score ${score}%`,
    detailHi: ndvi !== null
      ? `उपग्रह NDVI: ${ndvi.toFixed(2)} (${satelliteData.healthStatusHi || 'मापा गया वानस्पतिक सूचकांक'})`
      : `वानस्पतिक स्वास्थ्य ${score}%`,
  };
}

/**
 * 5. Disease & Pest Assessment (Weight: 15%)
 * Evaluates actual leaf scans, active pest reports, or field alerts only.
 */
function evaluateDiseasePest(latestScan, telemetry = {}, field = null) {
  const pestReport = telemetry.pestObservation || null;
  const notesText = String(field?.notes || '').toLowerCase();
  const hasNotesPest = /pest|aphid|rust|blight|wilt|mildew|borer|fungus|spotted|insect|कीट|रोग|झुलसा|कीड़ा|धब्बा/i.test(notesText);

  if (!latestScan && !pestReport && !hasNotesPest) {
    return null;
  }

  let score = 90;
  let detailEn = '';
  let detailHi = '';

  if (latestScan) {
    const severity = String(latestScan.severity || 'Medium');
    const problem = latestScan.detectedProblem || 'Observed symptom';
    const problemHi = latestScan.detectedProblemHi || problem;
    let base = typeof latestScan.healthScore === 'number' ? latestScan.healthScore : 72;

    if (severity === 'None (Healthy)') {
      base = Math.max(base, 92);
      detailEn = `Latest leaf scan healthy (${latestScan.cropName || field?.crop || 'Crop'})`;
      detailHi = `नवीनतम पत्ती जांच में फसल स्वस्थ (${latestScan.cropName || field?.crop || 'फसल'})`;
    } else if (severity === 'Low') {
      base = Math.min(base, 78);
      detailEn = `Low severity issue: ${problem}`;
      detailHi = `हल्का संक्रमण: ${problemHi}`;
    } else if (severity === 'Medium') {
      base = Math.min(base, 60);
      detailEn = `Moderate pest/disease stress: ${problem}`;
      detailHi = `मध्यम रोग/कीट प्रभाव: ${problemHi}`;
    } else if (severity === 'High') {
      base = Math.min(base, 42);
      detailEn = `High severity infection: ${problem}`;
      detailHi = `गंभीर रोग/कीट संक्रमण: ${problemHi}`;
    } else {
      base = Math.min(base, 25);
      detailEn = `Critical crop infection: ${problem}`;
      detailHi = `अत्यंत गंभीर संक्रमण: ${problemHi}`;
    }

    if (latestScan.createdAt) {
      const ageDays = (Date.now() - new Date(latestScan.createdAt).getTime()) / (1000 * 60 * 60 * 24);
      if (ageDays > 21) base = Math.round(base * 0.94);
    }
    score = base;
  }

  if (pestReport) {
    const sev = String(pestReport.severity || 'medium').toLowerCase();
    const pestScore = sev === 'none' ? 92 : (sev === 'low' ? 74 : (sev === 'high' ? 38 : (sev === 'critical' ? 24 : 54)));
    score = latestScan ? Math.round((score + pestScore) / 2) : pestScore;
    const desc = pestReport.summary || `Pest observation (${sev})`;
    detailEn = detailEn ? `${detailEn} • ${desc}` : desc;
    detailHi = detailHi ? `${detailHi} • कीट अवलोकन (${sev})` : `कीट अवलोकन: ${pestReport.summaryHi || desc}`;
  } else if (hasNotesPest && !latestScan) {
    score = 52;
    detailEn = 'Pest/disease concern noted in farm log';
    detailHi = 'खेत रिकॉर्ड में कीट/रोग की समस्या दर्ज है';
  }

  return {
    score: Math.max(15, Math.min(100, Math.round(score))),
    dataQuality: (latestScan || pestReport) ? 'measured' : 'partial',
    detail: detailEn,
    detailHi,
  };
}

/**
 * 6. Crop Growth Stage & Management Assessment (Weight: 10%)
 */
function evaluateGrowthManagement(field) {
  if (!field || !field.crop) return null;
  const hasExplicitStage = Boolean(field.cropStage && String(field.cropStage).trim());
  const hasSowingDate = Boolean(field.sowingDate);
  const seasonText = String(field.season || '').toLowerCase();
  const fertCount = Array.isArray(field.fertilizerHistory) ? field.fertilizerHistory.length : 0;
  const pestMgmtCount = Array.isArray(field.pesticideHistory) ? field.pesticideHistory.length : 0;
  const hasNotesMgmt = Boolean(field.previousFertilizerHistory && !String(field.previousFertilizerHistory).includes('Basal application of DAP (50kg/acre)'));

  if (!hasSowingDate && fertCount === 0 && pestMgmtCount === 0 && !hasNotesMgmt && !hasExplicitStage && !seasonText) {
    return null;
  }

  const t = getCropThresholds(field.crop);
  let score = 74;

  // Crop x Season alignment
  if (seasonText) {
    const ideal = t.idealSeasons || [];
    const matchedSeason = ideal.some(s => seasonText.includes(s));
    if (matchedSeason) {
      score += 9; // Seasonally suited (~83 base)
    } else if (seasonText.includes('zaid') || seasonText.includes('year')) {
      score -= 1;
    } else {
      score -= 11; // Out-of-season stress risk (e.g. Wheat grown in Kharif monsoon)
    }
  }

  const stageLower = String(field.cropStage || '').toLowerCase();
  if (stageLower.includes('tillering') || stageLower.includes('vegetative')) score += 2;
  else if (stageLower.includes('sowing')) score += 1;
  else if (stageLower.includes('flowering') || stageLower.includes('pod') || stageLower.includes('fruit')) {
    score += String(field.irrigationMethod || '').toLowerCase().includes('rainfed') ? -3 : 3;
  } else if (stageLower.includes('maturity') || stageLower.includes('harvest')) {
    score -= 2;
  }

  if (String(field.irrigationMethod || '').toLowerCase().includes('drip')) score += 3;
  else if (String(field.irrigationMethod || '').toLowerCase().includes('rainfed')) score -= 4;

  const detailsEn = [`Stage: ${field.cropStage || 'Active'}${field.season ? ` (${field.season})` : ''}`];
  const detailsHi = [`अवस्था: ${field.cropStage || 'सक्रिय'}${field.season ? ` (${field.season})` : ''}`];

  if (hasSowingDate) {
    const daysSinceSowing = Math.max(0, Math.round((Date.now() - new Date(field.sowingDate).getTime()) / (1000 * 60 * 60 * 24)));
    detailsEn.push(`${daysSinceSowing} days since sowing`);
    detailsHi.push(`बुवाई से ${daysSinceSowing} दिन`);
    if (daysSinceSowing > t.cycleDays + 20) {
      score -= 10;
      detailsEn.push('Approaching/past maturity window');
      detailsHi.push('कटाई अवधि के निकट');
    } else if (daysSinceSowing >= 15) {
      score += 4;
    }
  } else if (!hasExplicitStage && fertCount === 0 && pestMgmtCount === 0 && !hasNotesMgmt) {
    // Only season/crop without stage/sowing date -> return null so we don't fabricate stage
    return null;
  }

  if (fertCount > 0 || pestMgmtCount > 0) {
    score += Math.min(8, (fertCount + pestMgmtCount) * 3 + 2);
    detailsEn.push(`${fertCount + pestMgmtCount} crop care record(s)`);
    detailsHi.push(`${fertCount + pestMgmtCount} देखभाल रिकॉर्ड दर्ज`);
  }

  return {
    score: Math.max(25, Math.min(100, Math.round(score))),
    dataQuality: (hasSowingDate || fertCount > 0 || pestMgmtCount > 0) ? 'measured' : 'partial',
    detail: detailsEn.join(' • '),
    detailHi: detailsHi.join(' • '),
  };
}

function synthesizeReasons(factors, missingData, missingDataHi) {
  const reasons = [];
  const reasonsHi = [];

  if (factors.soilHealth.available) {
    const ok = factors.soilHealth.score >= 75;
    reasons.push(`${ok ? '✓' : '⚠'} Soil: ${factors.soilHealth.details}`);
    reasonsHi.push(`${ok ? '✓' : '⚠'} मिट्टी: ${factors.soilHealth.detailsHi}`);
  }
  if (factors.waterMoisture.available) {
    const ok = factors.waterMoisture.score >= 70;
    reasons.push(`${ok ? '✓' : '⚠'} Moisture: ${factors.waterMoisture.details}`);
    reasonsHi.push(`${ok ? '✓' : '⚠'} नमी/सिंचाई: ${factors.waterMoisture.detailsHi}`);
  }
  if (factors.weatherSuitability.available) {
    const ok = factors.weatherSuitability.score >= 75;
    reasons.push(`${ok ? '✓' : '⚠'} Weather: ${factors.weatherSuitability.details}`);
    reasonsHi.push(`${ok ? '✓' : '⚠'} मौसम: ${factors.weatherSuitability.detailsHi}`);
  }
  if (factors.vegetationSatellite.available) {
    const ok = factors.vegetationSatellite.score >= 70;
    reasons.push(`${ok ? '✓' : '⚠'} Satellite: ${factors.vegetationSatellite.details}`);
    reasonsHi.push(`${ok ? '✓' : '⚠'} उपग्रह: ${factors.vegetationSatellite.detailsHi}`);
  }
  if (factors.diseasePest.available) {
    const ok = factors.diseasePest.score >= 75;
    reasons.push(`${ok ? '✓' : '⚠'} Pathology: ${factors.diseasePest.details}`);
    reasonsHi.push(`${ok ? '✓' : '⚠'} रोग/कीट: ${factors.diseasePest.detailsHi}`);
  }

  if (reasons.length === 0 && missingData.length > 0) {
    reasons.push(`Insufficient measurements (${missingData.slice(0, 3).join(', ')} missing).`);
    reasonsHi.push(`पर्याप्त डेटा उपलब्ध नहीं है (${missingDataHi.slice(0, 3).join(', ')} अनुपलब्ध)।`);
  }

  return { reasons: reasons.slice(0, 4), reasonsHi: reasonsHi.slice(0, 4) };
}

function generateFarmerExplanation(factors, healthScore, status, cropName, assessmentStatus, missingData) {
  const crop = cropName || 'Your crop';
  if (healthScore === null) {
    const missingText = missingData.length > 0 ? missingData.slice(0, 3).join(', ') : 'field, moisture, weather, or scan records';
    return {
      en: `Insufficient real farm data to score ${crop}. Please add ${missingText} for an accurate assessment.`,
      hi: `${crop} का सटीक स्वास्थ्य स्कोर निकालने के लिए पर्याप्त डेटा उपलब्ध नहीं है। कृपया ${missingText} अपडेट करें।`,
    };
  }

  const prefixEn = assessmentStatus === 'preliminary' ? 'Preliminary assessment based on available data: ' : '';
  const prefixHi = assessmentStatus === 'preliminary' ? 'उपलब्ध डेटा के आधार पर प्रारंभिक आकलन: ' : '';

  if (status === 'Healthy') {
    return {
      en: `${prefixEn}${crop} is scoring ${healthScore}% (Healthy) based on current field, moisture, and crop observations.`,
      hi: `${prefixHi}${crop} का वर्तमान स्वास्थ्य स्कोर ${healthScore}% (स्वस्थ) है।`,
    };
  }
  if (status === 'Attention Needed') {
    return {
      en: `${prefixEn}${crop} health is ${healthScore}% (Attention Needed) due to stress in available soil, moisture, weather, or vegetation indicators.`,
      hi: `${prefixHi}${crop} का स्वास्थ्य स्कोर ${healthScore}% (ध्यान योग्य) है। उपलब्ध नमी, मौसम या वनस्पति संकेतों में सुधार की जरूरत है।`,
    };
  }
  return {
    en: `${prefixEn}${crop} health has dropped to ${healthScore}% (${status}). Immediate field inspection and corrective care are advised.`,
    hi: `${prefixHi}${crop} का स्वास्थ्य घटकर ${healthScore}% (${status === 'Critical' ? 'गंभीर' : 'जोखिम में'}) हो गया है। तुरंत खेत जांच व उपचार करें।`,
  };
}

function generateRecommendations(factors, missingData, cropName) {
  const list = [];
  const crop = cropName || 'crop';

  if (factors.waterMoisture.available && factors.waterMoisture.score < 65) {
    list.push({
      id: 'rec_moisture_irrigation',
      title: `Irrigate ${crop} Field`,
      titleHi: `${crop} खेत में सिंचाई करें`,
      description: 'Measured moisture deficit detected for this crop.',
      descriptionHi: 'फसल की आवश्यकता के अनुसार मिट्टी में नमी की कमी पाई गई है।',
      urgency: factors.waterMoisture.score < 45 ? 'Immediate' : 'High',
      category: 'Irrigation',
    });
  }
  if (factors.diseasePest.available && factors.diseasePest.score < 70) {
    list.push({
      id: 'rec_disease_control',
      title: `Treat Pest / Disease on ${crop}`,
      titleHi: `${crop} में रोग/कीट उपचार करें`,
      description: factors.diseasePest.details,
      descriptionHi: factors.diseasePest.detailsHi || 'संक्रमण के लक्षण पाए गए हैं; तुरंत उपचार करें।',
      urgency: 'Immediate',
      category: 'Disease',
    });
  }
  if (factors.soilHealth.available && factors.soilHealth.score < 72) {
    list.push({
      id: 'rec_soil_nutrients',
      title: 'Balance Soil Nutrients & pH',
      titleHi: 'मिट्टी के पोषक तत्व व pH संतुलित करें',
      description: factors.soilHealth.details,
      descriptionHi: factors.soilHealth.detailsHi,
      urgency: 'Medium',
      category: 'Nutrient',
    });
  }
  if (missingData.length > 0) {
    list.push({
      id: 'rec_complete_telemetry',
      title: 'Complete Missing Field Data',
      titleHi: 'अपूर्ण खेत डेटा पूरा करें',
      description: `Add ${missingData.join(', ')} to raise assessment confidence.`,
      descriptionHi: `पूर्ण स्वास्थ्य रिपोर्ट के लिए ${missingData.join(', ')} जोड़ें।`,
      urgency: 'Info',
      category: 'General',
    });
  }

  return list;
}

/**
 * CORE ENGINE: Dynamic Farmer-Specific Weighted Crop Health Calculation
 */
async function calculateCropHealth({
  farmerId,
  fieldId,
  fieldDoc = null,
  telemetryOverrides = {},
  persistSnapshot = true,
  customWeights = null,
}) {
  const weights = { ...DEFAULT_FACTOR_WEIGHTS, ...(customWeights || {}) };

  // 1. Resolve verified Field owned strictly by farmerId
  let field = fieldDoc;
  if (!field) {
    if (isDbConnected()) {
      if (fieldId && String(fieldId) !== 'default') {
        field = await Field.findOne({ _id: fieldId, farmerId }).lean();
      }
      if (!field) {
        field = await Field.findOne({ farmerId }).sort({ updatedAt: -1 }).lean();
      }
    } else {
      const userFields = persistentStore.getFields(farmerId);
      field = fieldId && String(fieldId) !== 'default'
        ? userFields.find(f => String(f._id || f.id) === String(fieldId))
        : userFields[0];
      if (!field) {
        const statelessFields = getStatelessFields(farmerId);
        field = fieldId && String(fieldId) !== 'default'
          ? statelessFields.find(f => String(f._id || f.id) === String(fieldId))
          : statelessFields[0];
      }
    }
  }

  if (!field) {
    return {
      hasField: false,
      insufficientData: true,
      assessmentStatus: 'insufficient_data',
      fieldId: fieldId || null,
      fieldName: null,
      crop: null,
      cropStage: null,
      healthScore: null,
      status: 'Insufficient Data',
      statusHi: 'पर्याप्त डेटा उपलब्ध नहीं है',
      confidence: 'Low',
      confidenceScore: 0,
      weights,
      missingData: ['Mapped Farm / Field', 'Crop Selection', 'Soil & Moisture Data'],
      missingDataHi: ['पंजीकृत खेत', 'फसल का चयन', 'मिट्टी व नमी का डेटा'],
      reasons: ['Insufficient data: Add your farm and crop details to begin real health assessment.'],
      reasonsHi: ['पर्याप्त डेटा उपलब्ध नहीं है — सटीक आकलन के लिए अपना खेत और फसल जोड़ें।'],
      explanation: 'Insufficient data available to calculate farm health.',
      explanationHi: 'पर्याप्त डेटा उपलब्ध नहीं है। कृपया पहले अपने खेत और फसल की जानकारी जोड़ें।',
      recommendations: [],
      factors: {},
      dataSources: [],
      calculatedAt: new Date().toISOString(),
    };
  }

  const effectiveFieldId = String(field._id || field.id || fieldId);

  // Resolve consistent crop strictly from this field -> farmer's Crop record -> Farm record (NEVER blind 'Paddy')
  let activeCropDoc = null;
  let profileDoc = null;
  let farmDoc = null;

  if (isDbConnected()) {
    const [cDoc, pDoc, fDoc] = await Promise.all([
      Crop.findOne({ farmerId, isCurrent: true }).lean().catch(() => null),
      FarmerProfile.findOne({ userId: farmerId }).lean().catch(() => null),
      Farm.findOne({ farmerId }).lean().catch(() => null),
    ]);
    activeCropDoc = cDoc;
    profileDoc = pDoc;
    farmDoc = fDoc;
  } else {
    const crops = getStatelessCrops(String(farmerId)) || [];
    activeCropDoc = crops.find(c => c.isCurrent) || crops[0] || null;
  }

  const cropName = String(
    telemetryOverrides.crop !== undefined
      ? telemetryOverrides.crop
      : (field.crop !== undefined ? field.crop : (activeCropDoc?.cropName || ''))
  ).trim();
  const cropStage = String(
    field.cropStage !== undefined ? field.cropStage : (activeCropDoc?.cropStage || '')
  ).trim();

  // Merge farm-level soil/irrigation if field lacks them
  const enrichedField = {
    ...field,
    crop: cropName,
    cropStage,
    soilType: field.soilType !== undefined ? field.soilType : (farmDoc?.soilType || ''),
    irrigationMethod: field.irrigationMethod !== undefined ? field.irrigationMethod : (farmDoc?.irrigationMethod || ''),
  };

  // 2. Fetch Farmer- & Field-Specific Observations and Scans
  let latestScan = telemetryOverrides.latestScan || null;
  let latestObservation = telemetryOverrides.observation || null;

  if (!latestScan || !latestObservation) {
    if (isDbConnected()) {
      if (!latestScan) {
        latestScan = await CropScan.findOne({ farmerId, fieldId: effectiveFieldId }).sort({ createdAt: -1 }).lean().catch(() => null);
        if (!latestScan && cropName) {
          latestScan = await CropScan.findOne({ farmerId, cropName }).sort({ createdAt: -1 }).lean().catch(() => null);
        }
      }
      if (!latestObservation) {
        latestObservation = await FieldMonitoringObservation.findOne({ farmerId, fieldId: effectiveFieldId }).sort({ observationDate: -1 }).lean().catch(() => null);
      }
    } else {
      if (!latestScan) {
        const scans = persistentStore.getCropScans(farmerId) || getStatelessCropScans(farmerId) || [];
        latestScan = Array.isArray(scans)
          ? scans.find(s => String(s.fieldId) === effectiveFieldId || (cropName && s.cropName === cropName))
          : null;
      }
      if (!latestObservation) {
        const obs = getStatelessLatestObservation(effectiveFieldId);
        latestObservation = obs && obs.success !== false ? obs : null;
      }
    }
  }

  // 3. Resolve Weather (telemetryOverride -> fresh FieldMonitoringObservation -> live Open-Meteo for field centroid)
  let weatherInput = telemetryOverrides.weatherData || latestObservation?.weatherData || null;
  let fieldLat = null;
  let fieldLng = null;
  if (Array.isArray(field.points) && field.points.length > 0) {
    const validPts = field.points.filter(p => typeof p?.lat === 'number' && typeof p?.lng === 'number');
    if (validPts.length > 0) {
      fieldLat = validPts.reduce((s, p) => s + p.lat, 0) / validPts.length;
      fieldLng = validPts.reduce((s, p) => s + p.lng, 0) / validPts.length;
    }
  }
  if ((fieldLat === null || fieldLng === null) && field.center?.lat && field.center?.lng) {
    const isStaleNashik = Math.abs(Number(field.center.lat) - 20.174) < 0.001 && Math.abs(Number(field.center.lng) - 73.985) < 0.001;
    if (!isStaleNashik) {
      fieldLat = Number(field.center.lat);
      fieldLng = Number(field.center.lng);
    }
  }
  if (fieldLat === null && typeof field.latitude === 'number' && typeof field.longitude === 'number') {
    fieldLat = field.latitude;
    fieldLng = field.longitude;
  }
  if (!weatherInput && (fieldLat || profileDoc?.district)) {
    try {
      const liveW = await getFarmWeather(
        profileDoc?.district || 'Gorakhpur',
        profileDoc?.state || 'Uttar Pradesh',
        fieldLat,
        fieldLng
      );
      if (liveW?.isLive && liveW.current) {
        weatherInput = {
          temperature: liveW.current.temp,
          relativeHumidity: liveW.current.humidity,
          recentRainfallMm: liveW.current.precipitation || 0,
          precipitationSum24h: liveW.current.precipitationSum24h ?? liveW.current.precipitation ?? 0,
          soilMoistureVolumetric: liveW.current.soilMoistureVolumetric ?? null,
          evapotranspirationMm: liveW.current.evapotranspirationMm ?? null,
          isLive: true,
        };
      }
    } catch (_) {}
  }

  // 4. Evaluate All 6 Factors Independently
  const soilEval = evaluateSoilHealth(enrichedField, latestObservation, telemetryOverrides);
  const waterEval = evaluateWaterMoisture(enrichedField, latestObservation, telemetryOverrides, weatherInput);
  const weatherEval = evaluateWeatherSuitability(weatherInput, cropName);
  const satEval = evaluateVegetationSatellite(telemetryOverrides.satelliteData || latestObservation?.satelliteData);
  const diseaseEval = evaluateDiseasePest(latestScan, telemetryOverrides, enrichedField);
  const growthEval = evaluateGrowthManagement(enrichedField);

  const rawFactors = {
    soilHealth: {
      score: soilEval?.score ?? null,
      available: soilEval !== null,
      weight: weights.soilHealth,
      dataQuality: soilEval?.dataQuality || 'unavailable',
      details: soilEval?.detail || 'Soil test report and soil details unavailable',
      detailsHi: soilEval?.detailHi || 'मिट्टी परीक्षण व विवरण उपलब्ध नहीं है',
      dataSource: soilEval?.hasLabData ? 'Soil Lab Test & Nutrient Profile' : 'Declared Soil Profile',
    },
    waterMoisture: {
      score: waterEval?.score ?? null,
      available: waterEval !== null,
      weight: weights.waterMoisture,
      dataQuality: waterEval?.dataQuality || 'unavailable',
      details: waterEval?.detail || 'Soil moisture & irrigation telemetry unavailable',
      detailsHi: waterEval?.detailHi || 'मिट्टी में नमी व सिंचाई डेटा उपलब्ध नहीं है',
      dataSource: 'Moisture Telemetry & Irrigation Log',
    },
    weatherSuitability: {
      score: weatherEval?.score ?? null,
      available: weatherEval !== null,
      weight: weights.weatherSuitability,
      dataQuality: weatherEval?.dataQuality || 'unavailable',
      details: weatherEval?.detail || 'Local weather telemetry unavailable',
      detailsHi: weatherEval?.detailHi || 'स्थानीय मौसम डेटा उपलब्ध नहीं है',
      dataSource: weatherInput?.isLive ? 'Live Open-Meteo Telemetry' : 'Recorded Field Microclimate',
    },
    vegetationSatellite: {
      score: satEval?.score ?? null,
      available: satEval !== null,
      weight: weights.vegetationSatellite,
      dataQuality: satEval?.dataQuality || 'unavailable',
      details: satEval?.detail || 'Satellite NDVI observation unavailable',
      detailsHi: satEval?.detailHi || 'उपग्रह NDVI डेटा उपलब्ध नहीं है',
      dataSource: 'Sentinel-2 Multispectral NDVI',
    },
    diseasePest: {
      score: diseaseEval?.score ?? null,
      available: diseaseEval !== null,
      weight: weights.diseasePest,
      dataQuality: diseaseEval?.dataQuality || 'unavailable',
      details: diseaseEval?.detail || 'No leaf scan or pest observation logged yet',
      detailsHi: diseaseEval?.detailHi || 'कोई फसल स्कैन या कीट जांच दर्ज नहीं है',
      dataSource: 'Crop Image Scan & Pest Observations',
    },
    growthManagement: {
      score: growthEval?.score ?? null,
      available: growthEval !== null,
      weight: weights.growthManagement,
      dataQuality: growthEval?.dataQuality || 'unavailable',
      details: growthEval?.detail || 'Sowing date & crop management logs unavailable',
      detailsHi: growthEval?.detailHi || 'बुवाई तिथि व प्रबंधन रिकॉर्ड उपलब्ध नहीं है',
      dataSource: 'Crop Phenology & Management Logs',
    },
  };

  // 5. Dynamic Normalization Strictly Over Available Factors
  let sumAvailableWeights = 0;
  let availableFactorCount = 0;
  const missingData = [];
  const missingDataHi = [];

  const missingLabels = {
    soilHealth: ['Soil Test / Type', 'मृदा परीक्षण / प्रकार'],
    waterMoisture: ['Soil Moisture / Irrigation Log', 'मिट्टी नमी / सिंचाई डेटा'],
    weatherSuitability: ['Live Weather Data', 'स्थानीय मौसम डेटा'],
    vegetationSatellite: ['Satellite NDVI Scan', 'उपग्रह NDVI जांच'],
    diseasePest: ['Leaf Scan / Pest Inspection', 'पत्ती स्कैन / कीट जांच'],
    growthManagement: ['Sowing Date & Crop Stage', 'बुवाई तिथि व अवस्था'],
  };

  Object.keys(rawFactors).forEach((key) => {
    const rf = rawFactors[key];
    if (rf.available && typeof rf.score === 'number') {
      sumAvailableWeights += rf.weight;
      availableFactorCount += 1;
    } else if (missingLabels[key]) {
      missingData.push(missingLabels[key][0]);
      missingDataHi.push(missingLabels[key][1]);
    }
  });

  const factors = {};
  let weightedScoreSum = 0;
  Object.keys(rawFactors).forEach((key) => {
    const rf = rawFactors[key];
    const isAvail = rf.available && typeof rf.score === 'number';
    const appliedWeight = isAvail && sumAvailableWeights > 0
      ? Number((rf.weight / sumAvailableWeights).toFixed(4))
      : 0;

    factors[key] = {
      score: isAvail ? rf.score : null,
      available: isAvail,
      weight: rf.weight,
      appliedWeight,
      dataQuality: rf.dataQuality,
      details: rf.details,
      detailsHi: rf.detailsHi,
      dataSource: rf.dataSource,
    };

    if (isAvail) {
      weightedScoreSum += rf.score * appliedWeight;
    }
  });

  // Compatibility aliases so existing modal / client code reads exact same live factor metrics
  factors.nutrients = factors.soilHealth;
  factors.soilMoisture = factors.waterMoisture;
  factors.irrigation = factors.waterMoisture;
  factors.weather = factors.weatherSuitability;
  factors.farmMonitoring = factors.vegetationSatellite;
  factors.cropCondition = factors.diseasePest;
  factors.diseaseRisk = factors.diseasePest;
  factors.cropStage = factors.growthManagement;

  // 6. Strict Sufficiency Guard — NEVER invent 87% or 75% for missing data
  const hasMinimumData = Boolean(cropName) && sumAvailableWeights >= 0.35 && availableFactorCount >= 2;
  const healthScore = hasMinimumData
    ? Math.max(10, Math.min(100, Math.round(weightedScoreSum)))
    : null;

  let status = 'Insufficient Data';
  let statusHi = 'पर्याप्त डेटा उपलब्ध नहीं है';
  let assessmentStatus = 'insufficient_data';

  if (healthScore !== null) {
    assessmentStatus = sumAvailableWeights >= 0.70 ? 'full' : 'preliminary';
    if (healthScore >= 80) {
      status = 'Healthy';
      statusHi = 'स्वस्थ';
    } else if (healthScore >= 60) {
      status = 'Attention Needed';
      statusHi = 'ध्यान योग्य';
    } else if (healthScore >= 40) {
      status = 'At Risk';
      statusHi = 'जोखिम में';
    } else {
      status = 'Critical';
      statusHi = 'गंभीर';
    }
  }

  const confidenceScore = Math.round(sumAvailableWeights * 100);
  const confidence = !hasMinimumData || sumAvailableWeights < 0.45
    ? 'Low'
    : (sumAvailableWeights >= 0.75 ? 'High' : 'Medium');

  const { reasons, reasonsHi } = synthesizeReasons(factors, missingData, missingDataHi);
  const explanationObj = generateFarmerExplanation(factors, healthScore, status, cropName, assessmentStatus, missingData);
  const recommendations = generateRecommendations(factors, missingData, cropName);

  const dataSources = [
    {
      name: 'Soil Health & Lab Profile (20%)',
      nameHi: 'मृदा स्वास्थ्य एवं परीक्षण (20%)',
      available: factors.soilHealth.available,
      lastRecorded: field.soilTestReports?.[0]?.testDate || field.updatedAt || null,
      note: factors.soilHealth.details,
    },
    {
      name: 'Water & Soil Moisture (20%)',
      nameHi: 'जल एवं मिट्टी नमी स्तर (20%)',
      available: factors.waterMoisture.available,
      lastRecorded: latestObservation?.observationDate || field.irrigationHistory?.[0]?.date || null,
      note: factors.waterMoisture.details,
    },
    {
      name: 'Weather Suitability (15%)',
      nameHi: 'मौसम अनुकूलता (15%)',
      available: factors.weatherSuitability.available,
      lastRecorded: latestObservation?.observationDate || (weatherInput ? new Date() : null),
      note: factors.weatherSuitability.details,
    },
    {
      name: 'Satellite Vegetation NDVI (20%)',
      nameHi: 'उपग्रह NDVI सूचकांक (20%)',
      available: factors.vegetationSatellite.available,
      lastRecorded: latestObservation?.satelliteData?.observationDate || null,
      note: factors.vegetationSatellite.details,
    },
    {
      name: 'Disease & Pest Assessment (15%)',
      nameHi: 'रोग एवं कीट आकलन (15%)',
      available: factors.diseasePest.available,
      lastRecorded: latestScan?.createdAt || null,
      note: factors.diseasePest.details,
    },
    {
      name: 'Crop Growth & Management (10%)',
      nameHi: 'फसल अवस्था एवं प्रबंधन (10%)',
      available: factors.growthManagement.available,
      lastRecorded: field.sowingDate || field.updatedAt || null,
      note: factors.growthManagement.details,
    },
  ];

  const snapshotData = {
    hasField: true,
    engineVersion: ENGINE_VERSION,
    farmerId,
    fieldId: effectiveFieldId,
    fieldName: field.fieldName || field.name || 'Farm Plot',
    crop: cropName,
    cropStage: cropStage || '',
    healthScore,
    insufficientData: !hasMinimumData,
    assessmentStatus,
    status,
    statusHi,
    confidence,
    confidenceScore,
    weights,
    missingData,
    missingDataHi,
    factors,
    reasons,
    reasonsHi,
    explanation: explanationObj.en,
    explanationHi: explanationObj.hi,
    recommendations,
    dataSources,
    calculatedAt: new Date(),
  };

  if (!persistSnapshot) {
    return snapshotData;
  }

  let savedRecord = snapshotData;
  if (isDbConnected()) {
    try {
      savedRecord = await CropHealthRecord.create(snapshotData);
      if (savedRecord.toObject) savedRecord = { hasField: true, ...savedRecord.toObject() };
    } catch (err) {
      console.warn('Could not persist CropHealthRecord to MongoDB, using memory fallback:', err.message);
      savedRecord = saveStatelessHealthRecord(snapshotData);
    }
  } else {
    savedRecord = saveStatelessHealthRecord(snapshotData);
  }

  return savedRecord;
}

module.exports = {
  calculateCropHealth,
  ENGINE_VERSION,
  DEFAULT_FACTOR_WEIGHTS,
  CROP_THRESHOLDS,
  getCropThresholds,
};
