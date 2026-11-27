import "server-only";
import { unstable_cache } from "next/cache";
import { workers, type Worker } from "./data";
import { loadWorkerFromSupabase, loadWorkersFromSupabase } from "./supabase-flow";

function publicProfile(worker: Worker) {
  const { phone, whatsapp, profilePhoto, ...profile } = worker;
  const embeddedPhoto = profilePhoto && /^data:image\/(?:jpeg|png|webp|gif|avif);base64,/.test(profilePhoto);
  return {
    ...profile,
    profilePhoto: embeddedPhoto ? `/workers/${encodeURIComponent(worker.id)}/photo` : profilePhoto
  };
}

const cachedDirectory = unstable_cache(
  async () => (await loadWorkersFromSupabase()).map(publicProfile),
  ["public-worker-directory"],
  { revalidate: 60 }
);

export async function loadPublicWorkers() {
  return cachedDirectory().catch(() => workers.map(publicProfile));
}

export async function loadPublicWorker(workerId: string, includeStats = true) {
  const worker = await loadWorkerFromSupabase(workerId, includeStats);
  return worker ? publicProfile(worker) : null;
}
