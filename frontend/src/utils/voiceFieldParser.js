/**
 * Fasal Drishti - Spoken Voice-to-Form Field Parser
 * Converts natural Hindi / Hinglish / English speech into clean form values
 * for farmers who prefer speaking instead of typing.
 */

const DEVANAGARI_DIGITS = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

const DIGIT_WORDS = {
  // Hindi & Hinglish
  'शून्य': '0', 'सिफर': '0', 'जीरो': '0', 'ज़ीरो': '0', 'zero': '0', 'oh': '0', 'o': '0',
  'एक': '1', 'ek': '1', 'one': '1', 'वन': '1',
  'दो': '2', 'do': '2', 'two': '2', 'टू': '2', 'too': '2',
  'तीन': '3', 'teen': '3', 'three': '3', 'थ्री': '3',
  'चार': '4', 'char': '4', 'chaar': '4', 'four': '4', 'फोर': '4',
  'पांच': '5', 'पाँच': '5', 'panch': '5', 'paanch': '5', 'five': '5', 'फाइव': '5',
  'छह': '6', 'छः': '6', 'छे': '6', 'chhah': '6', 'chhe': '6', 'six': '6', 'सिक्स': '6',
  'सात': '7', 'saat': '7', 'seven': '7', 'सेवन': '7',
  'आठ': '8', 'aath': '8', 'eight': '8', 'एट': '8',
  'नौ': '9', 'nau': '9', 'nine': '9', 'नाइन': '9',
};

const SKIP_PHRASES = [
  'skip', 'skip karo', 'next', 'none', 'no email', 'leave empty', 'chhod do', 'chhodo',
  'nahi', 'nahi hai', 'nhi', 'aage badho',
  'छोड़ो', 'छोड़ दो', 'छोड़िए', 'स्किप', 'नहीं', 'नहीं है', 'खाली छोड़ो', 'खाली रखो', 'आगे बढ़ो', 'आगे',
];

const BACK_PHRASES = [
  'back', 'previous', 'go back', 'pichhe', 'peeche', 'wapas',
  'पीछे', 'वापस', 'पिछला', 'पीछे जाओ',
];

const CLEAR_PHRASES = [
  'clear', 'reset', 'erase', 'delete', 'saaf karo', 'hatao', 'mitao',
  'साफ करो', 'हटाओ', 'मिटाओ', 'दोबारा',
];

const SUBMIT_PHRASES = [
  'submit', 'login', 'sign in', 'create account', 'register now', 'done', 'finish',
  'लॉगिन', 'लॉग इन', 'लॉगिन करो', 'खाता बनाओ', 'खाता बनाएं', 'सबमिट', 'जमा करो', 'हो गया', 'पूरा हो गया',
];

function replaceDevanagariDigits(str = '') {
  return String(str).replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
}

function normalizeToken(token = '') {
  return token.toLowerCase().replace(/[.,!?।|'"()\-_:;]/g, '').trim();
}

/**
 * Converts spoken digit sequences (with double/triple support) into raw digits.
 */
export function spokenWordsToDigits(text = '') {
  const prepped = replaceDevanagariDigits(String(text)).trim();
  if (!prepped) return '';

  const tokens = prepped.split(/\s+/);
  let out = '';
  let repeat = 1;

  for (const rawTok of tokens) {
    const clean = normalizeToken(rawTok);
    if (!clean) continue;

    if (clean === 'double' || clean === 'डबल') {
      repeat = 2;
      continue;
    }
    if (clean === 'triple' || clean === 'ट्रिपल') {
      repeat = 3;
      continue;
    }

    if (/^\d+$/.test(clean)) {
      if (repeat > 1 && clean.length === 1) {
        out += clean.repeat(repeat);
      } else {
        out += clean;
      }
      repeat = 1;
      continue;
    }

    if (DIGIT_WORDS[clean] !== undefined) {
      out += DIGIT_WORDS[clean].repeat(repeat);
      repeat = 1;
      continue;
    }

    // Embedded digits inside mixed token (e.g. "+91-98765")
    const digitsOnly = rawTok.replace(/\D/g, '');
    if (digitsOnly) {
      out += digitsOnly;
      repeat = 1;
    }
  }

  return out;
}

/**
 * Detects high-level navigation / control commands from user speech.
 */
export function detectVoiceCommand(text = '') {
  const norm = String(text || '').toLowerCase().replace(/[।.,!?]/g, '').trim();
  if (!norm) return null;

  if (SKIP_PHRASES.some((p) => norm === p || norm.includes(p))) return 'skip';
  if (BACK_PHRASES.some((p) => norm === p || norm.includes(p))) return 'back';
  if (CLEAR_PHRASES.some((p) => norm === p || norm.includes(p))) return 'clear';
  if (SUBMIT_PHRASES.some((p) => norm === p || norm.includes(p))) return 'submit';

  if (norm.includes('register') || norm.includes('नया खाता') || norm.includes('पंजीकरण')) {
    return 'switch_register';
  }
  if (norm.includes('login page') || norm.includes('लॉगिन पेज')) {
    return 'switch_login';
  }
  return null;
}

/**
 * Parses spoken farmer full name.
 */
export function parseSpokenName(text = '') {
  let cleaned = String(text || '').trim();
  if (!cleaned) return '';

  const prefixes = [
    /^(mera naam|mera name|my name is|name is|i am|this is|naam)\s+/i,
    /^(मेरा नाम|नाम|मैं)\s+/,
  ];
  prefixes.forEach((rx) => {
    cleaned = cleaned.replace(rx, '');
  });

  cleaned = cleaned
    .replace(/\s+(hai|hoon|hu|ji|हूँ|हूं|है|जी)[।.!?]*$/i, '')
    .replace(/[।.,!?]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Capitalize Latin words gently without disturbing Devanagari
  if (/^[a-zA-Z\s]+$/.test(cleaned)) {
    cleaned = cleaned
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
  }

  return cleaned;
}

/**
 * Parses spoken Indian mobile number into strict 10-digit value.
 */
export function parseSpokenPhone(text = '') {
  const digits = spokenWordsToDigits(text);
  // Handle spoken +91 or leading 0
  let normalized = digits;
  if (normalized.length === 12 && normalized.startsWith('91')) {
    normalized = normalized.slice(2);
  } else if (normalized.length === 11 && normalized.startsWith('0')) {
    normalized = normalized.slice(1);
  } else if (normalized.length > 10) {
    normalized = normalized.slice(-10);
  }

  return {
    value: normalized,
    rawDigits: digits,
    isValid: normalized.length === 10,
  };
}

const DEVA_VOWELS = {
  'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri',
};

const DEVA_MATRAS = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', 'ः': 'h',
};

const DEVA_CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'क़': 'q', 'ख़': 'kh',
  'ग़': 'gh', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f',
};

function transliterateDevanagari(str = '') {
  let out = '';
  const chars = Array.from(str);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (DEVA_VOWELS[ch]) {
      out += DEVA_VOWELS[ch];
    } else if (DEVA_CONSONANTS[ch]) {
      out += DEVA_CONSONANTS[ch];
      if (next === '्') {
        i++; // virama suppresses inherent 'a'
      } else if (next && DEVA_MATRAS[next]) {
        out += DEVA_MATRAS[next];
        i++;
      } else if (next && ![' ', '@', '.', '-', '_'].includes(next) && i + 1 < chars.length) {
        out += 'a';
      }
    } else if (DEVA_MATRAS[ch]) {
      out += DEVA_MATRAS[ch];
    } else if (ch !== '्' && ch !== '़') {
      out += ch;
    }
  }
  return out;
}

/**
 * Parses spoken optional Gmail/email address (or skip phrase).
 */
export function parseSpokenEmail(text = '') {
  const raw = String(text || '').trim();
  if (!raw) return { value: '', isValid: false, skip: false };

  const cmd = detectVoiceCommand(raw);
  if (cmd === 'skip') {
    return { value: '', isValid: true, skip: true };
  }

  let expr = replaceDevanagariDigits(raw).toLowerCase();

  // Strip conversational lead-in / trailing words
  expr = expr
    .replace(/^(मेरा ईमेल|मेरा जीमेल|ईमेल|जीमेल|mera email|my email is|email is|gmail is|id is)\s+/i, '')
    .replace(/\s+(है|hai|हूँ)[।.!?]*$/i, '')
    .replace(/[।,!?"']/g, '');

  // Replace spoken @ and . and common domain tokens before transliteration
  expr = expr
    .replace(/\s*(एट द रेट|ऐट द रेट|एट दी रेट|at the rate of|at the rate|attherate)\s*/gi, '@')
    .replace(/\s+(एट|ऐट|at)\s+/gi, '@')
    .replace(/\s*(जी\s*मेल|जीमेल|gmail)\s*/gi, 'gmail')
    .replace(/\s*(याहू|yahoo)\s*/gi, 'yahoo')
    .replace(/\s*(आउटलुक|outlook)\s*/gi, 'outlook')
    .replace(/\s*(हॉटमेल|hotmail)\s*/gi, 'hotmail')
    .replace(/\s*(डॉट|डाट|दॉट|dot)\s*/gi, '.')
    .replace(/\s*(कॉम|कौम|com)(?=\s|$|\.|@)/gi, 'com')
    .replace(/\s*(इन|in)(?=\s|$|\.|@)/gi, 'in')
    .replace(/\s+/g, '');

  if (/[\u0900-\u097F]/.test(expr)) {
    expr = transliterateDevanagari(expr);
  }

  // Auto-add @ before common domain if user said "ram gmail.com"
  if (!expr.includes('@')) {
    expr = expr.replace(/(gmail|yahoo|outlook|hotmail)(\.[a-z]+)?$/i, '@$1$2');
  }
  // Auto-add .com if user ended with "@gmail"
  if (/@(gmail|yahoo|outlook|hotmail)$/i.test(expr)) {
    expr += '.com';
  }

  const isValid = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(expr);
  return {
    value: expr,
    isValid,
    skip: false,
  };
}

/**
 * Parses spoken password cleanly.
 */
export function parseSpokenPassword(text = '') {
  let raw = replaceDevanagariDigits(String(text || '')).trim();
  if (!raw) return { value: '', isValid: false };

  raw = raw
    .replace(/^(मेरा पासवर्ड|पासवर्ड|mera password|my password is|password is)\s+/i, '')
    .replace(/\s+(है|रखो|hai)[।.!?]*$/i, '')
    .replace(/[।,!?]+$/g, '')
    .trim();

  // Check if entire speech is spoken digits (e.g. "एक दो तीन चार पांच छह")
  const tokens = raw.split(/\s+/);
  const allDigitTokens = tokens.every((tok) => {
    const clean = normalizeToken(tok);
    return (
      !clean ||
      clean === 'double' ||
      clean === 'डबल' ||
      clean === 'triple' ||
      clean === 'ट्रिपल' ||
      /^\d+$/.test(clean) ||
      DIGIT_WORDS[clean] !== undefined
    );
  });

  const value = allDigitTokens ? spokenWordsToDigits(raw) : raw.replace(/\s+/g, '');
  return {
    value,
    isValid: value.length >= 6,
  };
}
