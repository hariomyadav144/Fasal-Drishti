import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  Phone,
  Lock,
  ArrowRight,
  UserPlus,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  RotateCcw,
  ArrowLeft,
  Mic,
  Eye,
  EyeOff,
} from 'lucide-react';
import api, { normalizePhone } from '../services/api';
import VoiceFormChatbot, { FieldMicButton } from '../components/VoiceFormChatbot';

export default function Login({ onNavigateRegister, onNavigateAdmin }) {
  const { login } = useAuth();
  const { t, lang, setLanguage } = useLanguage();

  // Mode: 'login' | 'forgot_phone' | 'forgot_otp' | 'forgot_new_pass' | 'forgot_success'
  const [mode, setMode] = useState('login');

  const [phone, setPhone] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('krishi_remember_phone') || '';
    }
    return '';
  });
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('krishi_remember_me');
      if (stored !== null) return stored === 'true';
    }
    return true;
  });

  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [loading, setLoading] = useState(false);

  // Forgot password flow state
  const [forgotPhone, setForgotPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [successMessage, setSuccessMessage] = useState('');
  const [devOtpHint, setDevOtpHint] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [activeVoiceField, setActiveVoiceField] = useState(null);
  const [voiceNotice, setVoiceNotice] = useState(null);
  const [botOpen, setBotOpen] = useState(false);

  const showFieldHint = (msg, isErr = false) => {
    setVoiceNotice({ msg, isErr });
    setTimeout(() => setVoiceNotice(null), 4000);
  };

  useEffect(() => {
    let timer;
    if (cooldown > 0) {
      timer = setInterval(() => {
        setCooldown((c) => Math.max(0, c - 1));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [cooldown]);

  const openAdminPortal = () => {
    if (typeof onNavigateAdmin === 'function') {
      onNavigateAdmin();
    } else {
      window.location.hash = '#/admin-login';
    }
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setErrorCode('');

    const cleanPhone = String(phone).replace(/\D/g, '').slice(-10);
    const cleanPassword = (password || '').trim();

    if (!cleanPhone || !cleanPassword) {
      setError(t('auth.fillRequiredFields', 'Please fill in all required fields.'));
      return;
    }

    if (cleanPhone.length !== 10) {
      setError(t('auth.enterValidPhone', 'Please enter a valid 10-digit mobile number.'));
      return;
    }

    if (rememberMe) {
      localStorage.setItem('krishi_remember_phone', cleanPhone);
      localStorage.setItem('krishi_remember_me', 'true');
    } else {
      localStorage.removeItem('krishi_remember_phone');
      localStorage.setItem('krishi_remember_me', 'false');
    }

    setLoading(true);
    const res = await login(cleanPhone, cleanPassword, rememberMe);
    setLoading(false);

    if (!res.success) {
      setErrorCode(res.code || '');
      if (res.code === 'WRONG_PASSWORD' || res.code === 'INVALID_CREDENTIALS' || res.code === 'ACCOUNT_NOT_FOUND') {
        setError(t('auth.invalidCredentials', 'Phone number or password is incorrect.'));
      } else if (res.message?.includes('bufferCommands') || res.message?.includes('findOne') || res.message?.includes('initial connection')) {
        setError(t('auth.unableToCreateAccount', 'Unable to log in right now. Please try again in a few moments.'));
      } else if (res.message?.includes('network') || res.message?.includes('Network')) {
        setError(t('auth.networkError', 'Network connection unavailable. Please try again.'));
      } else if (res.message?.includes('timed out') || res.message?.includes('timeout')) {
        setError(t('auth.timeoutError', 'Server response timed out. The server may be waking up, please try again.'));
      } else {
        setError(res.message || t('auth.invalidCredentials', 'Phone number or password is incorrect.'));
      }
    }
  };

  const handleSendOtp = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setError('');
    setSuccessMessage('');
    setDevOtpHint('');
    const clean = normalizePhone(forgotPhone);
    if (!clean || clean.length !== 10) {
      setError(lang === 'hi' ? 'कृपया मान्य 10-अंकों का मोबाइल नंबर दर्ज करें।' : 'Please enter a valid 10-digit mobile number.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password/send-otp', { phone: clean });
      setLoading(false);
      if (res.data?.success) {
        setCooldown(res.data.cooldownSeconds || 60);
        setMode('forgot_otp');
        if (res.data.debugOtp) {
          setDevOtpHint(String(res.data.debugOtp));
        }
        setSuccessMessage(
          res.data.deliveryChannel === 'email'
            ? (lang === 'hi' ? 'OTP आपके पंजीकृत ईमेल पर भेजा गया है।' : 'OTP sent to your registered email address.')
            : (lang === 'hi' ? 'OTP आपके पंजीकृत मोबाइल नंबर पर भेज दिया गया है।' : 'OTP sent successfully to your registered mobile number.')
        );
      } else {
        setError(res.data?.message || 'Failed to send OTP.');
      }
    } catch (err) {
      setLoading(false);
      const code = err.response?.data?.code;
      if (code === 'SMS_GATEWAY_NOT_CONFIGURED') {
        setError(
          lang === 'hi'
            ? 'SMS OTP भेजने के लिए सर्वर पर SMS Gateway (FAST2SMS_API_KEY / TWOFACTOR_API_KEY / Twilio) कॉन्फ़िगर होना ज़रूरी है।'
            : 'SMS OTP gateway (FAST2SMS_API_KEY / TWOFACTOR_API_KEY / Twilio) is not configured on the server yet.'
        );
      } else if (code === 'INVALID_SMS_CREDENTIALS') {
        setError(
          lang === 'hi'
            ? 'सर्वर पर SMS Gateway API कुंजी अमान्य है। कृपया एडमिन से संपर्क करें।'
            : 'SMS Gateway API credentials on the server failed authentication.'
        );
      } else if (code === 'SMS_NETWORK_ERROR' || code === 'SMS_DELIVERY_FAILED') {
        setError(
          lang === 'hi'
            ? 'SMS OTP भेजने में सर्वर नेटवर्क/गेटवे त्रुटि हुई। कृपया थोड़ी देर बाद पुनः प्रयास करें।'
            : err.response?.data?.message || 'SMS OTP delivery failed. Please try again shortly.'
        );
      } else {
        setError(err.response?.data?.message || err.message || 'Error sending OTP. Please try again.');
      }
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');
    const clean = normalizePhone(forgotPhone);
    const cleanOtp = (otp || '').trim();
    if (!cleanOtp || cleanOtp.length < 4) {
      setError(lang === 'hi' ? 'कृपया 6-अंकों का OTP दर्ज करें।' : 'Please enter the 6-digit verification OTP.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password/verify-otp', { phone: clean, otp: cleanOtp });
      setLoading(false);
      if (res.data?.success && res.data.resetToken) {
        setResetToken(res.data.resetToken);
        setMode('forgot_new_pass');
        setError('');
        setDevOtpHint('');
      } else {
        setError(res.data?.message || 'Invalid OTP.');
      }
    } catch (err) {
      setLoading(false);
      setError(err.response?.data?.message || 'Invalid or expired OTP.');
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');
    const clean = normalizePhone(forgotPhone);
    const cleanNewPass = (newPassword || '').trim();
    const cleanConfirmPass = (confirmPassword || '').trim();

    if (!cleanNewPass || cleanNewPass.length < 6) {
      setError(lang === 'hi' ? 'नया पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।' : 'New password must be at least 6 characters long.');
      return;
    }

    if (cleanNewPass !== cleanConfirmPass) {
      setError(lang === 'hi' ? 'दोनों पासवर्ड मेल नहीं खाते।' : 'Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password/reset-password', {
        phone: clean,
        resetToken,
        newPassword: cleanNewPass,
      });
      setLoading(false);
      if (res.data?.success) {
        setPhone(clean);
        localStorage.setItem('krishi_remember_phone', clean);
        setMode('forgot_success');
        setError('');
      } else {
        setError(res.data?.message || 'Failed to reset password.');
      }
    } catch (err) {
      setLoading(false);
      setError(err.response?.data?.message || 'Password reset failed. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50 via-white to-emerald-50/50 flex flex-col items-center justify-center px-4 py-6 text-slate-900">
      <div className="w-full max-w-md space-y-5">
        {/* Language Toggle & Fasal Drishti Branding */}
        <div className="text-center space-y-3">
          <div className="inline-flex p-1 bg-white rounded-xl border border-emerald-200/80 shadow-xs">
            <button
              type="button"
              id="login-lang-hi-btn"
              onClick={() => setLanguage('hi')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                lang === 'hi'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              हिंदी
            </button>
            <button
              type="button"
              id="login-lang-en-btn"
              onClick={() => setLanguage('en')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                lang === 'en'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-slate-600 hover:text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              English
            </button>
          </div>

          <div>
            <div className="w-14 h-14 rounded-2xl bg-white border border-emerald-100 mx-auto flex items-center justify-center shadow-sm p-1 mb-2.5 overflow-hidden">
              <img
                src="./logo.png"
                alt="Fasal Drishti Logo"
                className="w-full h-full object-contain rounded-xl"
              />
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {lang === 'hi' ? 'फ़सल दृष्टि' : 'FASAL DRISHTI'}
            </h1>
            <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700 mt-0.5">
              {t('auth.aiSmarterFarming', 'From Space to Soil')}
            </p>
          </div>
        </div>

        {/* Centered White Farmer Login Card */}
        <div className="bg-white rounded-2xl shadow-lg border border-emerald-100 p-6 sm:p-7">
          {error && (
            <div
              id="login-error-message"
              className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl font-medium"
            >
              <p>{error}</p>
              {errorCode === 'ACCOUNT_NOT_FOUND' && onNavigateRegister && mode === 'login' && (
                <button
                  type="button"
                  onClick={onNavigateRegister}
                  className="mt-2 w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{lang === 'hi' ? 'नया किसान खाता बनाएं (Register)' : 'Create New Farmer Account'}</span>
                </button>
              )}
              {(errorCode === 'WRONG_PASSWORD' || errorCode === 'INVALID_CREDENTIALS') && mode === 'login' && (
                <button
                  type="button"
                  id="login-error-otp-reset-btn"
                  onClick={() => {
                    setForgotPhone(String(phone).replace(/\D/g, '').slice(-10));
                    setError('');
                    setErrorCode('');
                    setSuccessMessage('');
                    setMode('forgot_phone');
                  }}
                  className="mt-2 w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 transition shadow-2xs"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{lang === 'hi' ? 'मोबाइल OTP से नया पासवर्ड बनाएं' : 'Reset Password via Mobile OTP'}</span>
                </button>
              )}
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMessage}</span>
            </div>
          )}

          {mode === 'login' && (
            <>
              <div className="mb-4 flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">
                    {lang === 'hi' ? 'किसान लॉग इन' : 'Farmer Login'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'hi'
                      ? 'अपने पंजीकृत मोबाइल नंबर और पासवर्ड से लॉग इन करें'
                      : 'Sign in with your registered mobile number and password'}
                  </p>
                </div>
                <button
                  type="button"
                  id="login-open-voice-bot-btn"
                  onClick={() => setBotOpen(true)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-extrabold transition shadow-2xs"
                  title={lang === 'hi' ? 'बोलकर फॉर्म भरें' : 'Fill by Voice AI'}
                >
                  <Mic className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{lang === 'hi' ? 'बोलकर भरें' : 'Voice Fill'}</span>
                </button>
              </div>

              {voiceNotice && (
                <div
                  className={`mb-3 p-2.5 rounded-xl text-xs font-semibold ${
                    voiceNotice.isErr
                      ? 'bg-amber-50 border border-amber-200 text-amber-900'
                      : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  }`}
                >
                  {voiceNotice.msg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-phone"
                    className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1"
                  >
                    {t('auth.mobileNumber', 'Mobile Number')}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Phone className="w-4 h-4" />
                    </div>
                    <input
                      id="login-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t('auth.mobilePlaceholder', 'Enter 10-digit mobile number')}
                      className="block w-full pl-10 pr-11 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none transition"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center">
                      <FieldMicButton
                        fieldKey="phone"
                        activeField={activeVoiceField}
                        setActiveField={setActiveVoiceField}
                        onValueParsed={(v) => setPhone(v)}
                        onStatusHint={showFieldHint}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-bold text-slate-700 uppercase tracking-wider"
                    >
                      {t('auth.password', 'Password')}
                    </label>
                    <button
                      type="button"
                      id="forgot-password-link"
                      onClick={() => {
                        setForgotPhone(phone);
                        setOtp('');
                        setResetToken('');
                        setNewPassword('');
                        setConfirmPassword('');
                        setDevOtpHint('');
                        setError('');
                        setSuccessMessage('');
                        setMode('forgot_phone');
                      }}
                      className="text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
                    >
                      {lang === 'hi' ? 'पासवर्ड भूल गए?' : 'Forgot Password?'}
                    </button>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('auth.passwordPlaceholder', 'Enter your password')}
                      className="block w-full pl-10 pr-20 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none transition"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <FieldMicButton
                        fieldKey="password"
                        activeField={activeVoiceField}
                        setActiveField={setActiveVoiceField}
                        onValueParsed={(v) => setPassword(v)}
                        onStatusHint={showFieldHint}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center">
                  <input
                    id="remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 text-emerald-600 focus:ring-emerald-500 border-slate-300 rounded cursor-pointer"
                  />
                  <label htmlFor="remember-me" className="ml-2 block text-xs font-semibold text-slate-600 cursor-pointer">
                    {lang === 'hi' ? 'मुझे याद रखें (Remember me)' : 'Remember me'}
                  </label>
                </div>

                <button
                  id="login-submit-btn"
                  type="submit"
                  disabled={loading}
                  className="w-full agri-btn-primary py-3 text-sm font-bold shadow-sm flex items-center justify-center gap-2"
                >
                  <span>{loading ? t('auth.loggingIn', 'Logging in...') : t('auth.loginButton', 'Login')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-slate-100 space-y-3 text-center">
                <p className="text-xs text-slate-600">
                  {t('auth.dontHaveAccount', "Don't have an account?")}{' '}
                  <button
                    type="button"
                    id="login-to-register-btn"
                    onClick={onNavigateRegister}
                    className="font-bold text-emerald-700 hover:text-emerald-800 underline ml-1"
                  >
                    {t('auth.registerLink', 'Register')}
                  </button>
                </p>

                <button
                  type="button"
                  id="login-to-admin-btn"
                  onClick={openAdminPortal}
                  className="w-full py-2 px-3 rounded-xl bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-200 text-slate-700 hover:text-emerald-900 text-xs font-bold transition inline-flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  <span>Admin Portal</span>
                </button>

                <div className="pt-2 text-center text-[11px] text-slate-500">
                  <a
                    href="https://hariomyadav144.github.io/Fasal-Drishti/privacy-policy.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    {lang === 'hi' ? 'गोपनीयता नीति (Privacy Policy)' : 'Privacy Policy'}
                  </a>
                  <span className="mx-1.5">•</span>
                  <a
                    href="https://hariomyadav144.github.io/Fasal-Drishti/account-deletion.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-slate-600 hover:underline"
                  >
                    {lang === 'hi' ? 'खाता हटाना' : 'Delete Account'}
                  </a>
                </div>
              </div>
            </>
          )}

          {mode === 'forgot_phone' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(''); }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div>
                  <h2 className="text-base font-bold text-slate-800">
                    {lang === 'hi' ? 'पासवर्ड पुनर्प्राप्त करें' : 'Forgot Password?'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {lang === 'hi' ? 'अपना पंजीकृत मोबाइल नंबर दर्ज करें' : 'Enter your registered phone number'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSendOtp} className="space-y-4">
                <div>
                  <label htmlFor="forgot-phone" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('auth.mobileNumber', 'Mobile Number')}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Phone className="w-4 h-4" />
                    </div>
                    <input
                      id="forgot-phone"
                      type="tel"
                      required
                      value={forgotPhone}
                      onChange={(e) => setForgotPhone(e.target.value)}
                      placeholder={t('auth.mobilePlaceholder', 'Enter 10-digit mobile number')}
                      className="block w-full pl-10 pr-11 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none transition"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center">
                      <FieldMicButton
                        fieldKey="phone"
                        activeField={activeVoiceField}
                        setActiveField={setActiveVoiceField}
                        onValueParsed={(v) => setForgotPhone(v)}
                        onStatusHint={showFieldHint}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full agri-btn-primary py-3 text-sm font-bold shadow-sm flex items-center justify-center gap-2"
                >
                  <span>{loading ? (lang === 'hi' ? 'OTP भेजा जा रहा है...' : 'Sending OTP...') : (lang === 'hi' ? 'OTP भेजें' : 'Send OTP')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => { setMode('login'); setError(''); }}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800"
                  >
                    {lang === 'hi' ? '← लॉगिन पेज पर वापस जाएं' : '← Back to Login'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {mode === 'forgot_otp' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => { setMode('forgot_phone'); setError(''); }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div>
                  <h2 className="text-base font-bold text-slate-800">
                    {lang === 'hi' ? 'OTP सत्यापन' : 'Enter Verification OTP'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {lang === 'hi' ? `+91 ${forgotPhone} पर भेजा गया कोड दर्ज करें` : `Sent to +91 ${forgotPhone}`}
                  </p>
                </div>
              </div>

              {devOtpHint && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold text-center">
                  Dev Test OTP: <span className="font-mono tracking-widest text-sm">{devOtpHint}</span>
                </div>
              )}

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div>
                  <label htmlFor="otp-input" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {lang === 'hi' ? '6-अंकों का OTP' : '6-Digit OTP'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <input
                      id="otp-input"
                      type="text"
                      maxLength={6}
                      required
                      value={otp}
                      onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="••••••"
                      className="block w-full pl-10 pr-11 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-bold tracking-widest text-center focus:bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none transition"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center">
                      <FieldMicButton
                        fieldKey="otp"
                        activeField={activeVoiceField}
                        setActiveField={setActiveVoiceField}
                        onValueParsed={(v) => setOtp(v)}
                        onStatusHint={showFieldHint}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    {cooldown > 0 ? (
                      lang === 'hi' ? `पुनः भेजें (${cooldown}s)` : `Resend in ${cooldown}s`
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendOtp}
                        className="font-bold text-emerald-700 hover:underline flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === 'hi' ? 'OTP पुनः भेजें' : 'Resend OTP'}</span>
                      </button>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMode('forgot_phone')}
                    className="text-slate-500 hover:underline"
                  >
                    {lang === 'hi' ? 'नंबर बदलें' : 'Change Number'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full agri-btn-primary py-3 text-sm font-bold shadow-sm flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{loading ? (lang === 'hi' ? 'जाँच हो रही है...' : 'Verifying...') : (lang === 'hi' ? 'OTP सत्यापित करें' : 'Verify OTP')}</span>
                </button>
              </form>
            </div>
          )}

          {mode === 'forgot_new_pass' && (
            <div className="space-y-4">
              <div className="mb-2">
                <h2 className="text-base font-bold text-slate-800">
                  {lang === 'hi' ? 'नया पासवर्ड बनाएं' : 'Create New Password'}
                </h2>
                <p className="text-xs text-slate-500">
                  {lang === 'hi' ? 'सुरक्षित एवं याद रखने योग्य पासवर्ड चुनें' : 'Choose a secure password for your account'}
                </p>
              </div>

              <form onSubmit={handleResetPassword} className="space-y-3.5">
                <div>
                  <label htmlFor="new-password" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {lang === 'hi' ? 'नया पासवर्ड' : 'New Password'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      id="new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={lang === 'hi' ? 'न्यूनतम 6 अक्षर' : 'At least 6 characters'}
                      className="block w-full pl-10 pr-20 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none transition"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((s) => !s)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                        title={showNewPassword ? 'Hide password' : 'Show password'}
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <FieldMicButton
                        fieldKey="password"
                        activeField={activeVoiceField}
                        setActiveField={setActiveVoiceField}
                        onValueParsed={(v) => setNewPassword(v)}
                        onStatusHint={showFieldHint}
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label htmlFor="confirm-new-password" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {lang === 'hi' ? 'पासवर्ड की पुष्टि करें' : 'Confirm Password'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock className="w-4 h-4" />
                    </div>
                    <input
                      id="confirm-new-password"
                      type={showConfirmNewPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={lang === 'hi' ? 'पासवर्ड पुनः दर्ज करें' : 'Re-enter your password'}
                      className="block w-full pl-10 pr-20 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-emerald-600 focus:outline-none transition"
                    />
                    <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowConfirmNewPassword((s) => !s)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                        title={showConfirmNewPassword ? 'Hide password' : 'Show password'}
                      >
                        {showConfirmNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                      <FieldMicButton
                        fieldKey="confirmPassword"
                        activeField={activeVoiceField}
                        setActiveField={setActiveVoiceField}
                        contextValues={{ password: newPassword }}
                        onValueParsed={(v) => setConfirmPassword(v)}
                        onStatusHint={showFieldHint}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full agri-btn-primary py-3 text-sm font-bold shadow-sm flex items-center justify-center gap-2 mt-2"
                >
                  <span>{loading ? (lang === 'hi' ? 'सहेज रहे हैं...' : 'Saving...') : (lang === 'hi' ? 'पासवर्ड बदलें (Reset Password)' : 'Reset Password')}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}

          {mode === 'forgot_success' && (
            <div className="text-center py-4 space-y-4">
              <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-800">
                  {lang === 'hi' ? 'पासवर्ड सफलतापूर्वक बदल गया!' : 'Password Reset Successfully!'}
                </h2>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                  {lang === 'hi'
                    ? 'आपका खाता और सभी खेत डेटा सुरक्षित हैं। अब आप नए पासवर्ड से लॉगिन कर सकते हैं।'
                    : 'Your account and all farm records are intact. You can now login with your new password.'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setSuccessMessage(lang === 'hi' ? 'कृपया नए पासवर्ड से लॉगिन करें।' : 'Please login with your new password.');
                }}
                className="w-full agri-btn-primary py-3 text-sm font-bold shadow-sm flex items-center justify-center gap-2"
              >
                <span>{lang === 'hi' ? 'लॉगिन करें' : 'Login Now'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {mode === 'login' && (
        <VoiceFormChatbot
          mode="login"
          values={{ phone, password }}
          onFillField={(fieldKey, value) => {
            if (fieldKey === 'phone') setPhone(value);
            if (fieldKey === 'password') setPassword(value);
          }}
          onSubmitForm={handleSubmit}
          onSwitchMode={(target) => {
            if (target === 'register' && onNavigateRegister) onNavigateRegister();
          }}
          isOpenExternal={botOpen}
          onToggleOpen={setBotOpen}
        />
      )}
    </div>
  );
}
