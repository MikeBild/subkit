export const HIDDEN_VALUE = "(entered by the person)";

export function holdsHiddenValue(text: string | null | undefined): boolean {
  return (text ?? "").toLowerCase().includes(HIDDEN_VALUE);
}
