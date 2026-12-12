/**
 * Canonical patient-reply intent classifier (shared by every channel: WhatsApp now, voice/SMS/web later).
 *
 * Deterministic and conservative: a reply is classified only when it matches exactly one intent family.
 * Anything else — including mixed signals ("le li ... help") and unrecognised text — is UNKNOWN and is
 * never turned into "taken" or "missed".
 */
export type ReplyIntent = "TAKEN" | "NOT_YET" | "NEED_HELP" | "UNKNOWN";

/** Mapping to the persisted PatientResponse value. UNKNOWN is never persisted as a response. */
export const INTENT_TO_RESPONSE: Record<Exclude<ReplyIntent, "UNKNOWN">, "taken" | "not_taken" | "need_help"> = {
  TAKEN: "taken",
  NOT_YET: "not_taken",
  NEED_HELP: "need_help",
};

const PATTERNS: Record<Exclude<ReplyIntent, "UNKNOWN">, RegExp[]> = {
  // Order of checks below: NOT_YET before TAKEN, because "abhi nahi li" contains "li".
  NOT_YET: [
    /\b(not\s+(yet|taken)|haven'?t\s+taken|didn'?t\s+take|not\s+now|later)\b/i,
    /\b(abhi|abi)\s+(tak\s+)?(nahi|nahin|nai)\b/i,
    /\b(nahi|nahin|nai)\s+(li|liya|lee|khayi|khaai|khai|khaya)\b/i,
    /\b(baad\s+mein|baad\s+me)\b/i,
    /अभी\s*(तक\s*)?नहीं|नहीं\s*(ली|लिया|खाई|खायी)|बाद\s*में/,
    /अजून\s*नाही|घेतली\s*नाही/,
  ],
  NEED_HELP: [
    /\b(help|problem|issue|side\s*effects?|emergency|call\s+me|doctor)\b/i,
    /\b(madad|takleef|taklif|pareshani|dikkat|baat\s+karni)\b/i,
    /मदद|तकलीफ|परेशानी|दिक्कत|डॉक्टर|बात\s*करनी|त्रास|मदत/,
  ],
  TAKEN: [
    /^\s*(taken|took(\s+it)?|done|yes|haan|ha|ji\s+haan)\s*[.!]*\s*$/i,
    /\b(i\s+)?(have\s+)?taken\b/i,
    /\b(dawai|dawa|dawaai|goli|medicine|tablet)\s+(le\s+li|le\s+liya|li|liya|kha\s+li|kha\s+liya|khayi|khaai)\b/i,
    /\b(le\s+li|le\s+liya|kha\s+li|kha\s+liya)\b/i,
    /(दवाई|दवा|गोली)\s*(ले\s*ली|ले\s*लिया|खा\s*ली|खा\s*लिया)|ले\s*ली|खा\s*ली|घेतली/,
  ],
};

export function classifyReply(text: string | null | undefined): ReplyIntent {
  const t = (text ?? "").normalize("NFC").trim();
  if (!t || t.length > 300) return "UNKNOWN";
  const hit = (k: Exclude<ReplyIntent, "UNKNOWN">) => PATTERNS[k].some((re) => re.test(t));
  const notYet = hit("NOT_YET");
  const help = hit("NEED_HELP");
  const taken = !notYet && hit("TAKEN"); // "abhi nahi li" must not count as taken
  const found = [taken && "TAKEN", notYet && "NOT_YET", help && "NEED_HELP"].filter(Boolean) as ReplyIntent[];
  return found.length === 1 ? found[0] : "UNKNOWN";
}
