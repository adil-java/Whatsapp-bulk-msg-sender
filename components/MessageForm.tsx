"use client";

import { useRef, useState } from "react";
import { RecipientInput } from "@/components/RecipientInput";
import {
  DEFAULT_MESSAGE_DELAY_SECONDS,
  MAX_MESSAGE_DELAY_SECONDS,
  MIN_MESSAGE_DELAY_SECONDS,
} from "@/lib/config";
import { estimateCampaignMs, formatDuration, type SendingUsage } from "@/lib/estimate";
import {
  ACCEPTED_EXTENSIONS,
  ACCEPTED_SUMMARY,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
  fileTypeOf,
  formatBytes,
  maxBytesFor,
  type Attachment,
} from "@/lib/attachment-limits";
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
  const [attachment, setAttachment] = useState<(Attachment & { previewUrl?: string; size: number; label: string }) | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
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

  function chooseFile(file: File | undefined) {
    if (!file) return;
    const type = fileTypeOf(file.name);
    if (!type) {
      setFeedback(`This kind of file cannot be sent. Choose ${ACCEPTED_SUMMARY}.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const limit = maxBytesFor(type.kind);
    if (file.size > limit) {
      setFeedback(`${type.kind === "image" ? "Images" : "Files"} must be ${formatBytes(limit)} or smaller; this one is ${formatBytes(file.size)}.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setAttachment({
        data: dataUrl.slice(dataUrl.indexOf(",") + 1),
        mimetype: type.mimetype,
        filename: file.name,
        kind: type.kind,
        size: file.size,
        label: type.label,
        ...(type.kind === "image" ? { previewUrl: dataUrl } : {}),
      });
      setFeedback(null);
    };
    reader.onerror = () => setFeedback("The file could not be read.");
    reader.readAsDataURL(file);
  }

  function removeAttachment() {
    setAttachment(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function send() {
    setSending(true);
    setFeedback(null);
    try {
      if (mode === "schedule" && (!date || !time)) throw new Error("Choose a future date and time.");
      const endpoint = mode === "now" ? "/api/send" : "/api/schedule";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipients: importedRecipients.length > 0
            ? importedRecipients
            : recipients.split(/[\n,]+/).map((value) => value.trim()).filter(Boolean),
          message,
          delaySeconds,
          consentConfirmed,
          ...(attachment ? { attachment: { data: attachment.data, filename: attachment.filename } } : {}),
          ...(mode === "schedule" ? { scheduledAt: new Date(`${date}T${time}`).toISOString() } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Message failed.");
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
    } finally {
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
    (Boolean(message.trim()) || Boolean(attachment)) &&
    !hasInvalidImportedPhone &&
    delayIsValid &&
    consentConfirmed;
  const blocker =
    connectionStatus !== "CONNECTED"
      ? "Connect WhatsApp first."
      : recipientCount === 0
        ? "Add at least one recipient."
        : !message.trim() && !attachment
          ? "Write a message or attach a file."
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

          {attachment ? (
            <div className="mt-3 flex items-center gap-4 rounded-xl border border-slate-200 p-3">
              {attachment.previewUrl ? (
                <>
                  {/* A local preview of the chosen file. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={attachment.previewUrl} alt="Chosen image" className="h-16 w-16 rounded-lg object-cover" />
                </>
              ) : (
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-xs font-bold text-emerald-800">
                  {attachment.label}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{attachment.filename}</p>
                <p className="text-xs text-slate-500">
                  {formatBytes(attachment.size)} ·{" "}
                  {attachment.kind === "image"
                    ? "sent as a photo"
                    : attachment.kind === "video"
                      ? "sent as a video"
                      : "sent as a document"}
                  , with the message as its caption.
                </p>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={removeAttachment}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
              >
                Remove
              </button>
            </div>
          ) : (
            <label className="mt-3 flex cursor-pointer flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-center text-sm text-slate-600 hover:border-emerald-500 hover:bg-emerald-50">
              <span className="text-lg leading-none">＋</span> Attach a file
              <span className="text-xs text-slate-400">
                (optional · {ACCEPTED_SUMMARY}; images up to {formatBytes(MAX_IMAGE_BYTES)}, other files up to{" "}
                {formatBytes(MAX_FILE_BYTES)})
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_EXTENSIONS}
                disabled={sending}
                onChange={(event) => chooseFile(event.target.files?.[0])}
                className="sr-only"
              />
            </label>
          )}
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
          {remainingToday !== null && recipientCount > remainingToday && (
            <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              Only {remainingToday} more message{remainingToday === 1 ? "" : "s"} can go out in the next 24 hours (daily limit {usage?.dailyLimit}).
              The rest will be marked failed; send them tomorrow.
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
