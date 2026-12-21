import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bot,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  X,
  CheckCircle2,
  SkipForward,
  RotateCcw,
  Sparkles,
  ArrowRight,
  ChevronLeft,
} from 'lucide-react';
import { useSwar } from '../context/SwarContext';
import { useLanguage } from '../context/LanguageContext';
import {
  parseSpokenName,
  parseSpokenPhone,
  parseSpokenEmail,
  parseSpokenPassword,
  detectVoiceCommand,
  spokenWordsToDigits,
} from '../utils/voiceFieldParser';

/**
 * Parses a single spoken/typed input according to field type.
 */
export function parseFieldInput(fieldKey, rawText, contextValues = {}) {
  const cleanRaw = String(rawText || '').trim();
  if (!cleanRaw) return { valid: false, value: '', errorHi: 'कुछ समझ नहीं आया, कृपया दोबारा बोलें।', errorEn: 'Could not hear clearly, please try again.' };

  if (fieldKey === 'otp') {
    const otpDigits = spokenWordsToDigits(cleanRaw).slice(0, 6);
    if (otpDigits.length < 4) {
      return {
        valid: false,
        value: otpDigits,
        errorHi: 'कृपया 6-अंकों का OTP साफ बोलें।',
        errorEn: 'Please speak the 6-digit OTP clearly.',
      };
    }
    return { valid: true, value: otpDigits };
  }

  if (fieldKey === 'name') {
    const value = parseSpokenName(cleanRaw);
    if (!value || value.length < 2) {
      return { valid: false, value: '', errorHi: 'कृपया अपना पूरा नाम साफ बोलें।', errorEn: 'Please say your full name clearly.' };
    }
    return { valid: true, value };
  }

  if (fieldKey === 'phone') {
    const { value, isValid } = parseSpokenPhone(cleanRaw);
    if (!isValid) {
      return {
        valid: false,
        value,
        partial: value,
        errorHi: value
          ? `अभी ${value.length} अंक (${value}) मिले हैं। कृपया पूरा 10-अंकों का मोबाइल नंबर बोलें।`
          : 'कृपया अपना 10-अंकों का मोबाइल नंबर बोलें।',
        errorEn: value
          ? `Got ${value.length} digits (${value}). Please speak your full 10-digit mobile number.`
          : 'Please say your 10-digit mobile number.',
      };
    }
    return { valid: true, value };
  }

  if (fieldKey === 'email') {
    const parsed = parseSpokenEmail(cleanRaw);
    if (parsed.skip) {
      return { valid: true, skip: true, value: '' };
    }
    if (!parsed.isValid) {
      return {
        valid: false,
        value: parsed.value,
        errorHi: 'सही ईमेल समझ नहीं आया (जैसे: ram at gmail dot com), या "छोड़ दो" बोलें।',
        errorEn: 'Could not parse email (e.g. ram at gmail dot com), or say "skip".',
      };
    }
    return { valid: true, value: parsed.value };
  }

  if (fieldKey === 'password') {
    const parsed = parseSpokenPassword(cleanRaw);
    if (!parsed.isValid) {
      return {
        valid: false,
        value: parsed.value,
        errorHi: 'पासवर्ड कम से कम 6 अक्षर या अंकों का होना चाहिए। कृपया दोबारा बोलें।',
        errorEn: 'Password must be at least 6 characters/digits. Please say it again.',
      };
    }
    return { valid: true, value: parsed.value };
  }

  if (fieldKey === 'confirmPassword') {
    const lower = cleanRaw.toLowerCase();
    if (
      lower === 'same' ||
      lower === 'yes' ||
      lower === 'हाँ' ||
      lower === 'हां' ||
      lower === 'वही' ||
      lower.includes('wahi') ||
      lower.includes('same')
    ) {
      if (contextValues.password && contextValues.password.length >= 6) {
        return { valid: true, value: contextValues.password };
      }
    }
    const parsed = parseSpokenPassword(cleanRaw);
    if (contextValues.password && parsed.value !== contextValues.password) {
      return {
        valid: false,
        value: parsed.value,
        errorHi: 'दोनों पासवर्ड मेल नहीं खाए। वही पासवर्ड बोलें या "वही" कहें।',
        errorEn: 'Passwords did not match. Repeat your password or say "same".',
      };
    }
    if (!parsed.isValid) {
      return {
        valid: false,
        value: parsed.value,
        errorHi: 'पासवर्ड कम से कम 6 अक्षर/अंक का होना चाहिए।',
        errorEn: 'Password must be at least 6 characters/digits.',
      };
    }
    return { valid: true, value: parsed.value };
  }

  return { valid: true, value: cleanRaw };
}

/**
 * Per-field inline Mic Button — lets farmers tap directly inside any blank and speak!
 */
export function FieldMicButton({
  fieldKey,
  onValueParsed,
  activeField,
  setActiveField,
  contextValues = {},
  onStatusHint,
}) {
  const {
    isListening,
    transcript,
    speechResultId,
    startListening,
    stopListening,
    speakText,
  } = useSwar();
  const { lang } = useLanguage();
  const lastHandledSeq = useRef(speechResultId);
  const isThisFieldActive = activeField === fieldKey;

  useEffect(() => {
    if (!isThisFieldActive) return;
    if (speechResultId === lastHandledSeq.current) return;
    lastHandledSeq.current = speechResultId;

    const spoken = (transcript || '').trim();
    setActiveField(null);
    if (!spoken) return;

    const result = parseFieldInput(fieldKey, spoken, contextValues);
    if (result.valid) {
      onValueParsed(result.skip ? '' : result.value);
      if (onStatusHint) {
        onStatusHint(
          result.skip
            ? (lang === 'hi' ? 'ईमेल छोड़ा गया' : 'Email skipped')
            : (lang === 'hi' ? 'बोलकर भरा गया ✓' : 'Filled by voice ✓')
        );
      }
    } else if (onStatusHint) {
      const msg = lang === 'hi' ? result.errorHi : result.errorEn;
      onStatusHint(msg, true);
      speakText(msg);
    }
  }, [speechResultId, isThisFieldActive, transcript, fieldKey, contextValues, onValueParsed, onStatusHint, setActiveField, lang, speakText]);

  const handleClick = () => {
    if (isThisFieldActive && isListening) {
      stopListening();
      setActiveField(null);
      return;
    }
    lastHandledSeq.current = speechResultId;
    setActiveField(fieldKey);
    startListening();
  };

  const listeningNow = isThisFieldActive && isListening;

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={lang === 'hi' ? 'बोलकर भरें' : 'Speak to fill'}
      title={lang === 'hi' ? 'बोलकर यह बॉक्स भरें' : 'Speak to fill this field'}
      className={`p-1.5 rounded-lg transition flex items-center justify-center ${
        listeningNow
          ? 'bg-red-500 text-white animate-pulse ring-2 ring-red-200'
          : 'text-emerald-700 hover:bg-emerald-100/80 bg-emerald-50/70'
      }`}
    >
      {listeningNow ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
    </button>
  );
}

/**
 * Guided AI Voice Form Chatbot for Farmers (Login & Registration)
 * Walks non-typing farmers step-by-step via Hindi/English voice prompts and fills blanks live.
 */
export default function VoiceFormChatbot({
  mode = 'login', // 'login' | 'register'
  values = {},
  onFillField,
  onSubmitForm,
  onSwitchMode,
  isOpenExternal,
  onToggleOpen,
}) {
  const {
    isListening,
    isSpeaking,
    transcript,
    speechResultId,
    errorMessage: micError,
    isSpeechSupported,
    startListening,
    stopListening,
    speakText,
    stopSpeaking,
  } = useSwar();
  const { lang } = useLanguage();

  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = typeof isOpenExternal === 'boolean' ? isOpenExternal : internalOpen;
  const setOpen = useCallback(
    (next) => {
      if (typeof onToggleOpen === 'function') onToggleOpen(next);
      else setInternalOpen(next);
    },
    [onToggleOpen]
  );

  const steps =
    mode === 'register'
      ? [
          {
            key: 'name',
            labelHi: 'पूरा नाम',
            labelEn: 'Full Name',
            optional: false,
            promptHi: 'नमस्ते किसान भाई! आपका पूरा नाम क्या है? माइक दबाकर बोलें।',
            promptEn: 'Hello! Please tap the mic and say your full name.',
          },
          {
            key: 'phone',
            labelHi: 'मोबाइल नंबर',
            labelEn: 'Mobile Number',
            optional: false,
            promptHi: 'अब अपना 10-अंकों का मोबाइल नंबर बोलें।',
            promptEn: 'Now please speak your 10-digit mobile number.',
          },
          {
            key: 'email',
            labelHi: 'Gmail / ईमेल (वैकल्पिक)',
            labelEn: 'Gmail / Email (Optional)',
            optional: true,
            promptHi: 'अगर आपकी Gmail आईडी है तो बोलें, वरना "छोड़ दो" बोलें या Skip दबाएँ।',
            promptEn: 'If you have a Gmail ID, speak it now — or say "skip" to continue.',
          },
          {
            key: 'password',
            labelHi: 'पासवर्ड',
            labelEn: 'Password',
            optional: false,
            promptHi: 'अब अपना पासवर्ड बोलें (कम से कम 6 अंक या अक्षर, जैसे 1 2 3 4 5 6)।',
            promptEn: 'Now say your password (at least 6 digits or characters).',
          },
          {
            key: 'confirmPassword',
            labelHi: 'पासवर्ड की पुष्टि',
            labelEn: 'Confirm Password',
            optional: false,
            promptHi: 'पासवर्ड पक्का करने के लिए दोबारा वही बोलें या "वही" दबाएँ।',
            promptEn: 'Say your password once more to confirm, or tap "Same Password".',
          },
        ]
      : [
          {
            key: 'phone',
            labelHi: 'मोबाइल नंबर',
            labelEn: 'Mobile Number',
            optional: false,
            promptHi: 'नमस्ते! लॉग इन करने के लिए अपना 10-अंकों का मोबाइल नंबर बोलें। (नया खाता बनाना है तो "रजिस्टर" बोलें)',
            promptEn: 'Hello! Speak your 10-digit mobile number to log in, or say "register" for a new account.',
          },
          {
            key: 'password',
            labelHi: 'पासवर्ड',
            labelEn: 'Password',
            optional: false,
            promptHi: 'अब अपना पासवर्ड बोलें।',
            promptEn: 'Now please speak your password.',
          },
        ];

  const [stepIdx, setStepIdx] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [typedInput, setTypedInput] = useState('');
  const [chatHistory, setChatHistory] = useState([]);
  const [botListening, setBotListening] = useState(false);

  const lastSeqRef = useRef(speechResultId);
  const messagesEndRef = useRef(null);
  const prevModeRef = useRef(mode);

  const currentStep = steps[Math.min(stepIdx, steps.length - 1)];
  const allCompleted = stepIdx >= steps.length;

  const say = useCallback(
    (text) => {
      if (voiceEnabled && text) {
        speakText(text);
      }
    },
    [voiceEnabled, speakText]
  );

  // Initialize / reset conversation when bot opens or switches login <-> register
  useEffect(() => {
    if (prevModeRef.current !== mode) {
      prevModeRef.current = mode;
      setStepIdx(0);
      setChatHistory([]);
    }
  }, [mode]);

  useEffect(() => {
    if (isOpen && chatHistory.length === 0) {
      const firstPrompt = lang === 'hi' ? steps[0].promptHi : steps[0].promptEn;
      setChatHistory([{ sender: 'bot', text: firstPrompt }]);
      say(firstPrompt);
    }
    if (!isOpen) {
      stopSpeaking();
      if (botListening) {
        stopListening();
        setBotListening(false);
      }
    }
  }, [isOpen]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, transcript]);

  const appendMessages = useCallback((...items) => {
    setChatHistory((prev) => [...prev, ...items]);
  }, []);

  const advanceToStep = useCallback(
    (nextIdx, confirmMsg) => {
      if (nextIdx >= steps.length) {
        const doneMsg =
          mode === 'register'
            ? (lang === 'hi'
                ? 'बहुत बढ़िया! सभी जानकारी भर गई है। अब नीचे "खाता बनाएं" बटन दबाएँ या "सबमिट" बोलें।'
                : 'Great! All details are filled in. Tap "Create Account" below or say "submit".')
            : (lang === 'hi'
                ? 'सभी जानकारी भर गई है! अब "लॉग इन करें" दबाएँ या "लॉगिन" बोलें।'
                : 'All details filled! Tap "Login Now" below or say "login".');
        setStepIdx(steps.length);
        appendMessages({ sender: 'bot', text: `${confirmMsg}\n${doneMsg}` });
        say(doneMsg);
        return;
      }

      setStepIdx(nextIdx);
      const nextPrompt = lang === 'hi' ? steps[nextIdx].promptHi : steps[nextIdx].promptEn;
      appendMessages({ sender: 'bot', text: `${confirmMsg}\n${nextPrompt}` });
      say(nextPrompt);
    },
    [steps, mode, lang, appendMessages, say]
  );

  const handleUtterance = useCallback(
    (rawText) => {
      const input = String(rawText || '').trim();
      if (!input) return;

      const userDisplay =
        !allCompleted && (currentStep?.key === 'password' || currentStep?.key === 'confirmPassword')
          ? '•••••• (बोला गया पासवर्ड)'
          : input;

      appendMessages({ sender: 'user', text: userDisplay });

      const cmd = detectVoiceCommand(input);

      if (cmd === 'switch_register' && mode === 'login' && onSwitchMode) {
        const msg = lang === 'hi' ? 'जी, नया खाता पंजीकरण पेज खोल रहे हैं...' : 'Opening new farmer registration...';
        appendMessages({ sender: 'bot', text: msg });
        say(msg);
        onSwitchMode('register');
        return;
      }
      if (cmd === 'switch_login' && mode === 'register' && onSwitchMode) {
        const msg = lang === 'hi' ? 'जी, लॉग इन पेज खोल रहे हैं...' : 'Switching to login page...';
        appendMessages({ sender: 'bot', text: msg });
        say(msg);
        onSwitchMode('login');
        return;
      }
      if (cmd === 'back') {
        const target = Math.max(0, stepIdx - 1);
        const prompt = lang === 'hi' ? steps[target].promptHi : steps[target].promptEn;
        setStepIdx(target);
        appendMessages({ sender: 'bot', text: prompt });
        say(prompt);
        return;
      }
      if (cmd === 'clear' && !allCompleted) {
        onFillField(currentStep.key, '');
        const msg =
          lang === 'hi'
            ? `${currentStep.labelHi} साफ कर दिया गया है। कृपया दोबारा बोलें।`
            : `${currentStep.labelEn} cleared. Please speak again.`;
        appendMessages({ sender: 'bot', text: msg });
        say(msg);
        return;
      }
      if (cmd === 'submit' && (allCompleted || (values.phone && values.password))) {
        const msg = lang === 'hi' ? 'अभी फॉर्म सबमिट कर रहे हैं...' : 'Submitting form now...';
        appendMessages({ sender: 'bot', text: msg });
        say(msg);
        if (onSubmitForm) onSubmitForm();
        return;
      }

      if (allCompleted) {
        const reminder =
          lang === 'hi'
            ? 'सब जानकारी भर चुकी है। शुरू करने के लिए "सबमिट" बोलें या नीचे हरा बटन दबाएँ।'
            : 'All details are already filled. Say "submit" or tap the green button below.';
        appendMessages({ sender: 'bot', text: reminder });
        say(reminder);
        return;
      }

      const parsed = parseFieldInput(currentStep.key, input, values);

      if (!parsed.valid) {
        if (parsed.partial && currentStep.key === 'phone') {
          onFillField('phone', parsed.partial);
        }
        const errText = lang === 'hi' ? parsed.errorHi : parsed.errorEn;
        appendMessages({ sender: 'bot', text: errText, isError: true });
        say(errText);
        return;
      }

      if (parsed.skip && currentStep.optional) {
        onFillField(currentStep.key, '');
        const skipConfirm = lang === 'hi' ? 'ठीक है, ईमेल छोड़ दिया गया।' : 'Okay, email skipped.';
        advanceToStep(stepIdx + 1, skipConfirm);
        return;
      }

      onFillField(currentStep.key, parsed.value);

      const shownValue =
        currentStep.key === 'password' || currentStep.key === 'confirmPassword'
          ? '******'
          : parsed.value;
      const confirmMsg =
        lang === 'hi'
          ? `✅ ${currentStep.labelHi} भर गया: ${shownValue}`
          : `✅ ${currentStep.labelEn} filled: ${shownValue}`;

      advanceToStep(stepIdx + 1, confirmMsg);
    },
    [
      allCompleted,
      currentStep,
      mode,
      onSwitchMode,
      stepIdx,
      steps,
      values,
      onFillField,
      onSubmitForm,
      lang,
      appendMessages,
      say,
      advanceToStep,
    ]
  );

  // Capture final speech when VoiceBot triggered recognition
  useEffect(() => {
    if (!botListening) return;
    if (speechResultId === lastSeqRef.current) return;
    lastSeqRef.current = speechResultId;
    setBotListening(false);
    if (transcript && transcript.trim()) {
      handleUtterance(transcript.trim());
    }
  }, [speechResultId, botListening, transcript, handleUtterance]);

  const toggleBotMic = () => {
    if (botListening && isListening) {
      stopListening();
      setBotListening(false);
      return;
    }
    lastSeqRef.current = speechResultId;
    setBotListening(true);
    startListening();
  };

  const handleTypedSubmit = (e) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    const text = typedInput.trim();
    setTypedInput('');
    handleUtterance(text);
  };

  const handleRestart = () => {
    setStepIdx(0);
    const firstPrompt = lang === 'hi' ? steps[0].promptHi : steps[0].promptEn;
    setChatHistory([{ sender: 'bot', text: firstPrompt }]);
    say(firstPrompt);
  };

  return (
    <>
      {/* Floating AI Voice Assistant Button */}
      <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
        {!isOpen && (
          <button
            type="button"
            id="voice-bot-fab"
            onClick={() => setOpen(true)}
            className="flex items-center gap-2.5 pl-3.5 pr-4 py-3 rounded-full bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-600 text-white shadow-xl hover:shadow-emerald-800/30 hover:scale-105 active:scale-95 transition-all border border-emerald-400/40"
          >
            <div className="relative flex items-center justify-center w-8 h-8 rounded-full bg-white/20">
              <Mic className="w-4 h-4 animate-pulse" />
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-amber-300 rounded-full ring-2 ring-emerald-700" />
            </div>
            <div className="text-left leading-tight">
              <span className="block text-xs font-extrabold">
                {lang === 'hi' ? 'बोलकर फॉर्म भरें' : 'Voice AI Fill'}
              </span>
              <span className="block text-[10px] text-emerald-100">
                {lang === 'hi' ? 'AI सहायक से बोलें' : 'Speak instead of typing'}
              </span>
            </div>
          </button>
        )}
      </div>

      {/* Interactive Voice Chatbot Drawer */}
      {isOpen && (
        <div
          id="voice-form-chatbot-panel"
          className="fixed bottom-3 right-3 left-3 sm:left-auto sm:bottom-5 sm:right-5 sm:w-[390px] z-50 bg-white rounded-3xl shadow-2xl border border-emerald-200 overflow-hidden flex flex-col max-h-[82vh]"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-[#12381F] to-emerald-800 text-white flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/15 border border-emerald-300/30 flex items-center justify-center">
                <Bot className="w-5 h-5 text-emerald-200" />
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="text-sm font-extrabold">
                    {lang === 'hi' ? 'फ़सल दृष्टि बोलकर-सहायक' : 'Fasal Drishti Voice Bot'}
                  </h3>
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                </div>
                <p className="text-[10px] text-emerald-200">
                  {lang === 'hi' ? 'बोलिए — हर बॉक्स अपने आप भरेगा' : 'Speak naturally — blanks fill live'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (isSpeaking) stopSpeaking();
                  setVoiceEnabled((v) => !v);
                }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100 transition"
                title={voiceEnabled ? 'Mute Bot Voice' : 'Unmute Bot Voice'}
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-amber-300" />}
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100 transition"
                title={lang === 'hi' ? 'शुरू से भरें' : 'Restart'}
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                id="voice-bot-close-btn"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-emerald-100 transition"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Step Progress Strip */}
          <div className="px-3 py-2 bg-emerald-50/80 border-b border-emerald-100 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {steps.map((st, idx) => {
              const isFilled = Boolean(values[st.key] && String(values[st.key]).trim());
              const isCurrent = !allCompleted && idx === stepIdx;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => {
                    setStepIdx(idx);
                    const p = lang === 'hi' ? st.promptHi : st.promptEn;
                    appendMessages({ sender: 'bot', text: p });
                    say(p);
                  }}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1 transition border ${
                    isCurrent
                      ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                      : isFilled
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
                  }`}
                >
                  {isFilled && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                  <span>{lang === 'hi' ? st.labelHi : st.labelEn}</span>
                </button>
              );
            })}
          </div>

          {/* Conversation Messages */}
          <div className="flex-1 p-3.5 space-y-2.5 overflow-y-auto bg-slate-50/70 min-h-[175px] max-h-[260px] text-xs">
            {chatHistory.map((m, idx) => (
              <div key={idx} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl whitespace-pre-line leading-relaxed shadow-2xs ${
                    m.sender === 'user'
                      ? 'bg-emerald-700 text-white rounded-br-sm font-semibold'
                      : m.isError
                        ? 'bg-amber-50 border border-amber-200 text-amber-900 rounded-bl-sm font-medium'
                        : 'bg-white border border-slate-200 text-slate-800 rounded-bl-sm font-medium'
                  }`}
                >
                  {m.text}
                </div>
              </div>
            ))}

            {botListening && isListening && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                <span className="font-semibold">
                  {transcript
                    ? `"${transcript}"`
                    : (lang === 'hi' ? 'सुन रहा हूँ... साफ बोलें' : 'Listening... speak clearly')}
                </span>
              </div>
            )}

            {micError && (
              <div className="p-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[11px] font-medium">
                {micError}
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Guided Quick Action Chips */}
          <div className="px-3 py-2 bg-white border-t border-slate-100 flex items-center gap-1.5 flex-wrap">
            {mode === 'login' && onSwitchMode && (
              <button
                type="button"
                id="voice-bot-switch-register-btn"
                onClick={() => onSwitchMode('register')}
                className="px-2.5 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
              >
                📝 {lang === 'hi' ? 'नया खाता भरें (नाम व Gmail)' : 'New Account (Name & Gmail)'}
              </button>
            )}

            {stepIdx > 0 && !allCompleted && (
              <button
                type="button"
                onClick={() => handleUtterance('back')}
                className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1"
              >
                <ChevronLeft className="w-3 h-3" />
                <span>{lang === 'hi' ? 'पीछे' : 'Back'}</span>
              </button>
            )}

            {!allCompleted && currentStep?.optional && (
              <button
                type="button"
                id="voice-bot-skip-btn"
                onClick={() => handleUtterance('skip')}
                className="px-3 py-1 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold flex items-center gap-1"
              >
                <SkipForward className="w-3 h-3" />
                <span>{lang === 'hi' ? 'छोड़ें (Optional Skip)' : 'Skip Optional'}</span>
              </button>
            )}

            {!allCompleted && currentStep?.key === 'confirmPassword' && values.password && (
              <button
                type="button"
                onClick={() => handleUtterance('same')}
                className="px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold"
              >
                ✅ {lang === 'hi' ? 'वही पासवर्ड रखें' : 'Use Same Password'}
              </button>
            )}

            {allCompleted && onSubmitForm && (
              <button
                type="button"
                id="voice-bot-submit-btn"
                onClick={onSubmitForm}
                className="w-full py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
              >
                <span>
                  {mode === 'register'
                    ? (lang === 'hi' ? 'खाता बनाएं व आगे बढ़ें' : 'Create Account Now')
                    : (lang === 'hi' ? 'लॉग इन करें' : 'Login Now')}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Primary Voice Control + Optional Fallback Input */}
          <div className="p-3 bg-slate-50 border-t border-slate-200 space-y-2">
            <button
              type="button"
              id="voice-bot-mic-btn"
              onClick={toggleBotMic}
              className={`w-full py-2.5 px-4 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 shadow-sm transition ${
                botListening && isListening
                  ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
                  : 'bg-emerald-700 hover:bg-emerald-800 text-white'
              }`}
            >
              {botListening && isListening ? (
                <>
                  <MicOff className="w-4 h-4" />
                  <span>{lang === 'hi' ? 'रुकें (सुन रहा है...)' : 'Stop Listening'}</span>
                </>
              ) : (
                <>
                  <Mic className="w-4 h-4" />
                  <span>
                    {isSpeechSupported
                      ? (lang === 'hi' ? 'माइक दबाकर बोलें' : 'Tap Mic & Speak')
                      : (lang === 'hi' ? 'माइक इस ब्राउज़र में उपलब्ध नहीं' : 'Mic unavailable — type below')}
                  </span>
                </>
              )}
            </button>

            <form onSubmit={handleTypedSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder={
                  lang === 'hi'
                    ? 'या यहाँ लिखकर भेजें (जैसे: मेरा नाम राम है)...'
                    : 'Or type response here...'
                }
                className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <button
                type="submit"
                className="p-2 rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 transition"
                title="Send"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
