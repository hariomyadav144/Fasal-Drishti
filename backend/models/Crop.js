const mongoose = require('mongoose');

const cropSchema = new mongoose.Schema({
  farmId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Farm',
    required: true,
  },
  farmerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  cropName: {
    type: String,
    required: true,
    trim: true,
    default: '',
  },
  variety: {
    type: String,
    default: '',
  },
  cropStage: {
    type: String,
    default: 'Vegetative Stage',
  },
  plantingDate: {
    type: Date,
    default: () => new Date(Date.now() - 35 * 24 * 60 * 60 * 1000), // ~35 days ago
  },
  expectedHarvestDate: {
    type: Date,
    default: () => new Date(Date.now() + 55 * 24 * 60 * 60 * 1000),
  },
  healthStatus: {
    type: String,
    enum: ['Excellent', 'Good', 'Moderate', 'At Risk', 'Diseased', 'Insufficient Data'],
    default: 'Insufficient Data',
  },
  healthScore: {
    type: Number,
    min: 0,
    max: 100,
    default: null,
  },
  areaAllocated: {
    type: Number,
    default: 2.5,
  },
  isCurrent: {
    type: Boolean,
    default: true,
  },
  notes: {
    type: String,
    default: '',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('Crop', cropSchema);
