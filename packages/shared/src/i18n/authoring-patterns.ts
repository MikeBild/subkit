export const EXAMPLE_FIELD_NAME = /sample|example|beispiel/i;
export const DESTINATION_FIELD_NAME =
  /(?:^|_)(?:recipient|receiver|destination|webhook|empfaenger|empfänger)(?:_|$)/i;
export const DESTINATION_QUESTION_WORDS =
  /\b(?:recipients?|receivers?|destinations?|webhooks?|channels?|e-?mails?|mail address(?:es)?|email address(?:es)?|addresses|address|to whom|empf(?:ä|ae)nger\w*|e-mail-adressen?|mailadressen?|adressen?|kan(?:al|äle)|an wen)\b/i;
export const ON_DEMAND_SCHEDULE =
  /\b(?:no schedule|not scheduled|on[- ]demand|kein(?:en)? zeitplan)\b/g;
