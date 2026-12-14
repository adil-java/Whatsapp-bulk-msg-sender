/**
 * Turns the number typed for code login into the digits-only international form
 * WhatsApp expects, such as 923001234567 for +92 300 1234567.
 */
export function normalizePairingPhone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Enter the phone number of the WhatsApp account to link.");
  }
  let digits = value.trim().replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);

  if (!/^\d+$/.test(digits)) throw new Error("The phone number can contain only digits.");
  if (digits.startsWith("0")) {
    throw new Error("Enter the number with its country code, for example 923001234567 instead of 03001234567.");
  }
  if (digits.length < 8 || digits.length > 15) {
    throw new Error("Enter the full number with its country code, 8 to 15 digits.");
  }
  return digits;
}
