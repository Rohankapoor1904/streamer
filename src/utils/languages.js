/**
 * Shared language detection + display helpers.
 *
 * Used by both the Stremio addon stream mapper (utils/addons.js) and the
 * site-scraper pipeline (utils/ExtensionManager.js) so every stream card in
 * the UI shows the same readable language labels.
 *
 * Detection returns short codes ("EN", "HI", "MULTI", ...). Rendering uses
 * LANGUAGE_LABELS so users see full names ("English", "Hindi", "Multi Audio")
 * instead of cryptic two-letter flags.
 */

export const LANGUAGE_DEFS = [
    // code, display name, word-boundary regex over romanised text, native/emoji hints
    { code: 'EN', label: 'English', matches: /\b(english|eng|esubs?)\b/i, extra: /🇬🇧|🇺🇸/ },
    { code: 'HI', label: 'Hindi', matches: /\b(hindi|hin)\b/i, extra: /हिन्दी|🇮🇳/ },
    { code: 'TA', label: 'Tamil', matches: /\b(tamil|tam)\b/i, extra: /தமிழ்/ },
    { code: 'TE', label: 'Telugu', matches: /\b(telugu|tel)\b/i, extra: /తెలుగు/ },
    { code: 'ML', label: 'Malayalam', matches: /\b(malayalam|mal)\b/i, extra: /മലയാളം/ },
    { code: 'KN', label: 'Kannada', matches: /\b(kannada|kan)\b/i, extra: /ಕನ್ನಡ/ },
    { code: 'BN', label: 'Bengali', matches: /\b(bengali|bangla|ben)\b/i, extra: /বাংলা/ },
    { code: 'MR', label: 'Marathi', matches: /\b(marathi|mar)\b/i, extra: /मराठी/ },
    { code: 'PA', label: 'Punjabi', matches: /\b(punjabi|panjabi|pan)\b/i, extra: /ਪੰਜਾਬੀ/ },
    { code: 'GU', label: 'Gujarati', matches: /\b(gujarati|guj)\b/i, extra: /ગુજરાતી/ },
    { code: 'ES', label: 'Spanish', matches: /\b(spanish|esp|español|espanol|latino|castellano)\b/i, extra: /🇪🇸|🇲🇽/ },
    { code: 'FR', label: 'French', matches: /\b(french|fra|fre|vf[fi]?|vostfr)\b/i, extra: /français|🇫🇷/ },
    { code: 'DE', label: 'German', matches: /\b(german|ger|deu)\b/i, extra: /deutsch|🇩🇪/ },
    { code: 'IT', label: 'Italian', matches: /\b(italian|ita)\b/i, extra: /italiano|🇮🇹/ },
    { code: 'PT', label: 'Portuguese', matches: /\b(portuguese|por|dublado)\b/i, extra: /português|🇵🇹|🇧🇷/ },
    { code: 'RU', label: 'Russian', matches: /\b(russian|rus)\b/i, extra: /русский|🇷🇺/ },
    { code: 'JA', label: 'Japanese', matches: /\b(japanese|jpn)\b/i, extra: /日本語|🇯🇵/ },
    { code: 'KO', label: 'Korean', matches: /\b(korean|kor)\b/i, extra: /한국어|🇰🇷/ },
    { code: 'ZH', label: 'Chinese', matches: /\b(chinese|mandarin|cantonese|zho|chi)\b/i, extra: /中文|🇨🇳|🇭🇰|🇹🇼/ },
    { code: 'AR', label: 'Arabic', matches: /\b(arabic|ara)\b/i, extra: /العربية|🇸🇦/ },
    { code: 'TR', label: 'Turkish', matches: /\b(turkish|tur)\b/i, extra: /🇹🇷/ },
    { code: 'PL', label: 'Polish', matches: /\b(polish|pol)\b/i, extra: /🇵🇱/ },
    { code: 'NL', label: 'Dutch', matches: /\b(dutch|nld)\b/i, extra: /🇳🇱/ },
    { code: 'MULTI', label: 'Multi Audio', matches: /\b(?:multi[\s-]+(?:audio|subs?)|multi)\b/i, extra: /🅷🅸|Ⓜ/ },
    { code: 'DUAL', label: 'Dual Audio', matches: /\b(dual[\s-]?audio)\b/i },
];

// Regional-indicator emoji pairs → their ISO country code, then to audio language.
const COUNTRY_TO_LANGUAGE = {
    GB: 'EN', US: 'EN', IN: 'HI', ES: 'ES', MX: 'ES', FR: 'FR', DE: 'DE',
    IT: 'IT', PT: 'PT', BR: 'PT', RU: 'RU', JP: 'JA', KR: 'KO', CN: 'ZH',
    HK: 'ZH', TW: 'ZH', SA: 'AR', TR: 'TR', PL: 'PL', NL: 'NL',
};

const DEFS_BY_CODE = new Map(LANGUAGE_DEFS.map(d => [d.code, d]));

/**
 * Detect languages from free-form text (stream title, description, name).
 * Returns short codes, e.g. ['EN'] or ['HI', 'EN'] — deduped, order stable.
 */
export const detectLanguages = (text) => {
    if (!text || typeof text !== 'string') return [];
    const found = [];

    // 1. Emoji flags win: map 🇮🇳-style pairs directly to languages.
    const flagCodes = [];
    const flagRe = /\p{Regional_Indicator}{2}/gu;
    let m;
    while ((m = flagRe.exec(text)) !== null) {
        const c1 = String.fromCharCode(((m[0].codePointAt(0) || 0x1F1E6) - 0x1F1E6) + 65);
        const c2 = String.fromCharCode(((m[0].codePointAt(2) || 0x1F1E6) - 0x1F1E6) + 65);
        const lang = COUNTRY_TO_LANGUAGE[`${c1}${c2}`];
        if (lang && !flagCodes.includes(lang)) flagCodes.push(lang);
    }
    if (flagCodes.length > 0) return flagCodes;

    // 2. Word-boundary keyword match (release tags, addon metadata).
    for (const def of LANGUAGE_DEFS) {
        if (def.matches.test(text) || (def.extra && def.extra.test(text))) {
            found.push(def.code);
        }
    }
    // Dual audio implies the two audios already matched; nothing extra needed.
    return found;
};

/**
 * Detect languages across several text fields at once
 * (e.g. [title, description, name]) — merges results.
 */
export const detectLanguagesFromFields = (...fields) => {
    const merged = [];
    for (const f of fields) {
        for (const code of detectLanguages(f)) {
            if (!merged.includes(code)) merged.push(code);
        }
    }
    return merged;
};

/** Display label for a language code ('EN' → 'English', 'MULTI' → 'Multi Audio'). */
export const languageLabel = (code) => {
    if (!code) return '';
    return DEFS_BY_CODE.get(String(code).toUpperCase())?.label || String(code);
};

/** Map an array of codes to display labels, preserving order. */
export const languageLabels = (codes) => (Array.isArray(codes) ? codes.map(languageLabel) : []);

/**
 * Settings audio-language ("English", "Hindi", ...) → detection code, so the
 * stream sorter can boost streams that match the user's preferred language.
 */
export const settingsLanguageToCode = (name) => {
    if (!name || typeof name !== 'string') return null;
    const def = LANGUAGE_DEFS.find(d => d.label.toLowerCase() === name.trim().toLowerCase());
    return def ? def.code : null;
};
