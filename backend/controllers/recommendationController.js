const Recommendation = require('../models/Recommendation');
const Crop = require('../models/Crop');
const Farm = require('../models/Farm');
const ActionPlan = require('../models/ActionPlan');
const { getUnifiedAiAdvice } = require('../services/aiService');
const { getFarmWeather } = require('../services/weatherService');
const {
  loadFarmIntelligenceContext,
  crossValidateAgronomicSignals,
  constructUnifiedFarmPrompt
} = require('../services/farmIntelligenceEngine');

function cleanUserQuery(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/IMPORTANT:[\s\S]*?(?:Farmer Question:|सवाल:|प्रश्न:)/gi, '')
    .replace(/\[?(?:अनिवार्य निर्देश|कृषि संदर्भ|Agricultural Context|Farmer Question):[^\n]*\]?\n*/gim, '')
    .replace(/^Farmer Question:\s*/gi, '')
    .replace(/^(?:सवाल|प्रश्न):\s*/gi, '')
    .trim();
}

// @desc Ask AI Advisor for personalized agronomy recommendations
// @route POST /api/recommendations/ask
const askAdvisor = async (req, res) => {
  try {
    const { queryText, question, cropName, crop, cropStage, fieldId, language, conversationHistory } = req.body;
    const userId = req.user ? req.user._id : (req.body?.farmerId || req.body?.userId || 'demo_farmer');
    const actualQuery = cleanUserQuery(queryText || question || '');

    if (!actualQuery) {
      return res.status(400).json({ success: false, message: 'Please provide a farming question or topic.' });
    }

    // 1. Load Complete Farm Intelligence Context (8 Dimensions)
    const farmContext = await loadFarmIntelligenceContext(userId, fieldId || req.body?.fieldId || 'default');

    if (crop && crop !== 'Tomato') farmContext.cropInfo.crop = crop;
    if (cropName && cropName !== 'Tomato') farmContext.cropInfo.crop = cropName;
    if (cropStage) farmContext.cropInfo.cropStage = cropStage;

    const targetCropName = farmContext.cropInfo.crop || 'Wheat';
    const targetCropStage = farmContext.cropInfo.cropStage || 'Vegetative';

    // 2. Perform Multi-Factor Agronomic Cross-Validation
    const crossValidationSignals = crossValidateAgronomicSignals(farmContext, actualQuery);

    // 3. Construct Unified Farm Context Prompt
    const unifiedPrompt = constructUnifiedFarmPrompt(farmContext, actualQuery, crossValidationSignals, language || 'hi');

    // 4. Call Unified AI Service with Complete Farm Intelligence Context
    const geminiResult = await getUnifiedAiAdvice({
      question: actualQuery,
      crop: targetCropName,
      cropStage: targetCropStage,
      location: `${farmContext.farmInfo.district}, ${farmContext.farmInfo.state}`,
      language: language || 'hi',
      conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
      unifiedPrompt,
      farmContext
    });

    const advice = {
      category: 'AI Agronomist Consultation',
      issue: `Advisory for ${targetCropName}`,
      issueHi: `${targetCropName} फसल हेतु सलाह`,
      reason: 'Generated dynamically based on specific query and agricultural context.',
      reasonHi: 'आपके प्रश्न और कृषि संदर्भ के आधार पर तैयार की गई सलाह।',
      whatToDo: geminiResult.answer,
      whatToDoHi: geminiResult.answer,
      whenToDo: 'Review and apply according to instructions.',
      whenToDoHi: 'सुझाए गए निर्देशों के अनुसार लागू करें।',
      whatToAvoid: 'Follow safety precautions and avoid overdose.',
      whatToAvoidHi: 'सावधानियों का पालन करें और अनुचित मात्रा से बचें।',
      answer: geminiResult.answer,
    };

    // Save Recommendation if farmer is logged in
    let savedRec = null;
    if (userId) {
      try {
        const activeCrop = await Crop.findOne({ farmerId: userId, isCurrent: true }).catch(() => null);
        savedRec = await Recommendation.create({
          farmerId: userId,
          cropId: activeCrop ? activeCrop._id : null,
          cropName: targetCropName,
          queryText: actualQuery,
          category: advice.category,
          issue: advice.issue,
          issueHi: advice.issueHi,
          reason: advice.reason,
          reasonHi: advice.reasonHi,
          whatToDo: advice.whatToDo,
          whatToDoHi: advice.whatToDoHi,
          whenToDo: advice.whenToDo,
          whenToDoHi: advice.whenToDoHi,
          whatToAvoid: advice.whatToAvoid,
          whatToAvoidHi: advice.whatToAvoidHi,
          actionPlanCreated: true,
        });

        if (advice.actionTasks && advice.actionTasks.length > 0) {
          const tasksToInsert = advice.actionTasks.map(t => ({
            farmerId: userId,
            cropId: activeCrop ? activeCrop._id : null,
            recommendationId: savedRec._id,
            title: t.title,
            dayLabel: t.dayLabel,
            priority: 'Medium',
            category: t.category || 'General',
          }));
          await ActionPlan.insertMany(tasksToInsert);
        }
      } catch (saveErr) {
        console.warn('Could not save recommendation to DB:', saveErr.message);
      }
    }

    const recData = savedRec ? savedRec.toObject() : {
      queryText: actualQuery,
      cropName: targetCropName,
      category: advice.category,
      issue: advice.issue,
      issueHi: advice.issueHi,
      reason: advice.reason,
      reasonHi: advice.reasonHi,
      whatToDo: advice.whatToDo,
      whatToDoHi: advice.whatToDoHi,
      whenToDo: advice.whenToDo,
      whenToDoHi: advice.whenToDoHi,
      whatToAvoid: advice.whatToAvoid,
      whatToAvoidHi: advice.whatToAvoidHi,
    };

    recData.answer = geminiResult.answer;

    res.status(200).json({
      success: true,
      message: 'AI Recommendation generated successfully via Gemini API!',
      data: recData,
      answer: geminiResult.answer,
    });
  } catch (error) {
    console.error('Advisor error:', error.message || error);
    const statusCode = error.statusCode || 500;
    res.status(statusCode).json({ success: false, message: error.message || 'AI service error' });
  }
};

// @desc Get recent recommendations history
// @route GET /api/recommendations
const getRecommendations = async (req, res) => {
  try {
    const recommendations = await Recommendation.find({ farmerId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(15);
    res.json({ success: true, count: recommendations.length, data: recommendations });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc Get predefined quick questions for farmers
// @route GET /api/recommendations/predefined-queries
const getPredefinedQueries = async (req, res) => {
  const queries = [
    {
      id: 'today_care',
      title: 'What should I do for my crop today?',
      titleHi: 'आज मेरी फसल के लिए मुझे क्या करना चाहिए?',
      category: 'Daily Care',
      icon: 'calendar-check',
    },
    {
      id: 'irrigation_timing',
      title: 'When should I irrigate my field?',
      titleHi: 'मुझे खेत में सिंचाई कब करनी चाहिए?',
      category: 'Water Management',
      icon: 'droplets',
    },
    {
      id: 'fertilizer_dosing',
      title: 'Which fertilizer and dosage should I apply?',
      titleHi: 'मुझे कौन सा उर्वरक और कितनी मात्रा में डालना चाहिए?',
      category: 'Nutrition',
      icon: 'sprout',
    },
    {
      id: 'yellow_leaves',
      title: 'My crop leaves are turning yellow, what should I do?',
      titleHi: 'मेरी फसल की पत्तियां पीली पड़ रही हैं, क्या उपाय करें?',
      category: 'Crop Health',
      icon: 'alert-triangle',
    },
    {
      id: 'yield_boost',
      title: 'How can I maximize my crop health and yield?',
      titleHi: 'मैं अपनी फसल की सेहत और पैदावार कैसे बढ़ा सकता हूँ?',
      category: 'Yield Growth',
      icon: 'trending-up',
    }
  ];

  res.json({ success: true, data: queries });
};

module.exports = {
  askAdvisor,
  getRecommendations,
  getPredefinedQueries,
};
