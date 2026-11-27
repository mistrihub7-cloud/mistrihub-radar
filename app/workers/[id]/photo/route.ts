import { supabase } from "@/lib/supabase-client";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!supabase || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(params.id)) {
    return new Response(null, { status: 404 });
  }

  const { data, error } = await supabase.from("workers").select("profile_photo").eq("id", params.id).maybeSingle();
  if (error) return new Response(null, { status: 503 });
  const image = data?.profile_photo?.match(/^data:(image\/(?:jpeg|png|webp|gif|avif));base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!image) return new Response(null, { status: 404 });

  return new Response(Buffer.from(image[2], "base64"), {
    headers: {
      "Content-Type": image[1],
      "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=60",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
