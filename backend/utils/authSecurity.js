const crypto = require('crypto');

/**
 * Normalize an Indian mobile number consistently to 10-digit cleanPhone and +91 e164Phone.
 * Preserves compatibility with legacy records while rejecting malformed numbers.
 */
function normalizePhone(rawPhone) {
  if (rawPhone === undefined || rawPhone === null) {
    return { isValid: false, cleanPhone: '', e164Phone: '', error: 'Mobile number is required' };
  }

  let digits = String(rawPhone).trim().replace(/[\s\-().+]/g, '');
  if (digits.startsWith('910') && digits.length === 13) {
    digits = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      isValid: false,
      cleanPhone: digits,
      e164Phone: digits ? `+91${digits}` : '',
      error: 'Please enter a valid 10-digit mobile number starting with 6-9',
    };
  }

  return {
    isValid: true,
    cleanPhone: digits,
    e164Phone: `+91${digits}`,
    error: null,
  };
}

/**
 * Return all equivalent stored phone strings for DB lookups across mixed legacy formats.
 */
function getPhoneLookupVariants(rawPhone) {
  const raw = String(rawPhone || '').trim();
  const { cleanPhone, e164Phone } = normalizePhone(raw);
  const candidates = new Set();
  if (cleanPhone) {
    candidates.add(cleanPhone);
    candidates.add(`+91${cleanPhone}`);
    candidates.add(`91${cleanPhone}`);
    candidates.add(`0${cleanPhone}`);
  }
  if (e164Phone) candidates.add(e164Phone);
  if (raw) candidates.add(raw);
  return Array.from(candidates).filter(Boolean);
}

/**
 * Strip all sensitive credentials and tokens before returning user objects to any client or admin view.
 */
function sanitizeUser(user, extra = {}) {
  if (!user) return null;
  const plain = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  const id = (plain._id || plain.id || '').toString();
  const { cleanPhone, e164Phone } = normalizePhone(plain.cleanPhone || plain.phone || '');

  return {
    _id: id,
    id,
    name: plain.name || 'Farmer',
    phone: cleanPhone || plain.phone || '',
    cleanPhone: cleanPhone || plain.cleanPhone || '',
    e164Phone: e164Phone || plain.e164Phone || '',
    email: plain.email || '',
    role: plain.role || 'farmer',
    languagePreference: plain.languagePreference || 'hi',
    isOnboarded: Boolean(plain.isOnboarded),
    accountStatus: plain.accountStatus || 'active',
    isDemo: Boolean(plain.isDemo),
    lastLoginAt: plain.lastLoginAt || null,
    createdAt: plain.createdAt || null,
    updatedAt: plain.updatedAt || null,
    ...extra,
  };
}

/**
 * Parse safe browser/OS/device metadata from HTTP User-Agent header.
 */
function parseDeviceInfo(req) {
  const ua = String(req?.headers?.['user-agent'] || '').slice(0, 240);
  if (!ua) {
    return { browser: 'Unknown', os: 'Unknown', deviceType: 'unknown', userAgentSummary: '' };
  }

  let browser = 'Other';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  else if (/node|axios|PostmanRuntime|curl/i.test(ua)) browser = 'API Client';

  let os = 'Other';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let deviceType = 'desktop';
  if (/iPad|Tablet/i.test(ua)) deviceType = 'tablet';
  else if (/Mobile|Android|iPhone/i.test(ua)) deviceType = 'mobile';
  else if (browser === 'API Client') deviceType = 'client';

  return {
    browser,
    os,
    deviceType,
    userAgentSummary: `${browser} on ${os} (${deviceType})`,
  };
}

/**
 * Derive a privacy-preserving network tag (masked IP / hash) for rate limiting & abuse review.
 * Never store or represent this as a verified geographic or home address.
 */
function getClientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return String(req?.ip || req?.socket?.remoteAddress || 'unknown');
}

function getMinimalNetworkTag(req) {
  const rawIp = getClientIp(req);
  if (!rawIp || rawIp === 'unknown') return 'net:unknown';
  const hash = crypto.createHash('sha256').update(rawIp).digest('hex').slice(0, 10);
  return `net:${hash}`;
}

module.exports = {
  normalizePhone,
  getPhoneLookupVariants,
  sanitizeUser,
  parseDeviceInfo,
  getClientIp,
  getMinimalNetworkTag,
};
