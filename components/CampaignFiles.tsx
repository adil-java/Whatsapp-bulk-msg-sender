"use client";

import { useRef, useState } from "react";
import {
  ACCEPTED_EXTENSIONS,
  ACCEPTED_SUMMARY,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  MAX_SHARED_FILES,
  fileTypeOf,
  formatBytes,
  maxBytesFor,
} from "@/lib/attachment-limits";
import { describeProblem, type FileMatchResult } from "@/lib/file-matching";
import type { Recipient } from "@/lib/types";

type CampaignFilesProps = {
  sharedFiles: File[];
  onSharedFiles: (files: File[]) => void;
  personalOn: boolean;
  onPersonalOn: (on: boolean) => void;
  personalFiles: File[];
  onPersonalFiles: (files: File[]) => void;
  recipients: Recipient[];
  matching: FileMatchResult | null;
  disabled?: boolean;
};

/** Splits chosen files into those the app can send and the reasons for the others. */
export function checkFiles(files: File[]): { accepted: File[]; refused: string[] } {
  const accepted: File[] = [];
  const refused: string[] = [];
  for (const file of files) {
    // System files that come along when a whole folder is chosen.
    if (file.name.startsWith(".") || /^(thumbs\.db|desktop\.ini)$/i.test(file.name)) continue;
    const type = fileTypeOf(file.name);
    if (!type) refused.push(`${file.name}: this kind of file cannot be sent.`);
    else if (file.size === 0) refused.push(`${file.name}: the file is empty.`);
    else if (file.size > maxBytesFor(type.kind)) {
      refused.push(`${file.name}: larger than ${formatBytes(maxBytesFor(type.kind))}.`);
    } else accepted.push(file);
  }
  return { accepted, refused };
}

function arrives(file: File): string {
  const kind = fileTypeOf(file.name)?.kind;
  return kind === "image" ? "photo" : kind === "video" ? "video" : "document";
}

function FileBadge({ file }: { file: File }) {
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-[10px] font-bold text-emerald-800">
      {fileTypeOf(file.name)?.label ?? "FILE"}
    </span>
  );
}

function contactLabel(recipient: Recipient): string {
  return recipient.name ? `${recipient.name} (${recipient.phone})` : recipient.phone;
}

export function CampaignFiles({
  sharedFiles,
  onSharedFiles,
  personalOn,
  onPersonalOn,
  personalFiles,
  onPersonalFiles,
  recipients,
  matching,
  disabled,
}: CampaignFilesProps) {
  const [refused, setRefused] = useState<string[]>([]);
  const sharedInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);

  function addShared(list: FileList | null) {
    const { accepted, refused: problems } = checkFiles([...(list ?? [])]);
    const room = MAX_SHARED_FILES - sharedFiles.length;
    if (accepted.length > room) problems.push(`Only ${MAX_SHARED_FILES} files can go to everyone; the rest were left out.`);
    onSharedFiles([...sharedFiles, ...accepted.slice(0, Math.max(room, 0))]);
    setRefused(problems);
    if (sharedInput.current) sharedInput.current.value = "";
  }

  function choosePersonal(list: FileList | null, input: HTMLInputElement | null) {
    const { accepted, refused: problems } = checkFiles([...(list ?? [])]);
    onPersonalFiles(accepted);
    setRefused(problems);
    if (input) input.value = "";
  }

  const matched = matching?.matches.filter((match) => "file" in match) ?? [];
  const problems = matching?.matches.filter((match) => "problem" in match) ?? [];

  return (
    <div className="mt-4 grid gap-3">
      <div className="rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold">Files for everyone</p>
            <p className="text-xs text-slate-500">
              Optional · up to {MAX_SHARED_FILES} · {ACCEPTED_SUMMARY}; images up to {formatBytes(MAX_IMAGE_BYTES)}, other
              files up to {formatBytes(MAX_FILE_BYTES)}.
            </p>
          </div>
          <label
            className={`rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ${disabled || sharedFiles.length >= MAX_SHARED_FILES ? "opacity-50" : "cursor-pointer hover:bg-emerald-100"}`}
          >
            + Add files
            <input
              ref={sharedInput}
              type="file"
              multiple
              accept={ACCEPTED_EXTENSIONS}
              disabled={disabled || sharedFiles.length >= MAX_SHARED_FILES}
              onChange={(event) => addShared(event.target.files)}
              className="sr-only"
            />
          </label>
        </div>
        {sharedFiles.length > 0 && (
          <ul className="mt-3 grid gap-2">
            {sharedFiles.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-3">
                <FileBadge file={file} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-slate-500">
                    {formatBytes(file.size)} · sent as a {arrives(file)}
                    {index === 0 && !personalOn ? ", with the message as its caption" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSharedFiles(sharedFiles.filter((_, other) => other !== index))}
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 p-3">
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={personalOn}
            disabled={disabled}
            onChange={(event) => onPersonalOn(event.target.checked)}
            className="mt-0.5 h-4 w-4 accent-emerald-600"
          />
          <span>
            <span className="block text-sm font-semibold">A personal file for each contact</span>
            <span className="block text-xs text-slate-500">
              Name each file with the contact&apos;s phone number (923001234567.pdf) or name (Ali Khan.pdf), or list it
              in a &quot;file&quot; column of your CSV. Then choose the folder.
            </span>
          </span>
        </label>

        {personalOn && (
          <div className="mt-3">
            <div className="flex flex-wrap gap-2">
              <label className={`rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ${disabled ? "opacity-50" : "cursor-pointer hover:bg-emerald-100"}`}>
                Choose folder
                <input
                  ref={folderInput}
                  type="file"
                  multiple
                  disabled={disabled}
                  // Lets the picker choose a whole folder (Chrome, Edge and the desktop app).
                  {...{ webkitdirectory: "" }}
                  onChange={(event) => choosePersonal(event.target.files, folderInput.current)}
                  className="sr-only"
                />
              </label>
              <label className={`rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold ${disabled ? "opacity-50" : "cursor-pointer hover:bg-slate-50"}`}>
                Choose files
                <input
                  ref={filesInput}
                  type="file"
                  multiple
                  accept={ACCEPTED_EXTENSIONS}
                  disabled={disabled}
                  onChange={(event) => choosePersonal(event.target.files, filesInput.current)}
                  className="sr-only"
                />
              </label>
              {personalFiles.length > 0 && (
                <span className="self-center text-xs text-slate-500">
                  {personalFiles.length} file{personalFiles.length === 1 ? "" : "s"} chosen
                </span>
              )}
            </div>

            {matching && recipients.length > 0 && personalFiles.length > 0 && (
              <div className="mt-3">
                <p className={`text-sm font-semibold ${problems.length > 0 ? "text-amber-800" : "text-emerald-700"}`}>
                  {matched.length} of {recipients.length} contacts have their file
                  {problems.length > 0 ? ` · ${problems.length} need attention` : " ✓"}
                </p>
                {problems.length > 0 && (
                  <ul className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                    {problems.map((match) => (
                      <li key={match.recipient} className="py-0.5">
                        <span className="font-semibold">✗ {contactLabel(recipients[match.recipient])}</span>
                        {"problem" in match && (
                          <>
                            {" "}
                            {describeProblem(match.problem)}
                            {match.files.length > 0 && ` (${match.files.map((index) => personalFiles[index].name).join(", ")})`}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {matched.length > 0 && (
                  <details className="mt-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-slate-600">Show who gets which file</summary>
                    <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 p-2">
                      {matched.map((match) =>
                        "file" in match ? (
                          <li key={match.recipient} className="py-0.5">
                            ✓ {contactLabel(recipients[match.recipient])} → {personalFiles[match.file].name}
                          </li>
                        ) : null,
                      )}
                    </ul>
                  </details>
                )}
                {matching.unusedFiles.length > 0 && (
                  <p className="mt-2 text-xs text-slate-500">
                    Not used, as no contact matches: {matching.unusedFiles.slice(0, 5).map((index) => personalFiles[index].name).join(", ")}
                    {matching.unusedFiles.length > 5 ? ` and ${matching.unusedFiles.length - 5} more` : ""}.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {refused.length > 0 && (
        <ul className="rounded-xl border border-red-100 bg-red-50 p-3 text-xs text-red-700">
          {refused.slice(0, 8).map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
          {refused.length > 8 && <li>…and {refused.length - 8} more files left out.</li>}
        </ul>
      )}
    </div>
  );
}
