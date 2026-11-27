import Link from "next/link";
import { cleanCategoryName } from "@/lib/category-display";
import { Worker } from "@/lib/data";
import { BookWorkerLink } from "./book-worker-link";
import { ProfessionalAvatar } from "./professional-avatar";
import { Icon } from "./simple-icons";
import { WorkerDistance } from "./worker-distance";

function formatExperience(value?: string) {
  const cleanValue = (value || "").trim();
  if (!cleanValue || cleanValue === "0") return "New expert";
  return cleanValue.toLowerCase().includes("year") ? cleanValue : `${cleanValue} years`;
}

export function WorkerCard({ worker, compact = false }: { worker: Worker; compact?: boolean }) {
  const hasReviews = worker.reviews > 0 && Number(worker.rating) > 0;
  const statusClass =
    worker.status === "Available Today"
      ? "status-available"
      : worker.status === "Busy"
        ? "status-busy"
        : "status-offline";
  return (
    <article className={`card relative flex flex-col p-4 transition hover:-translate-y-0.5 hover:shadow-card ${compact ? "" : "h-full"}`}>
      <div className="flex items-start gap-3">
        {worker.profilePhoto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            alt={worker.name}
            className="h-20 w-20 shrink-0 rounded-2xl border border-slate-200 object-cover object-top shadow-sm ring-4 ring-blue-50"
            decoding="async"
            loading="lazy"
            src={worker.profilePhoto}
          />
        ) : (
          <ProfessionalAvatar className="h-20 w-20 shrink-0" name={worker.name} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="break-words text-lg font-black leading-5 text-slate-950">
                <Link className="hover:text-brand-600 after:absolute after:inset-0 after:rounded-2xl after:content-['']" href={`/workers/${worker.id}`}>
                  {worker.name}
                </Link>
              </h3>
              <p className="mt-1 text-sm font-black text-slate-700">{cleanCategoryName(worker.skill)}</p>
              {worker.city ? <p className="text-sm font-semibold text-slate-600">{worker.city}</p> : null}
            </div>
            <span className={`status-pill shrink-0 whitespace-nowrap px-3 py-1 text-xs ${statusClass}`}>{worker.status}</span>
          </div>
          <p className="mt-1 text-sm leading-5 text-slate-500">Serving your area</p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {hasReviews ? (
              <Link className="relative z-10 flex items-center justify-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-black text-amber-700" href={`/workers/${worker.id}#reviews`}>
                <Icon className="h-4 w-4 fill-amber-400 text-amber-400" name="star" />
                {worker.rating} ({worker.reviews})
              </Link>
            ) : (
              <span className="rounded-full bg-slate-100 px-3 py-1 text-center text-xs font-black text-slate-600">Newly Joined</span>
            )}
            <span className="rounded-full bg-brand-50 px-3 py-1.5 text-center text-xs font-black text-brand-700">Trust Score {worker.trust}</span>
          </div>
        </div>
      </div>
      {!compact && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs text-slate-600">
            <span className="grid min-w-0 content-center rounded-xl bg-slate-50 px-2 py-2">
              <b className="block break-words text-slate-950">
                <WorkerDistance workerLatitude={worker.latitude} workerLongitude={worker.longitude} />
              </b>
              Distance
            </span>
            <span className="grid content-center rounded-xl bg-slate-50 px-2 py-2">
              <b className="block text-slate-950">{worker.jobs}</b>Jobs
              <span className="block">Completed</span>
            </span>
            <span className="grid content-center rounded-xl bg-slate-50 px-2 py-2">
              <b className="block text-slate-950">{formatExperience(worker.experience)}</b>Experience
            </span>
          </div>
          <div className="relative z-10 mt-4 grid grid-cols-2 gap-2">
            <BookWorkerLink className="btn-primary h-10 text-sm" workerId={worker.id}>
              Send Request
            </BookWorkerLink>
            <Link className="btn-outline h-10 text-sm" href={`/workers/${worker.id}`}>
              View Details
            </Link>
          </div>
        </>
      )}
    </article>
  );
}
