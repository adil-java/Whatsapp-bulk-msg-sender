import type { Recipient } from "./types";

/**
 * Matches each contact to their own file, for campaigns where everyone gets a
 * different file. A contact matches a file by, in this order:
 *  1. the CSV's file column (the exact file name),
 *  2. their phone number as the file name (spaces, +, dashes and a leading 0 do not matter),
 *  3. their name as the file name (capitals and spacing do not matter).
 * A contact is matched only when exactly one file fits and no other contact
 * claims the same file, so nobody can get someone else's file.
 */

export type FileMatchProblem = "missing" | "several-files" | "shared-file";

export type FileMatch =
  | { recipient: number; file: number }
  | { recipient: number; problem: FileMatchProblem; files: number[] };

export type FileMatchResult = {
  /** One entry per contact, in contact order. */
  matches: FileMatch[];
  /** Files that no contact uses. */
  unusedFiles: number[];
};

// Matching by number compares the last digits, so 03001234567 and +92 300 1234567
// are the same contact. At least this many digits must agree.
const MIN_MATCHING_DIGITS = 8;

function stem(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(0, dot) : base;
}

function nameKey(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The digits of a file name that is just a phone number, without leading zeros; otherwise "". */
function numberKey(value: string): string {
  if (!/^[\s+\-().\d]+$/.test(value)) return "";
  return value.replace(/\D/g, "").replace(/^0+/, "");
}

function samePhone(fileDigits: string, phone: string): boolean {
  const contact = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (fileDigits.length < MIN_MATCHING_DIGITS || contact.length < MIN_MATCHING_DIGITS) return false;
  return contact.endsWith(fileDigits) || fileDigits.endsWith(contact);
}

export function matchRecipientFiles(recipients: Recipient[], filenames: string[]): FileMatchResult {
  const stems = filenames.map(stem);
  const byFullName = filenames.map((name) => (name.split(/[\\/]/).pop() ?? name).toLowerCase());
  const numberKeys = stems.map(numberKey);
  const nameKeys = stems.map(nameKey);
  const indexes = filenames.map((_, index) => index);

  const candidates = recipients.map((recipient) => {
    const listed = recipient.file?.trim().split(/[\\/]/).pop()?.toLowerCase();
    if (listed) return indexes.filter((index) => byFullName[index] === listed);

    const byNumber = indexes.filter((index) => numberKeys[index] && samePhone(numberKeys[index], recipient.phone));
    if (byNumber.length > 0) return byNumber;

    const name = recipient.name ? nameKey(recipient.name) : "";
    return name ? indexes.filter((index) => !numberKeys[index] && nameKeys[index] === name) : [];
  });

  const claims = new Map<number, number>();
  for (const list of candidates) if (list.length === 1) claims.set(list[0], (claims.get(list[0]) ?? 0) + 1);

  const matches: FileMatch[] = candidates.map((files, recipient) => {
    if (files.length === 0) return { recipient, problem: "missing", files };
    if (files.length > 1) return { recipient, problem: "several-files", files };
    if ((claims.get(files[0]) ?? 0) > 1) return { recipient, problem: "shared-file", files };
    return { recipient, file: files[0] };
  });

  const used = new Set(matches.flatMap((match) => ("file" in match ? [match.file] : match.files)));
  return { matches, unusedFiles: indexes.filter((index) => !used.has(index)) };
}

export function describeProblem(problem: FileMatchProblem): string {
  switch (problem) {
    case "missing":
      return "No file found for this contact.";
    case "several-files":
      return "More than one file fits this contact.";
    case "shared-file":
      return "Another contact matches the same file.";
  }
}
