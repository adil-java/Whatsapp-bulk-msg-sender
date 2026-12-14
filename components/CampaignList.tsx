"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageStatus } from "@/components/MessageStatus";
import type { SendCampaign } from "@/lib/types";

/** Every campaign, newest first: queued ones wait for the one before them to finish. */
export function CampaignList({ refreshToken }: { refreshToken: number }) {
  const [campaigns, setCampaigns] = useState<SendCampaign[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/send", { cache: "no-store" });
      if (response.status === 401) {
        window.location.replace("/login");
        return;
      }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Unable to load campaigns.");
      setCampaigns(data as SendCampaign[]);
      setError(null);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : String(refreshError));
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0);
    const interval = window.setInterval(() => void refresh(), 1500);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [refresh, refreshToken]);

  if (campaigns.length === 0 && !error) return null;

  return (
    <div className="mt-10 grid gap-4">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">Results</p>
          <h2 className="mt-1 text-2xl font-semibold">Campaigns</h2>
        </div>
        <p className="text-sm text-slate-500">
          {campaigns.filter((campaign) => campaign.status !== "COMPLETED").length} active · {campaigns.length} total
        </p>
      </div>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {campaigns.map((campaign) => (
        <MessageStatus key={campaign.id} campaign={campaign} onChanged={() => void refresh()} />
      ))}
    </div>
  );
}
