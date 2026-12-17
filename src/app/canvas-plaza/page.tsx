import type { Metadata } from "next";
import { listPlazaAction } from "@/presentation/actions/canvas-plaza";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";
import { getAuthSession } from "@/service/auth";
import { PlazaGallery } from "./plaza-gallery";

export const metadata: Metadata = { title: "Canvas Plaza · Scro", referrer: "no-referrer" };

export default async function CanvasPlazaPage() {
  // Keep the gallery usable if the first page needs a retry.
  const [session, initial] = await Promise.all([getAuthSession(), listPlazaAction().catch(() => null)]);
  return (
    <PolicyLayout>
      <PlazaGallery initial={initial} signedIn={Boolean(session)} />
    </PolicyLayout>
  );
}
