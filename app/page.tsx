"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { CampaignList } from "@/components/CampaignList";
import { MessageForm } from "@/components/MessageForm";
import { ScheduledMessages } from "@/components/ScheduledMessages";
import { WhatsAppConnection } from "@/components/WhatsAppConnection";
import type { SendingUsage } from "@/lib/estimate";
import type { WhatsAppStatus } from "@/lib/types";

const noSubscription = () => () => {};

const statusPill: Record<WhatsAppStatus, { label: string; className: string }> = {
  DISCONNECTED: { label: "Not connected", className: "bg-slate-100 text-slate-600" },
  STARTING: { label: "Starting…", className: "bg-amber-50 text-amber-700" },
  QR_REQUIRED: { label: "Scan QR", className: "bg-amber-50 text-amber-700" },
  CODE_REQUIRED: { label: "Enter code", className: "bg-amber-50 text-amber-700" },
  AUTHENTICATING: { label: "Linking…", className: "bg-amber-50 text-amber-700" },
  CONNECTED: { label: "Connected", className: "bg-emerald-50 text-emerald-700" },
  ERROR: { label: "Connection error", className: "bg-red-50 text-red-700" },
};

export default function Home() {
  // The desktop app has no password, so it has nothing to sign out of. The server
  // cannot tell, so it renders the button and the window hides it after loading.
  const isDesktopApp = useSyncExternalStore(
    noSubscription,
    () => navigator.userAgent.includes("Electron"),
    () => false,
  );
  const [status, setStatus] = useState<WhatsAppStatus>("DISCONNECTED");
  const [usage, setUsage] = useState<SendingUsage | null>(null);
  const [campaignRefresh, setCampaignRefresh] = useState(0);
  const [scheduleRefresh, setScheduleRefresh] = useState(0);
  const handleStatus = useCallback((next: WhatsAppStatus) => setStatus(next), []);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch("/api/usage", { cache: "no-store" });
        if (response.ok) setUsage((await response.json()) as SendingUsage);
      } catch {
        // Shown again on the next check.
      }
    };
    const initial = window.setTimeout(() => void load(), 0);
    const interval = window.setInterval(() => void load(), 5000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [campaignRefresh]);

  const pill = statusPill[status];
  const usedShare = usage ? Math.min(usage.sentToday / Math.max(usage.dailyLimit, 1), 1) : 0;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icon.png" alt="" className="h-9 w-9 rounded-xl" />
            <div>
              <h1 className="text-lg font-bold leading-tight tracking-tight">WhatsApp Campaign</h1>
              <p className="text-xs text-slate-500">Paced messages to contacts who agreed to hear from you</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {usage && (
              <div className="flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600" title="Messages sent in the last 24 hours, and the daily safety limit">
                <span className="relative h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
                  <span
                    className={`absolute inset-y-0 left-0 rounded-full ${usedShare >= 0.9 ? "bg-red-500" : "bg-emerald-500"}`}
                    style={{ width: `${usedShare * 100}%` }}
                  />
                </span>
                {usage.sentToday}/{usage.dailyLimit} today
              </div>
            )}
            <span className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${pill.className}`}>
              <span className={`h-2 w-2 rounded-full ${status === "CONNECTED" ? "bg-emerald-500" : status === "ERROR" ? "bg-red-500" : status === "DISCONNECTED" ? "bg-slate-400" : "animate-pulse bg-amber-500"}`} />
              {pill.label}
            </span>
            {!isDesktopApp && (
              <button
                type="button"
                onClick={async () => {
                  await fetch("/api/auth/logout", { method: "POST" });
                  window.location.replace("/login");
                }}
                className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Sign out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div className="grid gap-6 lg:sticky lg:top-24">
            <WhatsAppConnection onStatus={handleStatus} />
            <ScheduledMessages refreshToken={scheduleRefresh} />
          </div>
          <MessageForm
            connectionStatus={status}
            usage={usage}
            onCampaign={() => setCampaignRefresh((value) => value + 1)}
            onScheduled={() => setScheduleRefresh((value) => value + 1)}
          />
        </div>
        <CampaignList refreshToken={campaignRefresh} />
      </main>
    </div>
  );
}
