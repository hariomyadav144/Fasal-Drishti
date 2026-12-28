const mongoose = require('mongoose');

const factorScoreSchema = new mongoose.Schema({
  score: { type: Number, default: null }, // 0 to 100, or null if unavailable
  available: { type: Boolean, default: false },
  weight: { type: Number, default: 0 }, // configured scientific weight (0..1)
  appliedWeight: { type: Number, default: 0 }, // normalized weight over available factors
  dataQuality: { type: String, enum: ['measured', 'partial', 'unavailable'], default: 'unavailable' },
  details: { type: String, default: '' },
  detailsHi: { type: String, default: '' },
  dataSource: { type: String, default: '' }
}, { _id: false });

const recommendationItemSchema = new mongoose.Schema({
  id: { type: String, required: true },
  title: { type: String, required: true },
  titleHi: { type: String, default: '' },
  description: { type: String, required: true },
  descriptionHi: { type: String, default: '' },
  urgency: {
    type: String,
    enum: ['Immediate', 'High', 'Medium', 'Low', 'Info'],
    default: 'Medium'
  },
  category: {
    type: String,
    enum: ['Disease', 'Moisture', 'Weather', 'Nutrient', 'Irrigation', 'Soil', 'General'],
    default: 'General'
  }
}, { _id: false });

const dataSourceAuditSchema = new mongoose.Schema({
  name: { type: String, required: true },
  nameHi: { type: String, default: '' },
  available: { type: Boolean, default: false },
  lastRecorded: { type: Date, default: null },
  note: { type: String, default: '' }
}, { _id: false });

const cropHealthRecordSchema = new mongoose.Schema({
  farmerId: {
    type: mongoose.Schema.Types.Mixed,
    ref: 'User',
    required: true,
    index: true,
  },
  fieldId: {
    type: mongoose.Schema.Types.Mixed,
    ref: 'Field',
    required: true,
    index: true,
  },
  fieldName: {
    type: String,
    default: 'Main Plot',
    trim: true,
  },
  crop: {
    type: String,
    default: '',
    trim: true,
  },
  cropStage: {
    type: String,
    default: '',
  },
  healthScore: {
    type: Number,
    default: null,
    min: 0,
    max: 100,
  },
  insufficientData: {
    type: Boolean,
    default: false,
  },
  assessmentStatus: {
    type: String,
    enum: ['preliminary', 'full', 'insufficient_data'],
    default: 'preliminary',
  },
  status: {
    type: String,
    enum: ['Healthy', 'Attention Needed', 'At Risk', 'Critical', 'Insufficient Data'],
    required: true,
  },
  statusHi: {
    type: String,
    default: 'पर्याप्त डेटा उपलब्ध नहीं है',
  },
  confidence: {
    type: String,
    enum: ['High', 'Medium', 'Low'],
    required: true,
    default: 'Low',
  },
  confidenceScore: {
    type: Number,
    default: 0,
  },
  engineVersion: {
    type: String,
    default: '2.1',
  },
  weights: {
    type: mongoose.Schema.Types.Mixed,
    default: {},
  },
  missingData: [{ type: String }],
  missingDataHi: [{ type: String }],
  factors: {
    // 6-factor scientific weighted model
    soilHealth: factorScoreSchema,
    waterMoisture: factorScoreSchema,
    weatherSuitability: factorScoreSchema,
    vegetationSatellite: factorScoreSchema,
    diseasePest: factorScoreSchema,
    growthManagement: factorScoreSchema,
    // Compatibility aliases
    cropCondition: factorScoreSchema,
    soilMoisture: factorScoreSchema,
    weather: factorScoreSchema,
    diseaseRisk: factorScoreSchema,
    irrigation: factorScoreSchema,
    nutrients: factorScoreSchema,
    cropStage: factorScoreSchema,
    farmMonitoring: factorScoreSchema,
  },
  reasons: [{ type: String }],
  reasonsHi: [{ type: String }],
  explanation: {
    type: String,
    default: '',
  },
  explanationHi: {
    type: String,
    default: '',
  },
  recommendations: [recommendationItemSchema],
  dataSources: [dataSourceAuditSchema],
  calculatedAt: {
    type: Date,
    default: Date.now,
    index: true,
  }
}, {
  timestamps: true,
});

// Compound index for fast latest query per field and farmer
cropHealthRecordSchema.index({ farmerId: 1, fieldId: 1, calculatedAt: -1 });

module.exports = mongoose.model('CropHealthRecord', cropHealthRecordSchema);
