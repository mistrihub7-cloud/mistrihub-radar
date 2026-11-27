import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePhone } from "@/lib/push-server";
import { supabaseServer } from "@/lib/supabase-server";

const accountColumns = "id,full_name,phone,email";
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type AccountRow = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
};

function accountResponse(row: AccountRow | null) {
  return NextResponse.json({
    account: row && { id: row.id, role: "user", name: row.full_name, phone: row.phone || "", email: row.email || undefined }
  });
}

async function findProfile(db: SupabaseClient, phone: string, email: string) {
  const profiles = () => db.from("profiles").select(accountColumns).eq("role", "user");
  const byPhone = phone ? await profiles().eq("phone", phone).limit(1).maybeSingle() : null;
  if (byPhone?.error) throw byPhone.error;
  if (byPhone?.data || !email) return byPhone?.data || null;
  const byEmail = await profiles().ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1).maybeSingle();
  if (byEmail.error) throw byEmail.error;
  return byEmail.data;
}

async function saveProfile(db: SupabaseClient, name: string, phone: string, email: string, existingId?: string) {
  let id = existingId;
  if (!id) {
    const authPhone = phone ? `+91${phone}` : undefined;
    // The public app does not verify numbers or addresses during signup.
    const auth = await db.auth.admin.createUser({
      phone: authPhone,
      email: email || undefined,
      phone_confirm: false,
      email_confirm: false,
      app_metadata: { mistrihub_web_user: true }
    });
    id = auth.data.user?.id;
    if (!id && auth.error && ["email_exists", "phone_exists", "user_already_exists"].includes(auth.error.code || "")) {
      const existing = await findProfile(db, phone, email);
      if (existing) return existing;
      let page: number | null = 1;
      while (page && !id) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 100 });
        if (error) throw error;
        const user = data.users.find((item) => item.app_metadata.mistrihub_web_user === true
          && (authPhone ? normalizePhone(item.phone) === phone : item.email?.toLowerCase() === email));
        id = user?.id;
        page = data.nextPage;
      }
    }
    if (!id) throw auth.error || new Error("Account identity could not be created.");
  }

  const { data, error } = await db.from("profiles")
    .upsert({ id, full_name: name, phone: phone || null, email: email || null, role: "user" })
    .select(accountColumns)
    .single();
  if (error) throw error;
  return data;
}

export async function POST(request: Request) {
  const db = supabaseServer;
  if (!db || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "Account service unavailable." }, { status: 503 });
  }

  const payload = await request.json().catch(() => null);
  const phone = typeof payload?.phone === "string" ? normalizePhone(payload.phone) : "";
  const email = typeof payload?.email === "string" ? payload.email.trim().toLowerCase() : "";
  const name = typeof payload?.name === "string" ? payload.name.trim() : "";
  if ((phone && phone.length !== 10) || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) || (!phone && !email)) {
    return NextResponse.json({ error: "Valid mobile number or email required." }, { status: 400 });
  }
  if (payload.action !== "lookup" && (payload.action !== "save" || !name || name.length > 200)) {
    return NextResponse.json({ error: "Valid profile details required." }, { status: 400 });
  }

  try {
    const existing = await findProfile(db, phone, email);
    if (payload.action === "lookup") {
      if (existing || !phone) return accountResponse(existing);

      // Older signups may only be recorded as a booking contact.
      const pattern = `${phone.split("").join("[^0-9]*")}[^0-9]*$`;
      const { data, error } = await db.from("job_requests")
        .select("customer_name")
        .filter("customer_phone", "match", pattern)
        .not("customer_name", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      const bookedName = data?.customer_name?.trim();
      return accountResponse(bookedName ? await saveProfile(db, bookedName, phone, "") : null);
    }

    const id = typeof payload.id === "string" && uuidPattern.test(payload.id) ? payload.id : "";
    if (existing && existing.id !== id) return accountResponse(existing);
    if (id && !existing) {
      const { data, error } = await db.from("profiles").select("id").eq("id", id).eq("role", "user").maybeSingle();
      if (error) throw error;
      return accountResponse(await saveProfile(db, name, phone, email, data?.id));
    }
    return accountResponse(await saveProfile(db, name, phone, email, existing?.id));
  } catch {
    return NextResponse.json({ error: "Account service temporarily unavailable." }, { status: 503 });
  }
}
