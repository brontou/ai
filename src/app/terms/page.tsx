import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service — toolsmypro",
  description: "Terms governing use of the toolsmypro channel connection and API gateway service.",
};

export default function TermsOfServicePage() {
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
            <Link href="/privacy" className="hover:text-white">
              Privacy
            </Link>
          </nav>
        </header>

        <article className="space-y-6 text-sm leading-relaxed text-neutral-300">
          <div>
            <h1 className="text-2xl font-bold text-white">Terms of Service</h1>
            <p className="mt-1 text-xs text-neutral-500">Last updated: December 29, 2026</p>
          </div>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">1. Acceptance of Terms</h2>
            <p>
              By authorizing a YouTube channel or using an API key issued by toolsmypro, you agree
              to these Terms of Service and to the{" "}
              <a
                href="https://www.youtube.com/t/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="text-white underline decoration-white/30 underline-offset-4"
              >
                YouTube Terms of Service
              </a>
              .
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">2. Authorized Channels &amp; Responsibilities</h2>
            <p>
              You may only connect YouTube channels that you own or are explicitly authorized to
              manage. You are responsible for all content scheduled or published through your
              assigned API key and for complying with YouTube Community Guidelines and copyright
              laws.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">3. API Keys, Scopes &amp; Quotas</h2>
            <p>
              Each client key is strictly restricted to a single connected channel, assigned scope
              (read, schedule, or publish), daily/monthly usage quotas, and rate limits. Do not
              share your API key or invite link with unauthorized parties. We may suspend or revoke
              keys that violate these terms, abuse quotas, or expire.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">4. Service Availability</h2>
            <p>
              toolsmypro is provided &ldquo;as is&rdquo; without warranties of uninterrupted
              availability. External API changes or YouTube daily upload limits may temporarily
              affect scheduling or publishing.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">5. Termination</h2>
            <p>
              You may stop using the Service at any time by revoking access in your Google Account
              permissions. Upon account termination or expiration, API keys are deactivated and
              associated tokens can be removed upon request.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-white">6. Contact</h2>
            <p>
              Questions about these terms can be sent to:{" "}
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
