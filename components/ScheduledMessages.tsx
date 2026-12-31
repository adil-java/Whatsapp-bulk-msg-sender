"use client";

import { format } from "date-fns";
import { useCallback, useEffect, useState } from "react";
import type { ScheduledCampaign } from "@/lib/types";
import { describeCampaignFiles } from "@/lib/attachment-limits";

export function ScheduledMessages({ refreshToken }: { refreshToken: number }) {
  const [schedules, setSchedules] = useState<ScheduledCampaign[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; message: string; date: string; time: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/schedule", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load schedules.");
      setSchedules(data as ScheduledCampaign[]);
      setError(null);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : String(refreshError));
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 2000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [refresh, refreshToken]);

  async function saveEdit() {
    if (!editing) return;
    const response = await fetch(`/api/schedule/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: editing.message,
        scheduledAt: new Date(`${editing.date}T${editing.time}`).toISOString(),
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error ?? "Unable to change the schedule.");
      return;
    }
    setError(null);
    setEditing(null);
    await refresh();
  }

  async function cancel(id: string) {
    const response = await fetch(`/api/schedule/${id}`, { method: "DELETE" });
    if (!response.ok) {
      const data = await response.json();
      setError(data.error ?? "Unable to cancel schedule.");
      return;
    }
    await refresh();
  }

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">Later</p>
      <h2 className="mt-1 text-2xl font-semibold">Scheduled</h2>
      <p className="mt-1 text-sm text-slate-500">Scheduled campaigns go out only while this app stays open.</p>
      {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <div className="mt-5 grid gap-3">
        {schedules.length === 0 && <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">Nothing scheduled. Choose Schedule in step 3 to send later.</p>}
        {schedules.map((entry) => {
          const sent = entry.results?.filter((result) => result.status === "SENT").length ?? 0;
          if (editing?.id === entry.id) {
            return (
              <article key={entry.id} className="grid gap-3 rounded-2xl border border-emerald-200 p-4">
                <textarea
                  value={editing.message}
                  onChange={(event) => setEditing({ ...editing, message: event.target.value })}
                  rows={4}
                  className="w-full rounded-lg border border-slate-200 p-2 text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <input type="date" value={editing.date} onChange={(event) => setEditing({ ...editing, date: event.target.value })} className="rounded-lg border border-slate-200 p-2 text-sm" />
                  <input type="time" value={editing.time} onChange={(event) => setEditing({ ...editing, time: event.target.value })} className="rounded-lg border border-slate-200 p-2 text-sm" />
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void saveEdit()} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Save</button>
                  <button type="button" onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold">Cancel</button>
                </div>
              </article>
            );
          }
          return (
            <article key={entry.id} className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-100 p-4">
              <div className="min-w-0">
                <p className="truncate font-semibold">{entry.message.split("\n")[0] || "(file only)"}</p>
                {describeCampaignFiles(entry) && <p className="mt-1 truncate text-xs text-slate-500">{describeCampaignFiles(entry)}</p>}
                <p className="mt-1 text-sm text-slate-500">{format(new Date(entry.scheduledAt), "dd MMM yyyy — hh:mm a")} · {entry.recipients.length} recipient{entry.recipients.length === 1 ? "" : "s"}</p>
                {entry.status === "QUEUED" && <p className="mt-1 text-xs text-amber-700">Due, waiting for the campaign before it to finish.</p>}
                {entry.status !== "SCHEDULED" && <p className="mt-1 text-xs text-slate-500">{sent}/{entry.recipients.length} sent</p>}
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ring-1 ${
                    entry.status === "SCHEDULED"
                      ? "bg-slate-50 text-slate-600 ring-slate-200"
                      : entry.status === "QUEUED"
                        ? "bg-amber-50 text-amber-700 ring-amber-200"
                        : entry.status === "PROCESSING"
                          ? "bg-blue-50 text-blue-700 ring-blue-200"
                          : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  }`}
                >
                  {entry.status === "PROCESSING" ? "SENDING" : entry.status}
                </span>
                {entry.status === "SCHEDULED" && (
                  <button
                    onClick={() =>
                      setEditing({
                        id: entry.id,
                        message: entry.message,
                        date: format(new Date(entry.scheduledAt), "yyyy-MM-dd"),
                        time: format(new Date(entry.scheduledAt), "HH:mm"),
                      })
                    }
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                  >
                    Edit
                  </button>
                )}
                {entry.status === "SCHEDULED" && <button onClick={() => void cancel(entry.id)} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">Cancel</button>}
              </div>

            </article>
          );
        })}
      </div>
    </section>
  );
}
