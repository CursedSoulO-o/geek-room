/**
 * Moderation lexicon. Terms are matched on *normalised whole tokens* (with
 * optional inflection suffixes), never raw substrings, so academic words such
 * as "Scunthorpe", "assessment", "class", "analysis" or "kill a process" never trip.
 *
 * `stem: true` also matches inflections (fucking, fucker, bitches ...).
 * Includes common English and Hindi/Hinglish abuse relevant to a campus community. (Ported from Quadra's moderation lexicon.)
 */

const TERMS = [
  // profanity
  { t: "fuck", c: "profanity", stem: true },
  { t: "fck", c: "profanity", stem: true },
  { t: "fuk", c: "profanity", stem: true },
  { t: "motherfucker", c: "profanity", stem: true },
  { t: "shit", c: "profanity", stem: true },
  { t: "bullshit", c: "profanity" },
  { t: "bitch", c: "profanity", stem: true },
  { t: "bastard", c: "profanity", stem: true },
  { t: "asshole", c: "profanity", stem: true },
  { t: "dickhead", c: "profanity", stem: true },
  { t: "wtf", c: "profanity" },
  { t: "stfu", c: "profanity" },
  { t: "crap", c: "profanity", strictOnly: true },
  { t: "damn", c: "profanity", strictOnly: true },
  { t: "piss", c: "profanity", stem: true, strictOnly: true },
  // Hindi / Hinglish
  { t: "chutiya", c: "profanity", stem: true },
  { t: "chutiye", c: "profanity" },
  { t: "madarchod", c: "profanity", stem: true },
  { t: "bhenchod", c: "profanity", stem: true },
  { t: "behenchod", c: "profanity", stem: true },
  { t: "bc", c: "profanity", strictOnly: true },
  { t: "mc", c: "profanity", strictOnly: true },
  { t: "gandu", c: "profanity" },
  { t: "harami", c: "profanity" },
  { t: "kamina", c: "profanity", strictOnly: true },
  { t: "bhosdike", c: "profanity" },
  { t: "lodu", c: "profanity" },
  { t: "randi", c: "sexual" },
  // harassment (insults — strict mode; directed insults are caught by phrase rules below)
  { t: "idiot", c: "harassment", strictOnly: true },
  { t: "moron", c: "harassment", strictOnly: true },
  { t: "retard", c: "hate", stem: true },
  { t: "slut", c: "sexual", stem: true },
  { t: "whore", c: "sexual", stem: true },
  { t: "porn", c: "sexual", stem: true },
  { t: "nude", c: "sexual", stem: true, strictOnly: true },
  // hate
  { t: "faggot", c: "hate", stem: true },
  { t: "nigger", c: "hate", stem: true },
  { t: "nigga", c: "hate", stem: true },
  { t: "chamar", c: "hate" },
  { t: "bhangi", c: "hate" },
];

/** Phrase-level rules evaluated on normalised text. */
const PHRASES = [
  { re: /\b(i ?will|ill|gonna|going to|i ?ll)\s+(kill|murder|stab|shoot|hurt|beat)\s+(you|u|him|her|them|my teacher|the teacher|sir|maam)\b/, c: "threat" },
  { re: /\b(kill|murder)\s+(yourself|urself|your ?self)\b/, c: "threat" },
  { re: /\bkys\b/, c: "threat" },
  { re: /\b(you|u|ur|you re|youre|your)\s+(are\s+)?(an?\s+)?(stupid|idiot|dumb|useless|moron|loser)\b/, c: "harassment" },
  { re: /\b(shut up)\b/, c: "harassment" },
];

const LEET = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "8": "b",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "i",
  "*": "",
};

const SUFFIXES = ["", "s", "es", "ed", "er", "ers", "ing", "in", "ings", "y", "ies", "head", "heads"];

module.exports = { TERMS, PHRASES, LEET, SUFFIXES };
