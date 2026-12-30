import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy — toolsmypro",
  description: "How toolsmypro collects, protects, and uses Google OAuth and YouTube API data.",
};

export default function PrivacyPolicyPage() {
  return (
    <main
      dir="ltr"
      lang="en"
      className="min-h-screen bg-[#0a0a0c] px-6 py-10 text-neutral-200"
    >
      <div className="mx-auto max-w-3xl space-y-8">
        <header className="flex items-center justify-between border-b border-white/[0.08] pb-5">
          <Link href="/" className="text-base font-bold tracking-tight text-white">
            toolsmypro
          </Link>
          <nav className="flex items-center gap-5 text-xs text-neutral-400">
            <Link href="/" className="hover:text-white">
              Home
            </Link>
            <Link href="/terms" className="hover:text-white">
              Terms
            </Link>
          </nav>
        </header>

        <article className="space-y-6 text-sm leading-relaxed text-neutral-300">
          <div>
            <h1 className="text-2xl font-bold text-white">Privacy Policy</h1>
            <p className="mt-1 text-xs text-neutral-500">Last updated: December 29, 2026</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">1. Overview</h2>
            <p>
              toolsmypro (&ldquo;we&rdquo;, &ldquo;our&rdquo;, or &ldquo;the Service&rdquo;) is a
              channel automation and API gateway platform. This Privacy Policy explains how we
              handle information when you authorize your YouTube channel through Google OAuth 2.0.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">2. Google &amp; YouTube Data Accessed</h2>
            <p>When you connect a channel, we request only the permissions needed to deliver the service:</p>
            <ul className="list-disc space-y-1.5 pl-5 text-neutral-300">
              <li>
                <span className="font-mono text-xs text-white">youtube.readonly</span>: to identify
                your connected YouTube channel ID and title so your account is isolated correctly.
              </li>
              <li>
                <span className="font-mono text-xs text-white">youtube.upload</span>: to upload or
                schedule videos strictly to the YouTube channel you authorized, based on your
                assigned plan and quota.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">3. How We Use &amp; Protect Data</h2>
            <p>
              OAuth refresh tokens are encrypted at rest using authenticated AES-256-GCM encryption
              and are strictly isolated per tenant channel. We never expose raw tokens in client
              browsers, logs, or API responses. We do not sell, rent, or transfer your Google user
              data to advertisers or data brokers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">4. Google API Services Limited Use</h2>
            <p>
              toolsmypro&apos;s use and transfer to any other app of information received from Google
              APIs will adhere to the{" "}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white underline decoration-white/30 underline-offset-4"
              >
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">5. Retention, Deletion &amp; Revocation</h2>
            <p>
              You may revoke toolsmypro&apos;s access to your YouTube channel at any time from your{" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white underline decoration-white/30 underline-offset-4"
              >
                Google Account Permissions
              </a>{" "}
              page. You can also request complete deletion of your connected channel record and
              encrypted credentials by emailing us below.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">6. Contact</h2>
            <p>
              For privacy questions or data deletion requests, contact:{" "}
              <a
                href="mailto:tawnatiyatawnatiya@gmail.com"
                className="text-white underline decoration-white/30 underline-offset-4"
              >
                tawnatiyatawnatiya@gmail.com
              </a>
            </p>
          </section>
        </article>
      </div>
    </main>
  );
}
