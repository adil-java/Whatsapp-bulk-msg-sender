"use client";

import { useMemo, useRef, useState } from "react";
import { RecipientInput } from "@/components/RecipientInput";
import {
  DEFAULT_MESSAGE_DELAY_SECONDS,
  MAX_MESSAGE_DELAY_SECONDS,
  MIN_MESSAGE_DELAY_SECONDS,
} from "@/lib/config";
import { estimateCampaignMs, formatDuration, type SendingUsage } from "@/lib/estimate";
import { CampaignFiles } from "@/components/CampaignFiles";
import { matchRecipientFiles } from "@/lib/file-matching";
import { RECIPIENT_NAME_TAG } from "@/lib/message-template";
import { normalizePhoneNumber } from "@/lib/phone";
import type { Recipient, SendCampaign, WhatsAppStatus } from "@/lib/types";

type MessageFormProps = {
  connectionStatus: WhatsAppStatus;
  usage: SendingUsage | null;
  onCampaign: (campaign: SendCampaign) => void;
  onScheduled: () => void;
};

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-slate-100 pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-2.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">{number}</span>
        <h3 className="font-semibold">{title}</h3>
      </div>
      <div className="mt-3">{children}</div>
    </div>
  );
}

export function MessageForm({ connectionStatus, usage, onCampaign, onScheduled }: MessageFormProps) {
  const [recipients, setRecipients] = useState("");
  const [importedRecipients, setImportedRecipients] = useState<Recipient[]>([]);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<"now" | "schedule">("now");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [delaySeconds, setDelaySeconds] = useState(DEFAULT_MESSAGE_DELAY_SECONDS);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [sharedFiles, setSharedFiles] = useState<File[]>([]);
  const [personalOn, setPersonalOn] = useState(false);
  const [personalFiles, setPersonalFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const delayIsValid =
    Number.isInteger(delaySeconds) &&
    delaySeconds >= MIN_MESSAGE_DELAY_SECONDS &&
    delaySeconds <= MAX_MESSAGE_DELAY_SECONDS;
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const recipientCount =
    importedRecipients.length > 0
      ? importedRecipients.length
      : recipients.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean).length;
  const estimate =
    recipientCount > 0 && delayIsValid && usage
      ? formatDuration(estimateCampaignMs(recipientCount, delaySeconds, usage.batchSize, usage.batchPauseSeconds))
      : null;
  const remainingToday = usage ? Math.max(usage.dailyLimit - usage.sentToday, 0) : null;
  const hasInvalidImportedPhone = importedRecipients.some((recipient) => {
    try {
      normalizePhoneNumber(recipient.phone);
      return false;
    } catch {
      return true;
    }
  });

  // The contacts as they will be sent, for matching their personal files.
  const recipientList = useMemo<Recipient[]>(() => {
    const list: Recipient[] =
      importedRecipients.length > 0
        ? importedRecipients
        : recipients.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean).map((phone) => ({ phone }));
    return list.map((recipient) => {
      try {
        return { ...recipient, phone: normalizePhoneNumber(recipient.phone) };
      } catch {
        return recipient;
      }
    });
  }, [importedRecipients, recipients]);
  const matching = useMemo(
    () =>
      personalOn && personalFiles.length > 0
        ? matchRecipientFiles(recipientList, personalFiles.map((file) => file.name))
        : null,
    [personalOn, personalFiles, recipientList],
  );
  const unmatchedCount = matching ? matching.matches.filter((match) => "problem" in match).length : 0;
  const personalReady = !personalOn || (matching !== null && unmatchedCount === 0);
  const hasContent = Boolean(message.trim()) || sharedFiles.length > 0 || (personalOn && personalFiles.length > 0);
  // Each file is its own WhatsApp message, and counts towards the daily limit.
  const messagesPerContact = Math.max((personalOn ? 1 : 0) + sharedFiles.length, 1);
  const totalMessages = recipientCount * messagesPerContact;

  /** Uploads one file; the campaign then refers to it by id. */
  async function upload(file: File): Promise<string> {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error(`"${file.name}" could not be read from your computer. Choose it again.`));
      reader.readAsDataURL(file);
    });
    let response: Response;
    try {
      response = await fetch("/api/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, data: dataUrl.slice(dataUrl.indexOf(",") + 1) }),
      });
    } catch {
      throw new Error(`"${file.name}" could not be uploaded: the app did not answer. Try again.`);
    }
    const data = (await response.json().catch(() => ({}))) as { id?: string; error?: string };
    if (!response.ok || !data.id) throw new Error(data.error ?? `"${file.name}" could not be uploaded. Try again.`);
    return data.id;
  }

  async function send() {
    setSending(true);
    setFeedback(null);
    const uploaded: string[] = [];
    let started = false;
    try {
      if (mode === "schedule" && (!date || !time)) throw new Error("Choose a future date and time.");

      // Upload every file first; only then is the campaign created.
      const personalByContact = new Map<number, number>();
      for (const match of matching?.matches ?? []) if ("file" in match) personalByContact.set(match.recipient, match.file);
      const toUpload = [...sharedFiles, ...[...personalByContact.values()].map((index) => personalFiles[index])];
      const ids: string[] = [];
      for (const [index, file] of toUpload.entries()) {
        setProgress(`Uploading files: ${index + 1} of ${toUpload.length} (${file.name})`);
        const id = await upload(file);
        uploaded.push(id);
        ids.push(id);
      }
      setProgress(null);
      const sharedIds = ids.slice(0, sharedFiles.length);
      const personalIds = new Map([...personalByContact.keys()].map((contact, index) => [contact, ids[sharedFiles.length + index]]));

      const endpoint = mode === "now" ? "/api/send" : "/api/schedule";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipients: recipientList.map((recipient, index) => ({
            phone: recipient.phone,
            ...(recipient.name ? { name: recipient.name } : {}),
            ...(personalIds.has(index) ? { fileId: personalIds.get(index) } : {}),
          })),
          message,
          delaySeconds,
          consentConfirmed,
          files: sharedIds,
          ...(mode === "schedule" ? { scheduledAt: new Date(`${date}T${time}`).toISOString() } : {}),
        }),
      });
      const data = await response.json().catch(() => ({ error: "The app did not answer. Check the campaign list before trying again." }));
      if (!response.ok) throw new Error(data.error ?? "The campaign could not be started.");
      started = true;
      if (mode === "now") {
        const campaign = data as SendCampaign;
        onCampaign(campaign);
        setFeedback(
          campaign.status === "QUEUED"
            ? "Campaign queued. It starts automatically when the campaign before it finishes."
            : "Campaign started. Messages go out one at a time with randomized gaps.",
        );
      } else {
        setFeedback("Message scheduled. Keep this server running until it completes.");
        onScheduled();
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : String(error));
      // Files of a campaign that did not start would otherwise wait until the app restarts.
      if (!started) {
        for (const id of uploaded) void fetch(`/api/files/${id}`, { method: "DELETE" }).catch(() => undefined);
      }
    } finally {
      setProgress(null);
      setSending(false);
    }
  }

  function insertRecipientNameTag() {
    const input = messageInputRef.current;
    const start = input?.selectionStart ?? message.length;
    const end = input?.selectionEnd ?? start;
    const nextMessage = `${message.slice(0, start)}${RECIPIENT_NAME_TAG}${message.slice(end)}`;
    setMessage(nextMessage);

    window.requestAnimationFrame(() => {
      const cursor = start + RECIPIENT_NAME_TAG.length;
      input?.focus();
      input?.setSelectionRange(cursor, cursor);
    });
  }

  const canSend =
    !sending &&
    connectionStatus === "CONNECTED" &&
    recipientCount > 0 &&
    hasContent &&
    personalReady &&
    !hasInvalidImportedPhone &&
    delayIsValid &&
    consentConfirmed;
  const blocker =
    connectionStatus !== "CONNECTED"
      ? "Connect WhatsApp first."
      : recipientCount === 0
        ? "Add at least one recipient."
        : !hasContent
          ? "Write a message or add a file."
          : personalOn && personalFiles.length === 0
            ? "Choose the folder or files with each contact's personal file."
            : !personalReady
              ? `${unmatchedCount} contact${unmatchedCount === 1 ? "" : "s"} without a clear personal file (marked ✗ under Files). Fix the file names, or remove ${unmatchedCount === 1 ? "that contact" : "those contacts"}.`
          : hasInvalidImportedPhone
            ? "Fix the numbers marked in red."
            : !delayIsValid
              ? `Set a delay of ${MIN_MESSAGE_DELAY_SECONDS} to ${MAX_MESSAGE_DELAY_SECONDS} seconds.`
              : !consentConfirmed
                ? "Confirm that every recipient agreed to receive your messages."
                : null;

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">New campaign</p>
      <h2 className="mt-1 text-2xl font-semibold">Send messages</h2>

      <div className="mt-6 grid gap-6">
        <Step number={1} title="Recipients">
          <RecipientInput
            value={recipients}
            onChange={(value) => {
              setRecipients(value);
              setImportedRecipients([]);
            }}
            importedRecipients={importedRecipients}
            onCsvImport={(nextRecipients) => {
              setImportedRecipients(nextRecipients);
              setRecipients(nextRecipients.map((recipient) => recipient.phone).join("\n"));
            }}
            disabled={sending}
          />
        </Step>

        <Step number={2} title="Message">
          <div className="overflow-hidden rounded-xl border border-slate-200 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100">
            <textarea
              ref={messageInputRef}
              id="message"
              aria-label="Message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={6}
              placeholder={`Hello ${RECIPIENT_NAME_TAG}, …`}
              className="block w-full resize-y px-4 py-3 outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2">
              <button
                type="button"
                disabled={sending}
                onClick={insertRecipientNameTag}
                className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
              >
                + Insert {RECIPIENT_NAME_TAG}
              </button>
              <span className="text-xs text-slate-400">{message.length} characters</span>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">{RECIPIENT_NAME_TAG} is replaced with each contact&apos;s name.</p>

          <CampaignFiles
            sharedFiles={sharedFiles}
            onSharedFiles={setSharedFiles}
            personalOn={personalOn}
            onPersonalOn={setPersonalOn}
            personalFiles={personalFiles}
            onPersonalFiles={setPersonalFiles}
            recipients={recipientList}
            matching={matching}
            disabled={sending}
          />
        </Step>

        <Step number={3} title="Sending">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700" htmlFor="message-delay">
                Gap between messages
              </label>
              <div className="mt-1.5 flex items-center rounded-xl border border-slate-200 bg-white focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-100">
                <input
                  id="message-delay"
                  type="number"
                  min={MIN_MESSAGE_DELAY_SECONDS}
                  max={MAX_MESSAGE_DELAY_SECONDS}
                  step={1}
                  value={delaySeconds}
                  disabled={sending}
                  onChange={(event) => setDelaySeconds(Number(event.target.value))}
                  className="w-full rounded-xl px-3 py-2.5 outline-none"
                />
                <span className="pr-3 text-sm text-slate-500">seconds</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {MIN_MESSAGE_DELAY_SECONDS}–{MAX_MESSAGE_DELAY_SECONDS}s, plus up to 50% random extra and a longer rest after every batch.
              </p>
            </div>
            <div>
              <p className="text-sm font-medium text-slate-700">When</p>
              <div className="mt-1.5 flex rounded-xl bg-slate-100 p-1 text-sm">
                {(["now", "schedule"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setMode(option)}
                    className={`flex-1 rounded-lg px-3 py-2 font-semibold ${mode === option ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    {option === "now" ? "Send now" : "Schedule"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {mode === "schedule" && (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="text-sm font-medium text-slate-700">Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal" /></label>
              <label className="text-sm font-medium text-slate-700">Time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal" /></label>
            </div>
          )}
          {remainingToday !== null && totalMessages > remainingToday && (
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              This campaign is {totalMessages} message{totalMessages === 1 ? "" : "s"}
              {messagesPerContact > 1 ? ` (${messagesPerContact} per contact, one per file)` : ""}, but only {remainingToday} more can go
              out in the next 24 hours (daily limit {usage?.dailyLimit}). The rest will be marked failed; send them tomorrow.
            </p>
          )}
          <label className="mt-4 flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-sm">
            <input
              type="checkbox"
              checked={consentConfirmed}
              disabled={sending}
              onChange={(event) => setConsentConfirmed(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-600"
            />
            <span>Every recipient agreed to receive WhatsApp messages from me and can ask me to stop.</span>
          </label>
        </Step>
      </div>

      {progress && <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{progress}</p>}
      {feedback && <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">{feedback}</p>}
      <button
        onClick={() => void send()}
        disabled={!canSend}
        className="mt-5 w-full rounded-xl bg-emerald-600 px-5 py-3.5 font-semibold text-white shadow-sm hover:bg-emerald-700"
      >
        {sending
          ? "Working…"
          : `${mode === "now" ? "Send" : "Schedule"}${recipientCount > 0 ? ` to ${recipientCount} contact${recipientCount === 1 ? "" : "s"}` : ""}${estimate ? ` · ${estimate}` : ""}`}
      </button>
      {!canSend && !sending && blocker && <p className="mt-2 text-center text-xs text-slate-500">{blocker}</p>}
    </section>
  );
}
