const express = require('express');
const router = express.Router();
const {
  register,
  login,
  adminLogin,
  demoLogin,
  getMe,
  forgotPasswordSendOtp,
  forgotPasswordVerifyOtp,
  forgotPasswordReset,
  refreshSession,
  logoutUser,
  deleteMyAccount,
  deleteAccountByCredentials,
} = require('../controllers/authController');
const { protect, optionalProtect } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimiter');
const { logLoginEvent } = require('../utils/securityLogger');
const { normalizePhone } = require('../utils/authSecurity');

const onRateLimited = (eventPrefix) => (req, retryAfterSec) => {
  const { cleanPhone } = normalizePhone(req.body?.phone || '');
  logLoginEvent(req, {
    phone: cleanPhone,
    role: eventPrefix === 'admin' ? 'admin' : 'unknown',
    eventType: 'rate_limited',
    sessionStatus: 'blocked',
    failureReason: `Rate limit exceeded (${retryAfterSec}s cooldown)`,
  }).catch(() => {});
};

const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: 'register',
  includePhone: true,
  message: 'Too many registration attempts.',
  onLimit: onRateLimited('register'),
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'login',
  includePhone: true,
  message: 'Too many login attempts for this mobile number.',
  onLimit: onRateLimited('login'),
});

const adminLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  keyPrefix: 'admin-login',
  includePhone: true,
  message: 'Too many administrator login attempts.',
  onLimit: onRateLimited('admin'),
});

const otpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'otp-send',
  includePhone: true,
  message: 'Too many OTP requests.',
  onLimit: onRateLimited('otp'),
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'otp-verify',
  includePhone: true,
  message: 'Too many OTP verification attempts.',
  onLimit: onRateLimited('otp'),
});

router.post('/register', registerLimiter, register);
router.post('/login', loginLimiter, login);
router.post('/admin/login', adminLoginLimiter, adminLogin);
router.post('/demo-login', loginLimiter, demoLogin);
router.post('/refresh', refreshSession);
router.post('/logout', optionalProtect, logoutUser);
router.get('/me', protect, getMe);
router.delete('/account', protect, deleteMyAccount);
router.post('/account/delete-request', loginLimiter, deleteAccountByCredentials);

// Forgot Password with OTP Lifecycle
router.post('/forgot-password/send-otp', otpLimiter, forgotPasswordSendOtp);
router.post('/forgot-password/verify-otp', otpVerifyLimiter, forgotPasswordVerifyOtp);
router.post('/forgot-password/reset-password', otpVerifyLimiter, forgotPasswordReset);

module.exports = router;
