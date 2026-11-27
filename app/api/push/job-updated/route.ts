import { NextResponse } from "next/server";
import { normalizePhone, sendPushToTokens, type PushTokenRow } from "@/lib/push-server";
import { supabaseServer } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

type JobUpdatedPayload = {
  jobId?: string;
  status?: string;
  actorRole?: "user" | "worker";
};

export async function POST(request: Request) {
  const payload = (await request.json().catch(() => ({}))) as JobUpdatedPayload;
  if (!payload.jobId || !payload.status) {
    return NextResponse.json({ ok: false, error: "Job ID and status required." }, { status: 400 });
  }
  if (!supabaseServer) return NextResponse.json({ ok: false, error: "Supabase server config missing." }, { status: 500 });

  const { data: job } = await supabaseServer.from("job_requests")
    .select("status,customer_phone,worker_id,service")
    .eq("id", payload.jobId)
    .maybeSingle();
  if (!job || job.status !== payload.status) return NextResponse.json({ skipped: true });

  const notifyWorker = job.status === "Quote Accepted" || (job.status === "Cancelled" && payload.actorRole === "user");
  const cleanCustomerPhone = normalizePhone(job.customer_phone);
  let tokens: string[] = [];

  if (!notifyWorker && cleanCustomerPhone) {
    const { data } = await supabaseServer.from("push_tokens").select("token,phone").eq("role", "user").ilike("phone", `%${cleanCustomerPhone}%`);
    tokens = ((data || []) as PushTokenRow[])
      .filter((row) => normalizePhone(row.phone) === cleanCustomerPhone)
      .map((row) => row.token);
  }

  if (notifyWorker && job.worker_id) {
    const { data } = await supabaseServer.from("push_tokens").select("token").eq("role", "worker").eq("worker_id", job.worker_id);
    tokens = ((data || []) as PushTokenRow[]).map((row) => row.token);
  }

  const result = await sendPushToTokens({
    tokens,
    title: "MistriHub.In job update",
    body: job.status === "Quote Accepted" ? `${job.service || "Your job"} booking confirmed.` : `${job.service || "Your job"} is now ${job.status}.`,
    url: `/jobs/${payload.jobId}`,
    jobId: payload.jobId
  });

  await supabaseServer.from("notification_logs").insert({
    request_id: payload.jobId,
    worker_id: job.worker_id || null,
    phone: cleanCustomerPhone || null,
    channel: "web_push",
    status: result.sent > 0 ? "sent" : "failed",
    error_message: result.sent > 0 ? null : result.reason || "No matching token or Firebase status push failed"
  });

  return NextResponse.json({ matched: tokens.length, ...result });
}
