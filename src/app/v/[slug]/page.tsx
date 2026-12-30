import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getAdminAuthStatus } from "@/lib/saas-auth";
import { getOwnerStudioSecretSlug } from "@/lib/saas-config";
import {
  OWNER_COOKIE_NAME,
  type SignedSessionPayload,
  safeEqualStr,
  verifyHmacToken,
} from "@/lib/saas-crypto";
import { SecretStudioClient } from "@/components/studio/SecretStudioClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "GTA 6 Vibes AI Studio",
  description: "Private studio workspace.",
  robots: { index: false, follow: false },
};

export default async function SecretStudioPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const expected = await getOwnerStudioSecretSlug();
  if (!slug || !safeEqualStr(slug, expected.slug)) {
    notFound();
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(OWNER_COOKIE_NAME)?.value ?? null;
  const session = verifyHmacToken<SignedSessionPayload>(token);
  const authenticated = Boolean(session && session.role === "admin");

  const status = await getAdminAuthStatus();

  return (
    <SecretStudioClient
      initialAuthenticated={authenticated}
      initialNeedsSetup={status.source === "none"}
    />
  );
}
