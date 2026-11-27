import { NextResponse } from "next/server";
import { normalizePhone, sendPushToTokens, type PushTokenRow } from "@/lib/push-server";
import { supabaseServer } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const RESPONSE_WINDOW_MS = 30_000;

export async function POST(request: Request) {
  const { messageId } = await request.json().catch(() => ({})) || {};
  if (typeof messageId !== "string" || !messageId) return NextResponse.json({ error: "Message ID required." }, { status: 400 });
  if (!supabaseServer) return NextResponse.json({ ok: false, error: "Supabase server config missing." }, { status: 500 });

  const { data: message } = await supabaseServer
    .from("request_messages")
    .select("id,job_id,worker_id,sender_role,sender_name,created_at")
    .eq("id", messageId)
    .maybeSingle();
  const sentAt = Date.parse(message?.created_at || "");
  const age = Date.now() - sentAt;
  if (!message?.job_id || !["user", "worker"].includes(message.sender_role) || !Number.isFinite(age) || age > RESPONSE_WINDOW_MS) {
    return NextResponse.json({ skipped: true });
  }

  await new Promise((resolve) => setTimeout(resolve, Math.max(0, RESPONSE_WINDOW_MS - age)));

  const conversation = supabaseServer
    .from("request_messages")
    .select("id")
    .eq("job_id", message.job_id);
  const latestMessage = message.worker_id ? conversation.eq("worker_id", message.worker_id) : conversation.is("worker_id", null);
  const [latest, job] = await Promise.all([
    latestMessage.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle(),
    supabaseServer.from("job_requests").select("customer_phone,worker_id,status").eq("id", message.job_id).maybeSingle()
  ]);
  if (latest.data?.id !== message.id || !job.data || ["Completed", "Cancelled", "Declined", "Quote Rejected"].includes(job.data.status)) {
    return NextResponse.json({ skipped: true });
  }

  const workerId = message.worker_id || job.data.worker_id;
  if (job.data.worker_id && workerId !== job.data.worker_id) return NextResponse.json({ skipped: true });
  const cleanPhone = normalizePhone(job.data.customer_phone);
  let tokens: string[] = [];
  if (message.sender_role === "worker" && cleanPhone) {
    const { data } = await supabaseServer.from("push_tokens").select("token,phone").eq("role", "user").ilike("phone", `%${cleanPhone}%`);
    tokens = ((data || []) as PushTokenRow[]).filter((row) => normalizePhone(row.phone) === cleanPhone).map((row) => row.token);
  } else if (message.sender_role === "user" && workerId) {
    const { data } = await supabaseServer.from("push_tokens").select("token").eq("role", "worker").eq("worker_id", workerId);
    tokens = ((data || []) as PushTokenRow[]).map((row) => row.token);
  }

  const result = await sendPushToTokens({
    tokens,
    title: "New MistriHub.In chat message",
    body: `${message.sender_name || "MistriHub member"} is waiting for your reply.`,
    url: `/jobs/${message.job_id}#job-chat`,
    jobId: message.job_id,
    chatReminder: true
  });

  await supabaseServer.from("notification_logs").insert({
    request_id: message.job_id,
    worker_id: workerId || null,
    phone: cleanPhone || null,
    channel: "web_push",
    status: result.sent > 0 ? "sent" : "failed",
    error_message: result.sent > 0 ? null : result.reason || "No matching token or Firebase chat push failed"
  });

  return NextResponse.json({ matched: tokens.length, ...result });
}
