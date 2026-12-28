const mongoose = require('mongoose');
const CropHealthRecord = require('../models/CropHealthRecord');
const Field = require('../models/Field');
const CropScan = require('../models/CropScan');
const FieldMonitoringObservation = require('../models/FieldMonitoringObservation');
const { calculateCropHealth, ENGINE_VERSION } = require('../services/cropHealthEngine');
const persistentStore = require('../utils/persistentStore');
const {
  isDbConnected,
  getStatelessFields,
  getStatelessLatestHealthRecord,
  getStatelessHealthHistory
} = require('../utils/statelessStore');

/**
 * Verify if a farmer owns a specific field
 */
async function verifyFieldOwnership(farmerId, fieldId) {
  if (!farmerId || !fieldId) return null;

  if (isDbConnected()) {
    try {
      const idClauses = mongoose.isValidObjectId(fieldId)
        ? [{ _id: fieldId }, { id: fieldId }]
        : [{ id: fieldId }];
      const field = await Field.findOne({
        $or: idClauses,
        farmerId
      }).lean();
      if (field) return field;
    } catch (_) {}
  }

  const diskField = persistentStore.getFieldById(farmerId, fieldId);
  if (diskField) return diskField;

  const statelessFields = getStatelessFields(farmerId);
  const matched = statelessFields.find(f => (f._id === fieldId || f.id === fieldId) && String(f.farmerId) === String(farmerId));
  return matched || null;
}

/**
 * Check if a cached CropHealthRecord is stale relative to field updates, scans, or observations
 */
async function isHealthSnapshotStale(record, field, farmerId, fieldId) {
  if (!record || !record.calculatedAt) return true;
  // Require latest 6-factor model version and matching farmer/field identity
  if (record.engineVersion !== ENGINE_VERSION) return true;
  if (!record.assessmentStatus || !record.factors?.soilHealth) return true;
  if (fieldId && String(record.fieldId || '') !== String(fieldId)) return true;
  if (farmerId && String(record.farmerId || '') !== String(farmerId)) return true;

  const calcTime = new Date(record.calculatedAt).getTime();
  // Refresh automatically every 30 minutes for live weather updates
  if (Date.now() - calcTime > 30 * 60 * 1000) return true;

  const fieldUpdated = field?.updatedAt ? new Date(field.updatedAt).getTime() : 0;
  if (fieldUpdated > calcTime) return true;

  if (field && String(field.crop || '').trim() !== String(record.crop || '').trim()) return true;

  if (isDbConnected()) {
    try {
      const [latestScan, latestObs] = await Promise.all([
        CropScan.findOne({ farmerId, fieldId }).sort({ createdAt: -1 }).select('createdAt').lean(),
        FieldMonitoringObservation.findOne({ farmerId, fieldId }).sort({ observationDate: -1 }).select('observationDate').lean(),
      ]);
      if (latestScan?.createdAt && new Date(latestScan.createdAt).getTime() > calcTime) return true;
      if (latestObs?.observationDate && new Date(latestObs.observationDate).getTime() > calcTime) return true;
    } catch (_) {}
  }

  return false;
}

/**
 * @desc Get latest real-time calculated crop health snapshot for a field
 * @route GET /api/crop-health/latest/:fieldId?
 */
const getLatestCropHealth = async (req, res) => {
  try {
    const farmerId = req.user?._id || req.user?.id;
    if (!farmerId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    let { fieldId } = req.params;
    let targetField = null;

    if (fieldId === 'default' || !fieldId) {
      if (isDbConnected()) {
        try {
          targetField = await Field.findOne({ farmerId }).sort({ updatedAt: -1 }).lean();
        } catch (_) {}
      }
      if (!targetField) {
        const userFields = persistentStore.getFields(farmerId);
        targetField = userFields && userFields.length > 0 ? userFields[0] : null;
      }
      if (!targetField) {
        const statelessFields = getStatelessFields(farmerId);
        targetField = statelessFields && statelessFields.length > 0 ? statelessFields[0] : null;
      }

      if (!targetField) {
        return res.status(200).json({
          success: true,
          data: {
            hasField: false,
            insufficientData: true,
            assessmentStatus: 'insufficient_data',
            fieldId: null,
            fieldName: null,
            crop: null,
            healthScore: null,
            status: 'Insufficient Data',
            statusHi: 'पर्याप्त डेटा उपलब्ध नहीं है',
            confidence: 'Low',
            confidenceScore: 0,
            missingData: ['Mapped Farm / Field', 'Crop Selection'],
            missingDataHi: ['पंजीकृत खेत', 'फसल का चयन'],
            message: 'Insufficient data to calculate crop health. Add your first farm to begin.',
            reasons: ['Insufficient data: Add your first farm to begin crop health monitoring.'],
            reasonsHi: ['पर्याप्त डेटा उपलब्ध नहीं है — फसल स्वास्थ्य की गणना के लिए अपना खेत जोड़ें।'],
            dataSources: []
          }
        });
      }
      fieldId = String(targetField._id || targetField.id);
    } else {
      targetField = await verifyFieldOwnership(farmerId, fieldId);
      if (!targetField) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: You do not own this farm parcel.'
        });
      }
      fieldId = String(targetField._id || targetField.id || fieldId);
    }

    let record = null;
    if (isDbConnected()) {
      try {
        record = await CropHealthRecord.findOne({ farmerId, fieldId }).sort({ calculatedAt: -1 }).lean();
      } catch (_) {}
    } else {
      record = getStatelessLatestHealthRecord(fieldId, farmerId);
    }

    const stale = await isHealthSnapshotStale(record, targetField, farmerId, fieldId);
    if (stale) {
      record = await calculateCropHealth({ farmerId, fieldId, fieldDoc: targetField });
    } else {
      record = { hasField: true, ...record };
    }

    return res.status(200).json({
      success: true,
      data: record
    });
  } catch (error) {
    console.error('Error fetching latest crop health:', error);
    return res.status(500).json({
      success: false,
      message: 'Unable to calculate crop health',
      error: error.message
    });
  }
};

/**
 * @desc Get multi-field crop health summary for all fields of the logged-in farmer
 * @route GET /api/crop-health/summary
 */
const getCropHealthSummary = async (req, res) => {
  try {
    const farmerId = req.user?._id || req.user?.id;
    if (!farmerId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    let fields = [];
    if (isDbConnected()) {
      try {
        fields = await Field.find({ farmerId }).lean();
      } catch (_) {}
    }

    if (!fields || fields.length === 0) {
      fields = persistentStore.getFields(farmerId);
      if (!fields || fields.length === 0) {
        fields = getStatelessFields(farmerId);
      }
    }

    // Filter out obsolete legacy mock Plot A / field_demo_01
    fields = (fields || []).filter(f => {
      if (!f) return false;
      if (f._id === 'field_demo_01' || f.id === 'field_demo_01') return false;
      const n = (f.fieldName || f.name || '').toLowerCase();
      if (n.includes('plot a') || n.includes('main wheat field')) return false;
      return true;
    });

    if (!fields || fields.length === 0) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: []
      });
    }

    const summaries = await Promise.all(
      fields.map(async (f) => {
        const fieldId = String(f._id || f.id);
        let latestRecord = null;

        if (isDbConnected()) {
          try {
            latestRecord = await CropHealthRecord.findOne({ farmerId, fieldId }).sort({ calculatedAt: -1 }).lean();
          } catch (_) {}
        } else {
          latestRecord = getStatelessLatestHealthRecord(fieldId, farmerId);
        }

        const stale = await isHealthSnapshotStale(latestRecord, f, farmerId, fieldId);
        if (stale) {
          latestRecord = await calculateCropHealth({ farmerId, fieldId, fieldDoc: f });
        }

        return {
          fieldId,
          fieldName: f.fieldName || f.name || latestRecord?.fieldName || 'Farm',
          crop: f.crop || latestRecord?.crop || '',
          cropStage: f.cropStage || latestRecord?.cropStage || '',
          healthScore: latestRecord?.healthScore !== undefined ? latestRecord.healthScore : null,
          insufficientData: Boolean(latestRecord?.insufficientData),
          assessmentStatus: latestRecord?.assessmentStatus || 'insufficient_data',
          status: latestRecord?.status || 'Insufficient Data',
          statusHi: latestRecord?.statusHi || 'पर्याप्त डेटा उपलब्ध नहीं है',
          confidence: latestRecord?.confidence || 'Low',
          confidenceScore: latestRecord?.confidenceScore ?? 0,
          missingData: latestRecord?.missingData || [],
          lastUpdated: latestRecord?.calculatedAt || new Date().toISOString()
        };
      })
    );

    return res.status(200).json({
      success: true,
      count: summaries.length,
      data: summaries
    });
  } catch (error) {
    console.error('Error in getCropHealthSummary:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve multi-field health summary',
      error: error.message
    });
  }
};

/**
 * @desc Get historical crop health progress for time-series charting
 * @route GET /api/crop-health/history/:fieldId
 */
const getCropHealthHistory = async (req, res) => {
  try {
    const farmerId = req.user?._id || req.user?.id;
    if (!farmerId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const { fieldId: rawFieldId } = req.params;
    const field = await verifyFieldOwnership(farmerId, rawFieldId);
    if (!field) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You do not own this farm parcel.'
      });
    }
    const fieldId = String(field._id || field.id || rawFieldId);

    const { period = '30d' } = req.query;

    if (!isDbConnected()) {
      const records = getStatelessHealthHistory(fieldId, period);
      return res.status(200).json({
        success: true,
        count: records.length,
        period,
        data: records
      });
    }

    let days = 30;
    if (period === '7d') days = 7;
    else if (period === '90d' || period === '3m') days = 90;
    else if (period === 'all') days = 365 * 2;

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    let records = await CropHealthRecord.find({
      farmerId,
      fieldId,
      calculatedAt: { $gte: cutoff }
    }).sort({ calculatedAt: 1 }).lean();

    if (records.length === 0) {
      const initial = await calculateCropHealth({ farmerId, fieldId, fieldDoc: field });
      records = [initial];
    }

    return res.status(200).json({
      success: true,
      count: records.length,
      period,
      data: records
    });
  } catch (error) {
    console.error('Error fetching crop health history:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load crop health history',
      error: error.message
    });
  }
};

/**
 * @desc Force dynamic recalculation of crop health snapshot
 * @route POST /api/crop-health/recalculate/:fieldId?
 */
const recalculateCropHealth = async (req, res) => {
  try {
    const farmerId = req.user?._id || req.user?.id;
    if (!farmerId) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    let { fieldId } = req.params;
    let targetField = null;

    if (fieldId === 'default' || !fieldId) {
      if (isDbConnected()) {
        targetField = await Field.findOne({ farmerId }).sort({ updatedAt: -1 }).lean();
      }
      if (!targetField) {
        const fields = persistentStore.getFields(farmerId);
        targetField = fields && fields.length > 0 ? fields[0] : null;
      }
      if (!targetField) {
        return res.status(400).json({
          success: false,
          message: 'No farm registered. Please add a farm before calculating crop health.'
        });
      }
      fieldId = String(targetField._id || targetField.id);
    } else {
      targetField = await verifyFieldOwnership(farmerId, fieldId);
      if (!targetField) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: You do not own this farm parcel.'
        });
      }
      fieldId = String(targetField._id || targetField.id || fieldId);
    }

    const newSnapshot = await calculateCropHealth({
      farmerId,
      fieldId,
      fieldDoc: targetField,
      telemetryOverrides: req.body?.telemetryOverrides || {},
    });

    return res.status(201).json({
      success: true,
      message: 'Crop health recalculated successfully from latest available data.',
      data: newSnapshot
    });
  } catch (error) {
    console.error('Error recalculating crop health:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to recalculate crop health',
      error: error.message
    });
  }
};

module.exports = {
  getLatestCropHealth,
  getCropHealthSummary,
  getCropHealthHistory,
  recalculateCropHealth
};
