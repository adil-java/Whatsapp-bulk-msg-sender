"use client";

import { useState } from "react";
import type { CampaignEdit } from "@/lib/campaign-edits";
import type { MessageState, SendCampaign } from "@/lib/types";
import { describeCampaignFiles } from "@/lib/attachment-limits";

type Filter = "ALL" | "PENDING" | "SENT" | "FAILED" | "SKIPPED";
const filters: { value: Filter; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "PENDING", label: "Waiting" },
  { value: "SENT", label: "Sent" },
  { value: "FAILED", label: "Failed" },
  { value: "SKIPPED", label: "Removed" },
];

const campaignBadge = {
  QUEUED: "bg-amber-50 text-amber-700 ring-amber-200",
  PROCESSING: "bg-blue-50 text-blue-700 ring-blue-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

const statusStyles = {
  PENDING: "bg-slate-100 text-slate-700",
  SENDING: "bg-amber-100 text-amber-800",
  SENT: "bg-emerald-100 text-emerald-800",
  FAILED: "bg-red-100 text-red-800",
  SKIPPED: "bg-slate-100 text-slate-400 line-through",
};

type MessageStatusProps = {
  campaign: SendCampaign;
  /** Called after a change, so the list reloads. */
  onChanged: () => void;
};

export function MessageStatus({ campaign, onChanged }: MessageStatusProps) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingMessage, setEditingMessage] = useState<string | null>(null);
  const [editingRecipient, setEditingRecipient] = useState<{ index: number; name: string; phone: string } | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [open, setOpen] = useState(campaign.status !== "COMPLETED");

  const active = campaign.status !== "COMPLETED";
  const pendingCount = campaign.results.filter((result) => result.status === "PENDING").length;
  const count = (status: MessageState) => campaign.results.filter((result) => result.status === status).length;
  const sentCount = count("SENT");
  const failedCount = count("FAILED");
  const skippedCount = count("SKIPPED");
  const total = Math.max(campaign.results.length, 1);
  const counts: Record<Filter, number> = {
    ALL: campaign.results.length,
    PENDING: pendingCount + count("SENDING"),
    SENT: sentCount,
    FAILED: failedCount,
    SKIPPED: skippedCount,
  };
  const canEdit = active && pendingCount > 0;

  async function edit(change: CampaignEdit): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/send/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to change the campaign.");
      onChanged();
      return true;
    } catch (editError) {
      setError(editError instanceof Error ? editError.message : String(editError));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const summary =
    campaign.status === "COMPLETED"
      ? "Complete"
      : campaign.status === "QUEUED"
        ? "Queued: starts when the campaign before it finishes"
        : campaign.nextSendAt
          ? `Next message at ${new Date(campaign.nextSendAt).toLocaleTimeString()}`
          : "Sending one at a time…";

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${campaignBadge[campaign.status]}`}>
              {campaign.status === "PROCESSING" ? "SENDING" : campaign.status}
            </span>
            <span className="text-xs text-slate-500">Created {new Date(campaign.createdAt).toLocaleString()}</span>
          </div>
          <p className="mt-2 text-lg font-semibold">
            {sentCount} of {campaign.results.length} sent
            {failedCount > 0 && <span className="text-red-600"> · {failedCount} failed</span>}
            {pendingCount > 0 && <span className="text-slate-500"> · {pendingCount} waiting</span>}
          </p>
          <p className="mt-0.5 text-sm text-slate-500">
            {summary}
            {describeCampaignFiles(campaign) ? ` · ${describeCampaignFiles(campaign)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(`Cancel the ${pendingCount} message(s) not sent yet?`)) void edit({ action: "cancel" });
              }}
              className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
            >
              Cancel remaining
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
          >
            {open ? "Hide details" : "Show details"}
          </button>
        </div>
      </div>

      <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <div className="bg-emerald-500 transition-all" style={{ width: `${(sentCount / total) * 100}%` }} />
        <div className="bg-red-400 transition-all" style={{ width: `${(failedCount / total) * 100}%` }} />
        <div className="bg-slate-300 transition-all" style={{ width: `${(skippedCount / total) * 100}%` }} />
      </div>

      {open && (
      <>
      <div className="mt-4 rounded-xl bg-slate-50 p-3">
        {editingMessage === null ? (
          <div className="flex items-start justify-between gap-3">
            <p className="whitespace-pre-wrap text-sm text-slate-700">{campaign.message || "(file only)"}</p>
            {canEdit && (
              <button
                type="button"
                onClick={() => setEditingMessage(campaign.message)}
                className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-100"
              >
                Edit message
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-2">
            <textarea
              value={editingMessage}
              onChange={(event) => setEditingMessage(event.target.value)}
              rows={4}
              className="w-full rounded-lg border border-slate-200 bg-white p-2 text-sm"
            />
            <p className="text-xs text-slate-500">Applies to the {pendingCount} message(s) not sent yet. {"{recipient name}"} still works.</p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  if (await edit({ action: "message", message: editingMessage })) setEditingMessage(null);
                }}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Save message
              </button>
              <button type="button" onClick={() => setEditingMessage(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      <div className="mt-4 flex flex-wrap gap-1.5">
        {filters.map((option) =>
          option.value === "ALL" || counts[option.value] > 0 ? (
            <button
              key={option.value}
              type="button"
              onClick={() => setFilter(option.value)}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${filter === option.value ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {option.label} {counts[option.value]}
            </button>
          ) : null,
        )}
      </div>

      <div className="mt-3 max-h-[28rem] overflow-auto rounded-xl border border-slate-100">
        {campaign.results.map((result, index) => {
          const shown =
            filter === "ALL" ||
            result.status === filter ||
            (filter === "PENDING" && result.status === "SENDING");
          if (!shown) return null;
          const editable = active && result.status === "PENDING";
          const editing = editingRecipient?.index === index;
          return (
            <div key={index} className="grid grid-cols-[1fr_auto] gap-4 border-b border-slate-100 px-4 py-3 last:border-b-0 hover:bg-slate-50/60">
              {editing ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    value={editingRecipient.name}
                    onChange={(event) => setEditingRecipient({ ...editingRecipient, name: event.target.value })}
                    placeholder="Name"
                    className="rounded-lg border border-slate-200 p-2 text-sm"
                  />
                  <input
                    value={editingRecipient.phone}
                    onChange={(event) => setEditingRecipient({ ...editingRecipient, phone: event.target.value })}
                    placeholder="Phone with country code"
                    className="rounded-lg border border-slate-200 p-2 font-mono text-sm"
                  />
                </div>
              ) : (
                <div>
                  {result.name && <p className="text-sm font-semibold text-slate-800">{result.name}</p>}
                  <p className="font-mono text-sm">{result.phone}</p>
                  {result.fileName && <p className="truncate text-xs text-slate-500">File: {result.fileName}</p>}
                  {result.error && <p className="mt-1 text-xs text-red-700">{result.error}</p>}
                </div>
              )}
              <div className="flex items-start gap-2 self-start">
                {editing ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const saved = await edit({
                          action: "recipient",
                          index,
                          phone: editingRecipient.phone,
                          name: editingRecipient.name,
                        });
                        if (saved) setEditingRecipient(null);
                      }}
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingRecipient(null)} className="rounded-lg border border-slate-200 px-3 py-1 text-xs font-semibold">
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    {editable && (
                      <>
                        <button
                          type="button"
                          onClick={() => setEditingRecipient({ index, name: result.name ?? "", phone: result.phone })}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void edit({ action: "remove", index })}
                          className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </>
                    )}
                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${statusStyles[result.status]}`}>
                      {result.status === "SKIPPED" ? "REMOVED" : result.status}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}
    </section>
  );
}
