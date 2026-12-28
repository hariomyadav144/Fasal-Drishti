const crypto = require('crypto');
const axios = require('axios');
const persistentStore = require('../utils/persistentStore');
const OtpRecord = require('../models/OtpRecord');
const { isDbConnected } = require('../utils/statelessStore');

/**
 * Multi-layer OTP Store (MongoDB OtpRecord + Disk persistentStore + In-Memory Cache)
 * Guarantees OTP survival across restarts when MongoDB Atlas is connected.
 */
const otpStore = new Map();

const OTP_EXPIRY_MS = 5 * 60 * 1000;          // 5 minutes strict OTP expiry
const RESEND_COOLDOWN_MS = 60 * 1000;         // 60 seconds cooldown
const MAX_VERIFY_ATTEMPTS = 5;                // Max 5 attempts
const RESET_TOKEN_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes to reset password

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [phone, record] of otpStore.entries()) {
    if (record.resetTokenExpiresAt && record.resetTokenExpiresAt < now) {
      otpStore.delete(phone);
      persistentStore.deleteOtpRecord(phone);
    } else if (!record.verified && record.expiresAt < now) {
      otpStore.delete(phone);
      persistentStore.deleteOtpRecord(phone);
    }
  }
}, 5 * 60 * 1000);
if (cleanupTimer && cleanupTimer.unref) {
  cleanupTimer.unref();
}

function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith('0')) return digits.substring(1);
  if (digits.length === 12 && digits.startsWith('91')) return digits.substring(2);
  if (digits.length === 13 && digits.startsWith('910')) return digits.substring(3);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function hashOtp(otp) {
  return crypto.createHash('sha256').update(String(otp)).digest('hex');
}

function generateSecureOtp() {
  return crypto.randomInt(100000, 1000000).toString();
}

function generateSecureToken() {
  return crypto.randomBytes(32).toString('hex');
}

function normalizeRecordShape(rec) {
  if (!rec) return null;
  return {
    otpHash: rec.otpHash,
    expiresAt: rec.expiresAt instanceof Date ? rec.expiresAt.getTime() : Number(rec.expiresAt),
    attempts: Number(rec.attempts) || 0,
    maxAttempts: Number(rec.maxAttempts) || MAX_VERIFY_ATTEMPTS,
    lastSentAt: rec.lastSentAt instanceof Date ? rec.lastSentAt.getTime() : Number(rec.lastSentAt),
    verified: Boolean(rec.verified),
    resetToken: rec.resetToken || undefined,
    resetTokenExpiresAt: rec.resetTokenExpiresAt
      ? (rec.resetTokenExpiresAt instanceof Date ? rec.resetTokenExpiresAt.getTime() : Number(rec.resetTokenExpiresAt))
      : undefined,
  };
}

function getRecordSync(cleanPhone) {
  return normalizeRecordShape(otpStore.get(cleanPhone) || persistentStore.getOtpRecord(cleanPhone));
}

async function getRecordAsync(cleanPhone) {
  const local = getRecordSync(cleanPhone);
  if (local) return local;
  if (isDbConnected()) {
    try {
      const dbRec = await OtpRecord.findOne({ cleanPhone }).lean();
      if (dbRec) {
        const shaped = normalizeRecordShape(dbRec);
        otpStore.set(cleanPhone, shaped);
        return shaped;
      }
    } catch (err) {
      console.warn('[OTP Service] MongoDB lookup note:', err.message);
    }
  }
  return null;
}

function saveRecordSync(cleanPhone, record) {
  otpStore.set(cleanPhone, record);
  persistentStore.saveOtpRecord(cleanPhone, record);
}

async function saveRecordAsync(cleanPhone, record) {
  saveRecordSync(cleanPhone, record);
  if (isDbConnected()) {
    try {
      await OtpRecord.findOneAndUpdate(
        { cleanPhone },
        {
          cleanPhone,
          otpHash: record.otpHash,
          expiresAt: new Date(record.resetTokenExpiresAt || record.expiresAt),
          attempts: record.attempts,
          maxAttempts: record.maxAttempts,
          lastSentAt: new Date(record.lastSentAt),
          verified: Boolean(record.verified),
          resetToken: record.resetToken || null,
          resetTokenExpiresAt: record.resetTokenExpiresAt ? new Date(record.resetTokenExpiresAt) : null,
        },
        { upsert: true, new: true }
      );
    } catch (err) {
      console.warn('[OTP Service] MongoDB save note:', err.message);
    }
  }
}

function removeRecordSync(cleanPhone) {
  otpStore.delete(cleanPhone);
  persistentStore.deleteOtpRecord(cleanPhone);
}

async function removeRecordAsync(cleanPhone) {
  removeRecordSync(cleanPhone);
  if (isDbConnected()) {
    try {
      await OtpRecord.deleteOne({ cleanPhone });
    } catch (err) {
      console.warn('[OTP Service] MongoDB delete note:', err.message);
    }
  }
}

/**
 * Selects ONLY ONE active SMS provider at a time.
 * Honors optional SMS_PROVIDER override, otherwise selects first configured provider.
 */
function getConfiguredSmsProvider() {
  const configured = {
    fast2sms: Boolean(process.env.FAST2SMS_API_KEY && process.env.FAST2SMS_API_KEY.trim()),
    twofactor: Boolean(process.env.TWOFACTOR_API_KEY && process.env.TWOFACTOR_API_KEY.trim()),
    twilio: Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      process.env.TWILIO_PHONE_NUMBER
    ),
    msg91: Boolean(process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID),
  };

  const preferred = String(process.env.SMS_PROVIDER || '').trim().toLowerCase();
  if (preferred && configured[preferred]) {
    return preferred;
  }

  for (const name of ['fast2sms', 'twofactor', 'twilio', 'msg91']) {
    if (configured[name]) return name;
  }

  return null;
}

function hasSmsProvider() {
  return Boolean(getConfiguredSmsProvider());
}

function hasEmailProvider() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY.trim());
}

/**
 * Sends OTP strictly through the single active SMS provider.
 */
async function dispatchSingleSmsProvider(provider, cleanPhone, otp) {
  if (provider === 'fast2sms') {
    const route = process.env.FAST2SMS_ROUTE || 'otp';
    const payload =
      route === 'q'
        ? {
            message: `Your Fasal Drishti password reset OTP is ${otp}. Valid for 5 minutes.`,
            language: 'english',
            route: 'q',
            numbers: cleanPhone,
          }
        : {
            variables_values: otp,
            route,
            numbers: cleanPhone,
          };

    const res = await axios.post('https://www.fast2sms.com/dev/bulkV2', payload, {
      headers: { authorization: process.env.FAST2SMS_API_KEY.trim() },
      timeout: 8000,
    });

    if (res.data?.return === true) {
      return { sent: true, channel: 'sms', provider: 'fast2sms' };
    }
    throw new Error(res.data?.message || 'Fast2SMS rejected OTP request');
  }

  if (provider === 'twofactor') {
    const apiKey = process.env.TWOFACTOR_API_KEY.trim();
    const template = process.env.TWOFACTOR_TEMPLATE_NAME || '';
    const url = template
      ? `https://2factor.in/API/V1/${apiKey}/SMS/+91${cleanPhone}/${otp}/${encodeURIComponent(template)}`
      : `https://2factor.in/API/V1/${apiKey}/SMS/+91${cleanPhone}/${otp}`;
    const res = await axios.get(url, { timeout: 8000 });
    if (String(res.data?.Status || '').toLowerCase() === 'success') {
      return { sent: true, channel: 'sms', provider: 'twofactor' };
    }
    throw new Error(res.data?.Details || '2Factor rejected OTP request');
  }

  if (provider === 'twilio') {
    const auth = Buffer.from(
      `${process.env.TWILIO_ACCOUNT_SID.trim()}:${process.env.TWILIO_AUTH_TOKEN.trim()}`
    ).toString('base64');
    await axios.post(
      `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID.trim()}/Messages.json`,
      new URLSearchParams({
        To: `+91${cleanPhone}`,
        From: process.env.TWILIO_PHONE_NUMBER.trim(),
        Body: `Your Fasal Drishti password reset OTP is ${otp}. Valid for 5 minutes. Do not share this code.`,
      }).toString(),
      {
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        timeout: 8000,
      }
    );
    return { sent: true, channel: 'sms', provider: 'twilio' };
  }

  if (provider === 'msg91') {
    const res = await axios.post(
      'https://control.msg91.com/api/v5/otp',
      {
        template_id: process.env.MSG91_TEMPLATE_ID.trim(),
        mobile: `91${cleanPhone}`,
        otp,
      },
      {
        headers: {
          authkey: process.env.MSG91_AUTH_KEY.trim(),
          'Content-Type': 'application/json',
        },
        timeout: 8000,
      }
    );
    if (res.data?.type === 'success') {
      return { sent: true, channel: 'sms', provider: 'msg91' };
    }
    throw new Error(res.data?.message || 'MSG91 rejected OTP request');
  }

  throw new Error('No supported SMS provider configured');
}

async function dispatchEmailFallback(email, otp) {
  if (!email || !hasEmailProvider()) return { sent: false };
  await axios.post(
    'https://api.resend.com/emails',
    {
      from: process.env.EMAIL_FROM || 'Fasal Drishti <onboarding@resend.dev>',
      to: [email],
      subject: 'Fasal Drishti Password Reset OTP',
      text: `Your Fasal Drishti password reset OTP is ${otp}. Valid for 5 minutes. Do not share it with anyone.`,
    },
    {
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        'Content-Type': 'application/json',
      },
      timeout: 8000,
    }
  );
  return { sent: true, channel: 'email', provider: 'resend' };
}

/**
 * Send OTP via single configured SMS provider (or email fallback when configured).
 * Never fakes SMS delivery in production if credentials are missing or fail.
 */
async function sendOtp(phone, options = {}) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone || cleanPhone.length !== 10) {
    const err = new Error('Please provide a valid 10-digit mobile number.');
    err.code = 'INVALID_PHONE';
    err.statusCode = 400;
    throw err;
  }

  const now = Date.now();
  const existing = await getRecordAsync(cleanPhone);

  if (existing && (now - existing.lastSentAt) < RESEND_COOLDOWN_MS) {
    const remainingSeconds = Math.ceil((RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
    const err = new Error(`Please wait ${remainingSeconds} seconds before requesting a new OTP.`);
    err.code = 'COOLDOWN_ACTIVE';
    err.remainingSeconds = remainingSeconds;
    err.statusCode = 429;
    throw err;
  }

  const otp = generateSecureOtp();
  const otpHash = hashOtp(otp);
  const activeSmsProvider = getConfiguredSmsProvider();
  let dispatchResult = { sent: false, channel: 'none', provider: null };

  if (activeSmsProvider) {
    try {
      dispatchResult = await dispatchSingleSmsProvider(activeSmsProvider, cleanPhone, otp);
    } catch (providerErr) {
      const httpStatus = providerErr.response?.status;
      const safeDetail = String(providerErr.response?.data?.Details || providerErr.response?.data?.message || providerErr.message || '')
        .replace(/\/API\/V1\/[^/]+\//gi, '/API/V1/[REDACTED]/');
      console.error(`[OTP Service] ${activeSmsProvider} dispatch error (${httpStatus || providerErr.code || 'ERR'}):`, safeDetail);

      if (httpStatus === 401 || httpStatus === 403 || /invalid api key|unauthorized/i.test(safeDetail)) {
        const err = new Error(`SMS gateway authentication failed (${activeSmsProvider}). Verify the server API credentials.`);
        err.code = 'INVALID_SMS_CREDENTIALS';
        err.statusCode = 502;
        throw err;
      }
      if (providerErr.code === 'ECONNABORTED' || providerErr.code === 'ENOTFOUND' || providerErr.code === 'ETIMEDOUT') {
        const err = new Error('Network error while contacting SMS gateway. Please try again.');
        err.code = 'SMS_NETWORK_ERROR';
        err.statusCode = 504;
        throw err;
      }
      const err = new Error(`SMS OTP delivery failed via ${activeSmsProvider}. Please verify gateway balance/template and try again.`);
      err.code = 'SMS_DELIVERY_FAILED';
      err.statusCode = 502;
      throw err;
    }
  } else if (options.email && hasEmailProvider()) {
    try {
      dispatchResult = await dispatchEmailFallback(options.email, otp);
    } catch (emailErr) {
      console.error('[OTP Service] Email fallback error:', emailErr.message);
      if (IS_PRODUCTION) {
        const err = new Error('OTP email delivery failed. Please try again shortly.');
        err.code = 'OTP_DELIVERY_FAILED';
        err.statusCode = 502;
        throw err;
      }
    }
  } else if (IS_PRODUCTION) {
    const err = new Error(
      'SMS OTP सेवा सर्वर पर कॉन्फ़िगर नहीं है (FAST2SMS_API_KEY / TWOFACTOR_API_KEY / Twilio सेट नहीं है)। कृपया एडमिन से संपर्क करें।'
    );
    err.code = 'SMS_GATEWAY_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }

  await saveRecordAsync(cleanPhone, {
    otpHash,
    expiresAt: now + OTP_EXPIRY_MS,
    attempts: 0,
    maxAttempts: MAX_VERIFY_ATTEMPTS,
    lastSentAt: now,
    verified: false,
  });

  if (!IS_PRODUCTION && !dispatchResult.sent) {
    console.log(`[OTP Service DEV] +91-${cleanPhone} OTP generated (local dev console only).`);
  }

  return {
    success: true,
    message:
      dispatchResult.channel === 'email'
        ? 'OTP sent to your registered email address.'
        : 'OTP sent successfully to registered mobile number.',
    deliveryChannel: dispatchResult.sent ? dispatchResult.channel : 'dev_console',
    provider: dispatchResult.provider || 'dev',
    cooldownSeconds: Math.ceil(RESEND_COOLDOWN_MS / 1000),
    debugOtp: (!IS_PRODUCTION && !dispatchResult.sent) ? otp : undefined,
  };
}

function evaluateOtpVerification(cleanPhone, enteredOtp, record, saveFn, removeFn) {
  if (!record) {
    return { success: false, code: 'NO_OTP_REQUESTED', message: 'No OTP requested for this number. Please request a new OTP.' };
  }

  if (record.verified) {
    return { success: false, code: 'OTP_ALREADY_USED', message: 'This OTP has already been used. Please request a new OTP.' };
  }

  const now = Date.now();
  if (record.expiresAt < now) {
    removeFn(cleanPhone);
    return { success: false, code: 'OTP_EXPIRED', message: 'OTP has expired. Please request a new OTP.' };
  }

  if (record.attempts >= record.maxAttempts) {
    removeFn(cleanPhone);
    return { success: false, code: 'MAX_ATTEMPTS_EXCEEDED', message: 'Maximum attempts exceeded. Please request a new OTP.' };
  }

  const enteredHash = hashOtp(String(enteredOtp).trim());
  if (enteredHash !== record.otpHash) {
    record.attempts += 1;
    saveFn(cleanPhone, record);
    const remaining = record.maxAttempts - record.attempts;
    return {
      success: false,
      code: 'INVALID_OTP',
      message: `Invalid OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  const resetToken = generateSecureToken();
  record.verified = true;
  record.otpHash = ''; // Consume OTP immediately after single successful verification
  record.resetToken = resetToken;
  record.resetTokenExpiresAt = now + RESET_TOKEN_EXPIRY_MS;
  saveFn(cleanPhone, record);

  return {
    success: true,
    code: 'OTP_VERIFIED',
    message: 'OTP verified successfully.',
    resetToken,
  };
}

function verifyOtp(phone, enteredOtp) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) {
    return { success: false, code: 'INVALID_PHONE', message: 'Please provide a valid phone number.' };
  }
  const record = getRecordSync(cleanPhone);
  return evaluateOtpVerification(cleanPhone, enteredOtp, record, saveRecordSync, removeRecordSync);
}

async function verifyOtpAsync(phone, enteredOtp) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) {
    return { success: false, code: 'INVALID_PHONE', message: 'Please provide a valid phone number.' };
  }
  const record = await getRecordAsync(cleanPhone);
  let pendingSave = null;
  let pendingRemove = false;
  const result = evaluateOtpVerification(
    cleanPhone,
    enteredOtp,
    record,
    (_p, rec) => { pendingSave = rec; },
    () => { pendingRemove = true; }
  );
  if (pendingRemove) await removeRecordAsync(cleanPhone);
  else if (pendingSave) await saveRecordAsync(cleanPhone, pendingSave);
  return result;
}

function verifyResetToken(phone, resetToken) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone || !resetToken) return false;
  const record = getRecordSync(cleanPhone);
  if (!record || !record.verified) return false;
  const now = Date.now();
  if (!record.resetTokenExpiresAt || record.resetTokenExpiresAt < now) {
    removeRecordSync(cleanPhone);
    return false;
  }
  return record.resetToken === resetToken;
}

async function verifyResetTokenAsync(phone, resetToken) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone || !resetToken) return false;
  const record = await getRecordAsync(cleanPhone);
  if (!record || !record.verified) return false;
  const now = Date.now();
  if (!record.resetTokenExpiresAt || record.resetTokenExpiresAt < now) {
    await removeRecordAsync(cleanPhone);
    return false;
  }
  return record.resetToken === resetToken;
}

function clearOtp(phone) {
  const cleanPhone = normalizePhone(phone);
  if (cleanPhone) removeRecordSync(cleanPhone);
}

async function clearOtpAsync(phone) {
  const cleanPhone = normalizePhone(phone);
  if (cleanPhone) await removeRecordAsync(cleanPhone);
}

module.exports = {
  normalizePhone,
  getConfiguredSmsProvider,
  hasSmsProvider,
  hasEmailProvider,
  sendOtp,
  verifyOtp,
  verifyOtpAsync,
  verifyResetToken,
  verifyResetTokenAsync,
  clearOtp,
  clearOtpAsync,
};
