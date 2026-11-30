export const EXAMPLE_FIELD_NAME = /sample|example|beispiel/i;
export const DESTINATION_FIELD_NAME =
  /(?:^|_)(?:recipient|receiver|destination|webhook|empfaenger|empfänger)(?:_|$)/i;
export const ON_DEMAND_SCHEDULE =
  /\b(?:no schedule|not scheduled|on[- ]demand|kein(?:en)? zeitplan)\b/g;
