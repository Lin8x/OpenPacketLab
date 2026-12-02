// A rough passphrase strength estimate for the backup, export and app-lock password fields.
//
// This isn't cryptography: it only warns people away from weak passphrases. It estimates how many
// guesses an attacker needs, counting the alphabet the passphrase draws from and taking off for
// the usual shortcuts (common passwords, repeats, sequences, keyboard rows, a year or a word with
// a number on the end). Scores follow the familiar 0-4 scale.

export interface Strength {
  /** 0 = very weak ... 4 = strong. */
  score: 0 | 1 | 2 | 3 | 4;
  /** Rough estimate in bits. */
  bits: number;
  label: string;
  /** What to change, when there's something to say. */
  hint: string | null;
}

/** Below this score, the app asks before using the passphrase. */
export const WEAK_BELOW = 3;

const COMMON = new Set(
  (
    "password passw0rd p@ssword p@ssw0rd 123456 1234567 12345678 123456789 1234567890 qwerty qwertyuiop " +
    "abc123 111111 000000 iloveyou admin administrator letmein welcome monkey dragon master sunshine " +
    "princess football baseball shadow superman trustno1 hello login starwars whatever freedom " +
    "openpacketlab packettracer cisco cisco123 router switch network backup secret changeme default"
  ).split(" "),
);
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm", "1234567890", "abcdefghijklmnopqrstuvwxyz"];

function alphabet(s: string): number {
  let n = 0;
  if (/[a-z]/.test(s)) n += 26;
  if (/[A-Z]/.test(s)) n += 26;
  if (/[0-9]/.test(s)) n += 10;
  if (/[^a-zA-Z0-9\s]/.test(s)) n += 33;
  if (/\s/.test(s)) n += 1;
  if (/[^\x00-\x7f]/.test(s)) n += 100;
  return Math.max(n, 1);
}

/** Characters left after collapsing repeats ("aaaa", "abab") and runs ("abcd", "4321", "qwer"). */
function effectiveLength(s: string): number {
  const lower = s.toLowerCase();
  let len = 0;
  for (let i = 0; i < lower.length; i++) {
    const c = lower[i];
    const prev = lower[i - 1];
    if (i > 0 && c === prev) continue; // repeat
    if (i > 1 && c === lower[i - 2] && prev === lower[i - 3]) continue; // "abab"
    if (i > 0 && prev && Math.abs(c.charCodeAt(0) - prev.charCodeAt(0)) === 1) {
      len += 0.25; // sequence
      continue;
    }
    if (i > 0 && ROWS.some((r) => r.includes(prev + c) || r.includes(c + prev))) {
      len += 0.25; // keyboard row
      continue;
    }
    len += 1;
  }
  return len;
}

export function passphraseStrength(pw: string): Strength {
  if (!pw) return { score: 0, bits: 0, label: "", hint: null };
  const core = pw
    .toLowerCase()
    .replace(/[\d\W_]+$/, "") // "summer2026!" -> "summer"
    .replace(/^[\d\W_]+/, "");
  let bits = effectiveLength(pw) * Math.log2(alphabet(pw));
  let hint: string | null = null;
  if (COMMON.has(pw.toLowerCase()) || COMMON.has(core)) {
    bits = Math.min(bits, 10);
    hint = "This is one of the first passwords attackers try.";
  } else if (/^[a-z]+$/i.test(core) && core.length >= 3 && core.length < 9 && core.length >= pw.length - 5) {
    bits = Math.min(bits, 28); // one short word with a number or symbol stuck on
    hint = "A single word with a number or symbol on the end is easy to guess. Use several unrelated words.";
  } else if (/(19|20)\d\d/.test(pw) && pw.length < 12) {
    bits -= 6;
  }
  const words = pw.trim().split(/[\s\-_.]+/).filter((w) => w.length >= 3);
  if (words.length >= 4) bits = Math.max(bits, words.length * 11); // a diceware-style passphrase
  bits = Math.max(0, Math.round(bits));
  const score = (bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4) as Strength["score"];
  if (!hint && score < WEAK_BELOW) hint = pw.length < 12 ? "Use at least 12 characters, or four or more unrelated words." : "Add another word or two, or mix in other kinds of characters.";
  const label = ["Very weak", "Weak", "Fair", "Good", "Strong"][score];
  return { score, bits, label, hint };
}
