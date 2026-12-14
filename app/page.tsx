"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { MessageForm } from "@/components/MessageForm";
import { MessageStatus } from "@/components/MessageStatus";
import { ScheduledMessages } from "@/components/ScheduledMessages";
import { WhatsAppConnection } from "@/components/WhatsAppConnection";
import type { SendCampaign, WhatsAppStatus } from "@/lib/types";

const noSubscription = () => () => {};

export default function Home() {
  // The desktop app has no password, so it has nothing to sign out of. The server
  // cannot tell, so it renders the button and the window hides it after loading.
  const isDesktopApp = useSyncExternalStore(
    noSubscription,
    () => navigator.userAgent.includes("Electron"),
    () => false,
  );
  const [status, setStatus] = useState<WhatsAppStatus>("DISCONNECTED");
  const [campaign, setCampaign] = useState<SendCampaign | null>(null);
  const [scheduleRefresh, setScheduleRefresh] = useState(0);
  const handleStatus = useCallback((next: WhatsAppStatus) => setStatus(next), []);

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-10 sm:px-8">
      <header className="relative mb-9">
        {!isDesktopApp && <button
          type="button"
          onClick={async () => {
            await fetch("/api/auth/logout", { method: "POST" });
            window.location.replace("/login");
          }}
          className="absolute right-0 top-0 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50"
        >
          Sign out
        </button>}
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-emerald-700">Local demo</p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight sm:text-5xl">WhatsApp Campaign</h1>
        <p className="mt-3 max-w-2xl text-slate-600">Connect your WhatsApp account and send a reminder to an expected, consenting recipient.</p>
      </header>
      <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <WhatsAppConnection onStatus={handleStatus} />
        <MessageForm connectionStatus={status} onCampaign={setCampaign} onScheduled={() => setScheduleRefresh((value) => value + 1)} />
      </div>
      {campaign && <div className="mt-6"><MessageStatus campaign={campaign} /></div>}
      <ScheduledMessages refreshToken={scheduleRefresh} />
    </main>
  );
}
