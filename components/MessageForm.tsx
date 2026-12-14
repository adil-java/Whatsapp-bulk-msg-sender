"use client";

import { useRef, useState } from "react";
import { RecipientInput } from "@/components/RecipientInput";
import {
  DEFAULT_MESSAGE_DELAY_SECONDS,
  MAX_MESSAGE_DELAY_SECONDS,
  MIN_MESSAGE_DELAY_SECONDS,
} from "@/lib/config";
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, type ImageAttachment } from "@/lib/image-limits";
import { RECIPIENT_NAME_TAG } from "@/lib/message-template";
import { normalizePhoneNumber } from "@/lib/phone";
import type { Recipient, SendCampaign, WhatsAppStatus } from "@/lib/types";

type MessageFormProps = {
  connectionStatus: WhatsAppStatus;
  onCampaign: (campaign: SendCampaign) => void;
  onScheduled: () => void;
};

export function MessageForm({ connectionStatus, onCampaign, onScheduled }: MessageFormProps) {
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
  const [image, setImage] = useState<(ImageAttachment & { previewUrl: string }) | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const delayIsValid =
    Number.isInteger(delaySeconds) &&
    delaySeconds >= MIN_MESSAGE_DELAY_SECONDS &&
    delaySeconds <= MAX_MESSAGE_DELAY_SECONDS;
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const hasInvalidImportedPhone = importedRecipients.some((recipient) => {
    try {
      normalizePhoneNumber(recipient.phone);
      return false;
    } catch {
      return true;
    }
  });

  function chooseImage(file: File | undefined) {
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type as ImageAttachment["mimetype"])) {
      setFeedback("Choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFeedback(`The image must be ${MAX_IMAGE_BYTES / 1024 / 1024} MB or smaller.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setImage({
        data: dataUrl.slice(dataUrl.indexOf(",") + 1),
        mimetype: file.type as ImageAttachment["mimetype"],
        filename: file.name,
        previewUrl: dataUrl,
      });
      setFeedback(null);
    };
    reader.onerror = () => setFeedback("The image could not be read.");
    reader.readAsDataURL(file);
  }

  function removeImage() {
    setImage(null);
    if (imageInputRef.current) imageInputRef.current.value = "";
  }

  async function pollCampaign(id: string) {
    const response = await fetch(`/api/send/${id}`, { cache: "no-store" });
    const campaign = (await response.json()) as SendCampaign & { error?: string };
    if (!response.ok) throw new Error(campaign.error ?? "Unable to load campaign status.");
    onCampaign(campaign);
    if (campaign.status === "PROCESSING") {
      window.setTimeout(() => {
        void pollCampaign(id).catch((error: unknown) => {
          setFeedback(error instanceof Error ? error.message : String(error));
        });
      }, 800);
    }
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
          ...(image ? { image: { data: image.data, mimetype: image.mimetype, filename: image.filename } } : {}),
          ...(mode === "schedule" ? { scheduledAt: new Date(`${date}T${time}`).toISOString() } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Message failed.");
      if (mode === "now") {
        const campaign = data as SendCampaign;
        onCampaign(campaign);
        setFeedback("Campaign started. Messages go out one at a time with randomized gaps.");
        void pollCampaign(campaign.id).catch((error: unknown) => {
          setFeedback(error instanceof Error ? error.message : String(error));
        });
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

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">New campaign</p>
      <h2 className="mt-2 text-2xl font-semibold">Send reminders</h2>
      <div className="mt-6">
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
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <label className="block text-sm font-semibold" htmlFor="message">Message</label>
        <button
          type="button"
          disabled={sending}
          onClick={insertRecipientNameTag}
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
        >
          Add {RECIPIENT_NAME_TAG}
        </button>
      </div>
      <textarea ref={messageInputRef} id="message" value={message} onChange={(event) => setMessage(event.target.value)} rows={6} placeholder={`Hello ${RECIPIENT_NAME_TAG}, …`} className="mt-2 w-full resize-y rounded-xl border border-slate-200 px-4 py-3 outline-none focus:border-emerald-500" />
      <p className="mt-2 text-xs text-slate-500">The tag is replaced with each contact&apos;s name from the uploaded CSV.</p>
      <p className="mt-5 text-sm font-semibold">Image (optional)</p>
      {image ? (
        <div className="mt-2 flex items-center gap-4 rounded-xl border border-slate-200 p-3">
          {/* A local preview of the chosen file. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.previewUrl} alt="Chosen image" className="h-20 w-20 rounded-lg object-cover" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{image.filename}</p>
            <p className="text-xs text-slate-500">Sent with the message as its caption.</p>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={removeImage}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            Remove
          </button>
        </div>
      ) : (
        <label className="mt-2 flex cursor-pointer items-center justify-center rounded-xl border border-dashed border-slate-300 px-4 py-4 text-sm text-slate-600 hover:border-emerald-500 hover:bg-emerald-50">
          Choose an image (JPG, PNG or WebP, up to {MAX_IMAGE_BYTES / 1024 / 1024} MB)
          <input
            ref={imageInputRef}
            type="file"
            accept={ALLOWED_IMAGE_TYPES.join(",")}
            disabled={sending}
            onChange={(event) => chooseImage(event.target.files?.[0])}
            className="sr-only"
          />
        </label>
      )}
      <label className="mt-5 block text-sm font-semibold" htmlFor="message-delay">
        Delay between messages
      </label>
      <div className="mt-2 flex max-w-xs items-center rounded-xl border border-slate-200 bg-white focus-within:border-emerald-500">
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
        Minimum gap, {MIN_MESSAGE_DELAY_SECONDS} to {MAX_MESSAGE_DELAY_SECONDS} seconds. Each gap gets up to 50% random extra,
        and a longer rest follows every batch.
      </p>
      <fieldset className="mt-5">
        <legend className="text-sm font-semibold">Send option</legend>
        <div className="mt-2 flex gap-5 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === "now"} onChange={() => setMode("now")} /> Send now</label>
          <label className="flex items-center gap-2"><input type="radio" name="mode" checked={mode === "schedule"} onChange={() => setMode("schedule")} /> Schedule</label>
        </div>
      </fieldset>
      {mode === "schedule" && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="text-sm font-semibold">Date<input type="date" value={date} onChange={(event) => setDate(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal" /></label>
          <label className="text-sm font-semibold">Time<input type="time" value={time} onChange={(event) => setTime(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2.5 font-normal" /></label>
        </div>
      )}
      <label className="mt-5 flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={consentConfirmed}
          disabled={sending}
          onChange={(event) => setConsentConfirmed(event.target.checked)}
          className="mt-0.5"
        />
        <span>Every recipient agreed to receive WhatsApp messages from me and can ask me to stop.</span>
      </label>
      {feedback && <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{feedback}</p>}
      <button onClick={() => void send()} disabled={sending || connectionStatus !== "CONNECTED" || !recipients.trim() || (!message.trim() && !image) || hasInvalidImportedPhone || !delayIsValid || !consentConfirmed} className="mt-5 w-full rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white hover:bg-slate-800">{sending ? "Working…" : mode === "now" ? "Send now" : "Schedule message"}</button>
    </section>
  );
}
