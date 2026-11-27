import { notFound } from "next/navigation";
import { BookingForm } from "@/components/booking-form";
import { MobileTopbar } from "@/components/mobile-topbar";
import { loadPublicWorker } from "@/lib/public-workers";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function WorkerBookingPage({ params }: { params: { workerId: string } }) {
  const worker = await loadPublicWorker(params.workerId, false);
  if (!worker) notFound();

  return (
    <main className="mobile-shell min-h-screen">
      <MobileTopbar back title="Book Expert" />
      <section className="container-page pb-8 pt-2 md:py-10">
        <div className="mx-auto max-w-3xl">
          <BookingForm initialService={worker.skill} worker={worker} />
        </div>
      </section>
    </main>
  );
}
