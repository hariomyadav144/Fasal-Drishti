const crypto = require('crypto');
const axios = require('axios');
const persistentStore = require('../utils/persistentStore');

/**
 * Persistent + In-Memory OTP Cache with SHA-256 hashing and TTL expiration.
 * Persisting to persistentStore ensures OTPs survive server restarts.
 */
const otpStore = new Map();

// Configuration Constants
const OTP_EXPIRY_MS = 10 * 60 * 1000;        // 10 minutes
const RESEND_COOLDOWN_MS = 60 * 1000;        // 60 seconds cooldown
const MAX_VERIFY_ATTEMPTS = 5;               // Max 5 attempts
const RESET_TOKEN_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes to reset password

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Clean expired in-memory records every 5 minutes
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

function getRecord(cleanPhone) {
  return otpStore.get(cleanPhone) || persistentStore.getOtpRecord(cleanPhone) || null;
}

function setRecord(cleanPhone, record) {
  otpStore.set(cleanPhone, record);
  persistentStore.saveOtpRecord(cleanPhone, record);
}

function removeRecord(cleanPhone) {
  otpStore.delete(cleanPhone);
  persistentStore.deleteOtpRecord(cleanPhone);
}

function hasSmsProvider() {
  return Boolean(
    process.env.FAST2SMS_API_KEY ||
    process.env.TWOFACTOR_API_KEY ||
    (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) ||
    (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER)
  );
}

function hasEmailProvider() {
  return Boolean(process.env.RESEND_API_KEY);
}

async function dispatchSmsViaProviders(cleanPhone, otp) {
  const errors = [];

  // 1. Fast2SMS (India) — tries OTP route first, then Quick SMS fallback
  if (process.env.FAST2SMS_API_KEY) {
    try {
      const res = await axios.post(
        'https://www.fast2sms.com/dev/bulkV2',
        {
          variables_values: otp,
          route: process.env.FAST2SMS_ROUTE || 'otp',
          numbers: cleanPhone,
        },
        {
          headers: { authorization: process.env.FAST2SMS_API_KEY },
          timeout: 8000,
        }
      );
      if (res.data?.return === true) {
        return { sent: true, channel: 'sms', provider: 'fast2sms' };
      }
      errors.push(`Fast2SMS: ${res.data?.message || 'rejected'}`);
    } catch (err) {
      errors.push(`Fast2SMS: ${err.response?.data?.message || err.message}`);
    }

    // Fallback to Fast2SMS Quick SMS ('q') if 'otp' route wasn't approved on account
    try {
      const qRes = await axios.post(
        'https://www.fast2sms.com/dev/bulkV2',
        {
          message: `Your Fasal Drishti password reset OTP is ${otp}. Valid for 10 minutes.`,
          language: 'english',
          route: 'q',
          numbers: cleanPhone,
        },
        {
          headers: { authorization: process.env.FAST2SMS_API_KEY },
          timeout: 8000,
        }
      );
      if (qRes.data?.return === true) {
        return { sent: true, channel: 'sms', provider: 'fast2sms-q' };
      }
      errors.push(`Fast2SMS-Q: ${qRes.data?.message || 'rejected'}`);
    } catch (qErr) {
      errors.push(`Fast2SMS-Q: ${qErr.response?.data?.message || qErr.message}`);
    }
  }

  // 2. 2Factor.in (India OTP API)
  if (process.env.TWOFACTOR_API_KEY) {
    try {
      const template = process.env.TWOFACTOR_TEMPLATE_NAME || '';
      const url = template
        ? `https://2factor.in/API/V1/${process.env.TWOFACTOR_API_KEY}/SMS/+91${cleanPhone}/${otp}/${encodeURIComponent(template)}`
        : `https://2factor.in/API/V1/${process.env.TWOFACTOR_API_KEY}/SMS/+91${cleanPhone}/${otp}`;
      const res = await axios.get(url, { timeout: 8000 });
      if (String(res.data?.Status || '').toLowerCase() === 'success') {
        return { sent: true, channel: 'sms', provider: '2factor' };
      }
      errors.push(`2Factor: ${res.data?.Details || 'rejected'}`);
    } catch (err) {
      errors.push(`2Factor: ${err.response?.data?.Details || err.message}`);
    }
  }

  // 3. MSG91 (India DLT OTP API)
  if (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    try {
      const res = await axios.post(
        'https://control.msg91.com/api/v5/otp',
        {
          template_id: process.env.MSG91_TEMPLATE_ID,
          mobile: `91${cleanPhone}`,
          otp,
        },
        {
          headers: {
            authkey: process.env.MSG91_AUTH_KEY,
            'Content-Type': 'application/json',
          },
          timeout: 8000,
        }
      );
      if (res.data?.type === 'success') {
        return { sent: true, channel: 'sms', provider: 'msg91' };
      }
      errors.push(`MSG91: ${res.data?.message || 'rejected'}`);
    } catch (err) {
      errors.push(`MSG91: ${err.response?.data?.message || err.message}`);
    }
  }

  // 4. Twilio SMS
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER) {
    try {
      const auth = Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      await axios.post(
        `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
        new URLSearchParams({
          To: `+91${cleanPhone}`,
          From: process.env.TWILIO_PHONE_NUMBER,
          Body: `Your Fasal Drishti password reset verification code is: ${otp}. Valid for 10 minutes. Do not share this OTP.`,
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
    } catch (err) {
      errors.push(`Twilio: ${err.response?.data?.message || err.message}`);
    }
  }

  return { sent: false, errors };
}

async function dispatchEmailFallback(email, otp) {
  if (!email || !process.env.RESEND_API_KEY) return { sent: false };
  try {
    await axios.post(
      'https://api.resend.com/emails',
      {
        from: process.env.EMAIL_FROM || 'Fasal Drishti <onboarding@resend.dev>',
        to: [email],
        subject: 'Fasal Drishti Password Reset OTP',
        text: `Your Fasal Drishti password reset OTP is ${otp}. Valid for 10 minutes. Do not share it with anyone.`,
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        timeout: 8000,
      }
    );
    return { sent: true, channel: 'email', provider: 'resend' };
  } catch (err) {
    console.warn('[OTP Service] Email OTP fallback failed:', err.message);
    return { sent: false };
  }
}

/**
 * Send OTP to registered farmer mobile number (or email fallback when configured).
 * Never fakes SMS delivery in production if no SMS/email gateway is configured.
 */
async function sendOtp(phone, options = {}) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone || cleanPhone.length !== 10) {
    const err = new Error('Please provide a valid 10-digit mobile number.');
    err.code = 'INVALID_PHONE';
    throw err;
  }

  const now = Date.now();
  const existing = getRecord(cleanPhone);

  if (existing && (now - existing.lastSentAt) < RESEND_COOLDOWN_MS) {
    const remainingSeconds = Math.ceil((RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000);
    const err = new Error(`Please wait ${remainingSeconds} seconds before requesting a new OTP.`);
    err.code = 'COOLDOWN_ACTIVE';
    err.remainingSeconds = remainingSeconds;
    throw err;
  }

  const otp = generateSecureOtp();
  const otpHash = hashOtp(otp);

  let dispatchResult = { sent: false, channel: 'none', errors: [] };

  if (hasSmsProvider()) {
    dispatchResult = await dispatchSmsViaProviders(cleanPhone, otp);
  }

  if (!dispatchResult.sent && options.email && hasEmailProvider()) {
    dispatchResult = await dispatchEmailFallback(options.email, otp);
  }

  if (!dispatchResult.sent && IS_PRODUCTION) {
    if (!hasSmsProvider() && !(options.email && hasEmailProvider())) {
      const err = new Error(
        'SMS OTP सेवा सर्वर पर कॉन्फ़िगर नहीं है (FAST2SMS_API_KEY / TWOFACTOR_API_KEY / TWILIO सेट नहीं है)। कृपया एडमिन से संपर्क करें।'
      );
      err.code = 'SMS_GATEWAY_NOT_CONFIGURED';
      err.statusCode = 503;
      throw err;
    }

    const err = new Error(
      `SMS OTP भेजने में समस्या आई। कृपया थोड़ी देर बाद पुनः प्रयास करें।`
    );
    err.code = 'SMS_DELIVERY_FAILED';
    err.statusCode = 502;
    console.error('[OTP Service] Provider delivery errors:', dispatchResult.errors);
    throw err;
  }

  // Persist OTP record only once delivery succeeded (or in non-production dev/test mode)
  setRecord(cleanPhone, {
    otpHash,
    expiresAt: now + OTP_EXPIRY_MS,
    attempts: 0,
    maxAttempts: MAX_VERIFY_ATTEMPTS,
    lastSentAt: now,
    verified: false,
  });

  if (!IS_PRODUCTION) {
    console.log(`[OTP Service DEV] +91-${cleanPhone} OTP: ${otp}`);
  }

  return {
    success: true,
    message:
      dispatchResult.channel === 'email'
        ? 'OTP sent to your registered email address.'
        : 'OTP sent successfully to registered mobile number.',
    deliveryChannel: dispatchResult.sent ? dispatchResult.channel : 'dev_console',
    cooldownSeconds: Math.ceil(RESEND_COOLDOWN_MS / 1000),
    debugOtp: !IS_PRODUCTION ? otp : undefined,
  };
}

/**
 * Verify OTP entered by user
 */
function verifyOtp(phone, enteredOtp) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) {
    return { success: false, code: 'INVALID_PHONE', message: 'Please provide a valid phone number.' };
  }

  const record = getRecord(cleanPhone);
  if (!record) {
    return { success: false, code: 'NO_OTP_REQUESTED', message: 'No OTP requested for this number. Please request a new OTP.' };
  }

  const now = Date.now();
  if (record.expiresAt < now) {
    removeRecord(cleanPhone);
    return { success: false, code: 'OTP_EXPIRED', message: 'OTP has expired. Please request a new OTP.' };
  }

  if (record.attempts >= record.maxAttempts) {
    removeRecord(cleanPhone);
    return { success: false, code: 'MAX_ATTEMPTS_EXCEEDED', message: 'Maximum attempts exceeded. Please request a new OTP.' };
  }

  const enteredHash = hashOtp(String(enteredOtp).trim());
  if (enteredHash !== record.otpHash) {
    record.attempts += 1;
    setRecord(cleanPhone, record);
    const remaining = record.maxAttempts - record.attempts;
    return {
      success: false,
      code: 'INVALID_OTP',
      message: `Invalid OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  const resetToken = generateSecureToken();
  record.verified = true;
  record.resetToken = resetToken;
  record.resetTokenExpiresAt = now + RESET_TOKEN_EXPIRY_MS;
  setRecord(cleanPhone, record);

  return {
    success: true,
    code: 'OTP_VERIFIED',
    message: 'OTP verified successfully.',
    resetToken,
  };
}

function verifyResetToken(phone, resetToken) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone || !resetToken) return false;

  const record = getRecord(cleanPhone);
  if (!record || !record.verified) return false;

  const now = Date.now();
  if (!record.resetTokenExpiresAt || record.resetTokenExpiresAt < now) {
    removeRecord(cleanPhone);
    return false;
  }

  return record.resetToken === resetToken;
}

function clearOtp(phone) {
  const cleanPhone = normalizePhone(phone);
  if (cleanPhone) {
    removeRecord(cleanPhone);
  }
}

module.exports = {
  normalizePhone,
  hasSmsProvider,
  hasEmailProvider,
  sendOtp,
  verifyOtp,
  verifyResetToken,
  clearOtp,
};
