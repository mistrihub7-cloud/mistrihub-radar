"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { markJobAlertsRead } from "@/lib/alert-state";
import { cleanCategoryName } from "@/lib/category-display";
import { getMockAccount, getWorkerRegistration, type MockJobRequest } from "@/lib/mock-store";
import { getRecentlyCreatedJob, loadJobDispatchEvents, loadJobFromSupabase, updateJobInSupabase, type JobDispatchEvent } from "@/lib/supabase-flow";
import { ContactActions } from "./contact-actions";
import { JobChat } from "./job-chat";
import { JobReviewForm } from "./job-review-form";
import { Icon } from "./simple-icons";

const timeline = ["Accepted", "In Progress", "Completed"] as const;
const unlockedStatuses = ["Quote Accepted", "On The Way", "In Progress"];
const terminalStatuses = ["Completed", "Cancelled", "Declined", "Quote Rejected"];

function normalizeTimelineStatus(status: MockJobRequest["status"]) {
  if (status === "Quote Sent" || status === "Quote Accepted") return "Accepted";
  if (status === "On The Way") return "In Progress";
  if (status === "Quote Rejected" || status === "Declined") return "Cancelled";
  return status;
}

function displayStatus(status: MockJobRequest["status"]) {
  if (status === "Accepted") return "Accepted - Waiting User";
  if (status === "Quote Accepted") return "User Confirmed";
  if (status === "Quote Rejected") return "Declined";
  if (status === "Quote Sent") return "Accepted";
  if (status === "On The Way") return "In Progress";
  return status;
}

function nextWorkerStatus(status: MockJobRequest["status"]): MockJobRequest["status"] | null {
  if (status === "Requested" || status === "Need More Details") return "Accepted";
  if (status === "Quote Accepted" || status === "On The Way") return "In Progress";
  if (status === "In Progress") return "Completed";
  return null;
}

function formatCompletedDate(value?: string) {
  if (!value) return "Date not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function parseAlertNote(note: string) {
  const match = note.match(/(\d+)\s+matching professionals notified within\s+(\d+)\s+km/i);
  if (match) return { count: Number(match[1]), radius: Number(match[2]), selected: false };
  const selectedMatch = note.match(/(\d+)\s+selected professional notified/i);
  if (selectedMatch) return { count: Number(selectedMatch[1]), radius: 0, selected: true };
  return null;
}

function visibleAlertNote(note: string) {
  return note.replace(/\s*(?:WhatsApp|(?:browser|web) push) sent\s*:\s*\d+\.?/gi, "").trim();
}

function formatCountdown(remainingMs: number) {
  if (remainingMs <= 0) return "";
  const seconds = Math.ceil(remainingMs / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const leftoverSeconds = seconds % 60;
  return leftoverSeconds ? `${minutes}m ${leftoverSeconds}s` : `${minutes}m`;
}

function requestPlan(job: MockJobRequest, alertEvents: JobDispatchEvent[] = []) {
  const directProfileRequest = alertEvents.some((event) => event.status.toLowerCase().includes("selected professional alert")) || Boolean(job.workerId && job.status === "Requested");
  if (directProfileRequest) {
    return [
      { minute: 0, radius: 0, label: "Selected professional instant", statusNeedle: "Selected professional alert", admin: false },
      { minute: 2, radius: 10, label: "10 km", statusNeedle: "Direct fallback 10km alert", admin: false },
      { minute: 5, radius: 15, label: "15 km", statusNeedle: "Direct fallback 15km alert", admin: false },
      { minute: 10, radius: 20, label: "20 km + admin", statusNeedle: "Direct fallback 20km admin alert", admin: true }
    ];
  }

  if (job.urgency === "Emergency") {
    return [
      { minute: 0, radius: 15, label: "15 km instant", statusNeedle: "Emergency 15km alert", admin: false },
      { minute: 2, radius: 20, label: "20 km + admin", statusNeedle: "Emergency 20km admin alert", admin: true }
    ];
  }

  if (job.urgency === "Urgent") {
    return [
      { minute: 0, radius: 10, label: "10 km instant", statusNeedle: "Urgent 10km alert", admin: false },
      { minute: 2, radius: 15, label: "15 km", statusNeedle: "Urgent 15km alert", admin: false },
      { minute: 5, radius: 20, label: "20 km + admin", statusNeedle: "Urgent 20km admin alert", admin: true }
    ];
  }

  return [
    { minute: 0, radius: 5, label: "5 km instant", statusNeedle: "Initial 5km alert", admin: false },
    { minute: 2, radius: 10, label: "10 km", statusNeedle: "Retry 10km alert", admin: false },
    { minute: 5, radius: 15, label: "15 km", statusNeedle: "Retry 15km alert", admin: false },
    { minute: 10, radius: 20, label: "20 km + admin", statusNeedle: "Retry 20km alert", admin: true }
  ];
}

function DispatchStatusCard({ events, job }: { events: JobDispatchEvent[]; job: MockJobRequest }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const alertEvents = events.filter((event) => event.status.toLowerCase().includes("alert"));
  const latestAlert = alertEvents[alertEvents.length - 1];
  const latestInfo = latestAlert ? parseAlertNote(latestAlert.note) : null;
  const isOpen = ["Requested", "Need More Details", "Accepted", "Quote Sent"].includes(job.status);
  const isAccepted = job.status === "Accepted";
  const confirmed = unlockedStatuses.includes(job.status);
  const plan = requestPlan(job, alertEvents);
  const completedWave = (needle: string) => alertEvents.some((event) => event.status.toLowerCase().includes(needle.toLowerCase()));
  const nextWave = plan.find((wave) => !completedWave(wave.statusNeedle));
  const nextWaveRemaining = nextWave ? new Date(job.createdAt).getTime() + nextWave.minute * 60000 - now : 0;
  const nextWaveCountdown = nextWave ? formatCountdown(nextWaveRemaining) : "";
  const totalNotified = alertEvents.reduce((sum, event) => sum + (parseAlertNote(event.note)?.count || 0), 0);
  const latestRadiusLabel = latestInfo?.selected
    ? "selected professional"
    : latestInfo
      ? `${latestInfo.radius} km`
      : plan[0]?.label || "nearby";

  return (
    <div className="card scroll-mt-24 border-brand-100 bg-gradient-to-br from-brand-50 to-white p-5" id="live-feed">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-600 text-white">
          <Icon className="h-6 w-6" name="bell" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase tracking-wide text-brand-600">Live request status</p>
          <h2 className="mt-1 text-lg font-black text-slate-950">
            {confirmed ? "Booking confirmed" : isAccepted ? "Professional accepted" : "Searching nearby professionals"}
          </h2>
          <div className="mt-4 grid gap-2 text-sm font-bold text-slate-700 sm:grid-cols-3">
            <span className="rounded-2xl bg-white p-3 shadow-sm">
              <b className="block text-slate-950">Searching</b>
              Nearby matching category
            </span>
            <span className="rounded-2xl bg-white p-3 shadow-sm">
              <b className="block text-slate-950">Professionals Notified</b>
              {totalNotified ? `${totalNotified} total, latest ${latestRadiusLabel}` : "Sending first alert"}
            </span>
            <span className="rounded-2xl bg-white p-3 shadow-sm">
              <b className="block text-slate-950">{isOpen ? "Waiting Response" : "Response received"}</b>
              {isOpen ? "We are still checking" : displayStatus(job.status)}
            </span>
          </div>
          <div className="mt-4 space-y-2">
            {plan.map((wave) => {
              const done = completedWave(wave.statusNeedle);
              const remaining = new Date(job.createdAt).getTime() + wave.minute * 60000 - now;
              const active = !done && remaining <= 0 && isOpen;
              return (
                <div className="flex items-center gap-3 rounded-2xl bg-white p-3 text-sm shadow-sm" key={wave.statusNeedle}>
                  <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-black ${done ? "bg-emerald-600 text-white" : active ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-600"}`}>
                    {done ? "✓" : active ? "!" : wave.minute}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-black text-slate-950">{wave.label}</p>
                    <p className="text-xs font-bold text-slate-500">
                      {done ? "Alert sent" : active ? "Checking now" : `Next in ${formatCountdown(remaining)}`}
                      {wave.admin ? " - admin also alerted" : ""}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          {isOpen ? (
            <p className="mt-3 rounded-2xl bg-white p-3 text-xs font-black leading-5 text-brand-700 shadow-sm">
              {nextWave
                ? `No response mila to next alert ${nextWave.label}${nextWaveCountdown ? ` in ${nextWaveCountdown}` : " checking now"}.`
                : "Maximum nearby range notify ho chuka hai. Admin support bhi check karega."}
            </p>
          ) : null}
          {alertEvents.length ? (
            <div className="mt-4 rounded-2xl bg-slate-950 p-3 text-xs font-bold leading-5 text-white">
              <p className="font-black text-blue-200">Alert feed</p>
              <div className="mt-2 space-y-2">
                {alertEvents.slice(-4).reverse().map((event) => (
                  <p key={`${event.status}-${event.createdAt}`}>
                    <span className="text-blue-200">{event.status}:</span> {visibleAlertNote(event.note)}
                  </p>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function JobTrackingClient({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<MockJobRequest | null>(null);
  const [dispatchEvents, setDispatchEvents] = useState<JobDispatchEvent[]>([]);
  const [isWorkerMode, setIsWorkerMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedPhoto, setSelectedPhoto] = useState("");
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState("");
  const statusRequest = useRef(false);
  const jobRevision = useRef(0);
  const previousStatus = useRef<MockJobRequest["status"]>();
  const displayedJobId = job?.id;
  const jobStatus = job?.status;
  const workerId = job?.workerId;
  const userNeedsToConfirmWorker = !isWorkerMode && jobStatus === "Accepted" && Boolean(workerId);

  useEffect(() => {
    if (!displayedJobId || isWorkerMode || !jobStatus || !["Requested", "Need More Details", "Quote Sent"].includes(jobStatus) || window.location.hash !== "#live-feed") return;
    const scrollToFeed = () => {
      document.getElementById("live-feed")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    const firstTimer = window.setTimeout(scrollToFeed, 150);
    const secondTimer = window.setTimeout(scrollToFeed, 650);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearTimeout(secondTimer);
    };
  }, [displayedJobId, jobStatus, isWorkerMode]);

  useEffect(() => {
    if (!userNeedsToConfirmWorker) return;
    document.getElementById("booking-confirmation")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [userNeedsToConfirmWorker, workerId]);

  useEffect(() => {
    if (!isWorkerMode && jobStatus === "Quote Accepted" && previousStatus.current === "Accepted") {
      document.getElementById("unlocked-contact")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    previousStatus.current = jobStatus;
  }, [jobStatus, isWorkerMode]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let isTerminal = false;
    const workerMode = getMockAccount()?.role === "worker";
    setIsWorkerMode(workerMode);
    const savedJob = workerMode ? null : getRecentlyCreatedJob(jobId);
    if (savedJob) setJob(savedJob);
    setLoading(!savedJob);

    async function loadJob(initial = false) {
      if (inFlight || isTerminal || statusRequest.current) return;
      const revision = jobRevision.current;
      inFlight = true;
      try {
        const nextJob = await loadJobFromSupabase(jobId);
        if (cancelled || revision !== jobRevision.current) return;
        if (nextJob || !savedJob) setJob(nextJob);
        if (initial && nextJob) markJobAlertsRead(getMockAccount(), [nextJob], getWorkerRegistration());
        isTerminal = Boolean(nextJob && terminalStatuses.includes(nextJob.status));
        if (nextJob && !workerMode && !isTerminal) {
          if (initial) setLoading(false);
          const events = await loadJobDispatchEvents(jobId);
          if (!cancelled && revision === jobRevision.current) setDispatchEvents(events);
        }
      } catch {
        // Leave the current tracking state visible until the next successful poll.
      } finally {
        inFlight = false;
        if (!cancelled && initial) setLoading(false);
      }
    }

    void loadJob(true);
    const timer = window.setInterval(() => void loadJob(), 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [jobId]);

  useEffect(() => {
    if (isWorkerMode || !jobStatus || !["Requested", "Need More Details", "Accepted", "Quote Sent"].includes(jobStatus)) return;
    let cancelled = false;
    let inFlight = false;

    async function triggerRetryWave() {
      if (inFlight || getMockAccount()?.role === "worker") return;
      inFlight = true;
      try {
        const latestJob = await loadJobFromSupabase(jobId);
        if (!latestJob || !["Requested", "Need More Details", "Accepted", "Quote Sent"].includes(latestJob.status)) return;
        await fetch("/api/notifications/retry-job", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId })
        }).catch(() => null);
        const events = await loadJobDispatchEvents(jobId);
        if (!cancelled) setDispatchEvents(events);
      } finally {
        inFlight = false;
      }
    }

    const firstRun = window.setTimeout(triggerRetryWave, 12000);
    const timer = window.setInterval(triggerRetryWave, 30000);
    return () => {
      cancelled = true;
      window.clearTimeout(firstRun);
      window.clearInterval(timer);
    };
  }, [jobId, jobStatus, isWorkerMode]);

  if (loading) {
    return <div className="card p-6 text-center text-sm font-bold text-slate-500">Loading job...</div>;
  }

  if (!job) {
    return (
      <div className="card p-6 text-center">
        <h1 className="text-2xl font-black">Job not found</h1>
        <p className="mt-2 text-sm text-slate-600">This job was not found in the current booking records.</p>
        <Link className="btn-outline mx-auto mt-5 max-w-xs" href="/jobs">Back to Jobs</Link>
      </div>
    );
  }

  const timelineStatus = normalizeTimelineStatus(job.status);
  const serviceLabel = cleanCategoryName(job.service);
  const contactStatusUnlocked = unlockedStatuses.includes(job.status);
  const currentWorkerProfile = isWorkerMode ? getWorkerRegistration() : null;
  const acceptedByAnotherWorker = Boolean(isWorkerMode && job.workerId && currentWorkerProfile?.id && job.workerId !== currentWorkerProfile.id);
  const acceptedByThisWorker = Boolean(isWorkerMode && currentWorkerProfile?.id && job.workerId === currentWorkerProfile.id);
  const canWorkerControl = Boolean(isWorkerMode && currentWorkerProfile?.id && !acceptedByAnotherWorker && (!job.workerId || acceptedByThisWorker));
  const canSeeTimeline = !acceptedByAnotherWorker;
  const contactUnlocked = contactStatusUnlocked && (isWorkerMode ? acceptedByThisWorker : Boolean(job.workerId));
  const contactPhone = contactUnlocked ? (isWorkerMode ? job.customerPhone : job.workerPhone) : undefined;
  const nextStatus = nextWorkerStatus(job.status);
  const lockedWorkerId = job.workerId || undefined;
  const account = getMockAccount();
  const customerPhone = job.customerPhone?.replace(/\D/g, "").slice(-10);
  const isCustomer = !isWorkerMode && Boolean(account && (customerPhone
    ? account.phone.replace(/\D/g, "").slice(-10) === customerPhone
    : job.customerName?.trim().toLowerCase() === account.name.trim().toLowerCase()));
  const canCancel = !terminalStatuses.includes(job.status)
    && (isCustomer || acceptedByThisWorker && !["Requested", "Need More Details"].includes(job.status));
  const timelineSteps = timelineStatus === "Cancelled" ? [...timeline.slice(0, 2), "Cancelled"] : [...timeline];
  const showLiveFeed = !isWorkerMode && !terminalStatuses.includes(job.status);
  const cancelButton = canCancel ? (
    <button className="btn-outline h-11 border-red-500 text-sm text-red-600" disabled={savingStatus} onClick={() => setStatus("Cancelled")} type="button">
      Cancel Request
    </button>
  ) : null;
  const chatDisabledReason =
    job.status === "Completed"
      ? "Job completed ho chuka hai. Chat aur contact ab locked hai."
      : job.status === "Cancelled"
        ? "Job cancelled ho chuka hai. Chat aur contact ab locked hai."
        : job.status === "Declined" || job.status === "Quote Rejected"
          ? "Job declined ho chuka hai. Chat aur contact ab locked hai."
          : acceptedByAnotherWorker
            ? contactStatusUnlocked
              ? "User ne is job ke liye dusre professional ko hire kar liya hai. Is job par ab chat/status action band hai."
              : "Dusre professional ne request accept kiya hai. User confirmation pending hai, isliye aapka action abhi locked hai."
            : undefined;

  async function setStatus(status: MockJobRequest["status"]) {
    if (!job || statusRequest.current) return;
    if (status === "Cancelled" && (!canCancel || !window.confirm("Cancel this booking?"))) return;
    if (status === "Quote Accepted" && !isCustomer) return;
    statusRequest.current = true;
    jobRevision.current += 1;
    setSavingStatus(true);
    setStatusError("");
    const workerProfile = status === "Accepted" && isWorkerMode ? getWorkerRegistration() : null;
    const update: Partial<MockJobRequest> = {
      status,
      ...(status === "Completed" ? { completedAt: new Date().toISOString() } : {}),
      ...(workerProfile && (!job.workerId || job.workerId === workerProfile.id)
        ? { workerId: workerProfile.id, workerName: workerProfile.name, workerPhone: workerProfile.phone }
        : {})
    };
    try {
      const nextJob = await updateJobInSupabase(job.id, update, job.status);
      if (!nextJob) throw new Error("Status save failed");
      setJob(nextJob);
      if (nextJob.status !== status) {
        setStatusError("Booking status change ho gaya. Naya status check karke dobara try karo.");
      }
    } catch {
      setStatusError("Status save nahi hua. Dobara try karo.");
    } finally {
      statusRequest.current = false;
      setSavingStatus(false);
    }
  }

  return (
    <div className="grid gap-5 md:grid-cols-[1fr_0.75fr]">
      <div className="space-y-5">
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="break-words text-sm font-black text-brand-600">Job Request ID: {job.id}</h1>
            </div>
            <span className="status-pill bg-blue-50 text-brand-600">{displayStatus(job.status)}</span>
          </div>
          <details className="group mt-3">
            <summary className="w-fit cursor-pointer text-sm font-black text-brand-600">
              <span className="group-open:hidden">See more</span>
              <span className="hidden group-open:inline">See less</span>
            </summary>
            <h2 className="mt-3 text-2xl font-black">{serviceLabel} Request</h2>
            <p className="mt-1 text-sm text-slate-500">{job.workerName}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                ["Problem", job.problem],
                ["Urgency", job.urgency],
                ["Location", job.area],
                ["Preferred date", job.preferredDate || "Not selected"],
                ...(job.preferredTime ? [["Preferred time", job.preferredTime]] : []),
                ...(job.status === "Completed" ? [["Completed on", formatCompletedDate(job.completedAt)]] : [])
              ].map(([label, value]) => (
                <div className="rounded-2xl bg-slate-50 p-3" key={label}>
                  <p className="text-xs font-bold text-slate-500">{label}</p>
                  <p className="mt-1 font-black">{value}</p>
                </div>
              ))}
            </div>
            {job.photoPreview || job.photoPreview2 ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {[job.photoPreview, job.photoPreview2].filter(Boolean).map((photo, index) => (
                  <button className="block text-left" key={photo} onClick={() => setSelectedPhoto(photo || "")} type="button">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img alt={`Problem upload ${index + 1}`} className="h-44 w-full rounded-2xl object-cover transition hover:scale-[1.01]" src={photo} />
                  </button>
                ))}
              </div>
            ) : null}
          </details>
        </div>

        {showLiveFeed ? <DispatchStatusCard events={dispatchEvents} job={job} /> : null}

        {userNeedsToConfirmWorker && isCustomer ? (
          <div className="scroll-mt-24 rounded-2xl border-2 border-brand-200 bg-white p-4 shadow-card" id="booking-confirmation">
            <div className="flex items-start gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700">
                <Icon className="h-6 w-6" name="check" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black uppercase tracking-wide text-brand-600">Action needed</p>
                <h2 className="mt-1 text-lg font-black text-slate-950">{job.workerName} accepted your request</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">
                  Chat mein price, timing aur work details confirm karke booking final karo. Contact number confirmation ke baad unlock hoga.
                </p>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <button className="btn-primary h-11 text-sm" disabled={savingStatus} onClick={() => setStatus("Quote Accepted")} type="button">
                    Confirm This Professional
                  </button>
                  {cancelButton}
                </div>
                {statusError ? <p className="mt-2 text-sm font-bold text-red-600" role="alert">{statusError}</p> : null}
              </div>
            </div>
          </div>
        ) : null}

        <JobChat disabledReason={chatDisabledReason} jobId={job.id} lockedWorkerId={lockedWorkerId} worker={{ id: job.workerId, name: job.workerName }} />
        <JobReviewForm job={job} />
      </div>

      <aside className="space-y-5">
        <div className="scroll-mt-24" id="unlocked-contact">
          <ContactActions phone={contactPhone} unlocked={contactUnlocked} />
        </div>
        {isWorkerMode && acceptedByAnotherWorker ? (
          <div className="card p-4">
            <h2 className="font-black">{contactStatusUnlocked ? "Job already hired" : "User confirmation pending"}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {contactStatusUnlocked
                ? "User ne is job ke liye dusre professional ko hire kar liya hai. Aapka contact locked rahega aur status control yahan nahi dikhega."
                : "Ek professional ne request accept kiya hai. User confirm karega tabhi booking final hogi."}
            </p>
          </div>
        ) : isWorkerMode ? (
          <div className="card p-4">
            <h2 className="font-black">Professional status controls</h2>
            <div className="mt-3 grid gap-2">
              {canWorkerControl && nextStatus ? (
                <button className="btn-primary h-10 text-sm" disabled={savingStatus} onClick={() => setStatus(nextStatus)} type="button">
                  Mark {nextStatus}
                </button>
              ) : (
                <p className="rounded-2xl bg-slate-50 p-3 text-sm font-bold text-slate-600">
                  {job.status === "Completed"
                    ? "Job completed. No more status action needed."
                    : job.status === "Accepted"
                      ? "Aapne job accept kar liya hai. User confirmation ke baad contact unlock hoga aur next step active hoga."
                      : "No next action available."}
                </p>
              )}
              {cancelButton}
              {statusError ? <p className="text-sm font-bold text-red-600" role="alert">{statusError}</p> : null}
            </div>
          </div>
        ) : !userNeedsToConfirmWorker && (contactStatusUnlocked || canCancel || statusError) ? (
          <div className="card p-4">
            {contactStatusUnlocked ? (
              <>
                <h2 className="font-black">Booking confirmed</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Aapne professional confirm kar diya hai. Contact unlock ho chuka hai aur job tracking active hai.
                </p>
              </>
            ) : null}
            {canCancel || statusError ? (
              <div className="mt-2 grid gap-2">
                {cancelButton}
                {statusError ? <p className="text-sm font-bold text-red-600" role="alert">{statusError}</p> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {canSeeTimeline ? (
          <div className="card p-5">
            <h2 className="font-black">Status timeline</h2>
            <div className="relative ml-2 mt-5 space-y-5">
              {timelineSteps.map((item) => {
                const active = item === timelineStatus;
                const done = timelineStatus !== "Cancelled" && timelineSteps.indexOf(item) < timelineSteps.indexOf(timelineStatus);
                return (
                  <div className="flex gap-3" key={item}>
                    <span className={`mt-1 grid h-5 w-5 place-items-center rounded-full text-white ${active ? "bg-brand-600" : done ? "bg-emerald-600" : "bg-slate-300"}`}>
                      {done ? <Icon className="h-3 w-3" name="check" /> : null}
                    </span>
                    <span className="font-bold">{item}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </aside>
      {selectedPhoto ? (
        <button className="fixed inset-0 z-[80] grid bg-slate-950/80 p-4" onClick={() => setSelectedPhoto("")} type="button">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="Problem upload preview" className="m-auto max-h-[86vh] max-w-full rounded-2xl object-contain shadow-card" src={selectedPhoto} />
          <span className="mt-3 text-center text-sm font-black text-white">Tap anywhere to close</span>
        </button>
      ) : null}
    </div>
  );
}
