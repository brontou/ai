import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "toolsmypro — YouTube Channel Connection & API Gateway",
  description:
    "toolsmypro lets authorized creators securely connect their YouTube channel via Google OAuth to manage scheduled publishing through scoped API keys.",
};

export default function PublicHomePage() {
  return (
    <main
      dir="ltr"
      lang="en"
      className="flex min-h-screen flex-col justify-between bg-[#0a0a0c] px-6 py-10 text-neutral-200"
    >
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-6 border-b border-white/[0.08] pb-5">
        <Link href="/" className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          toolsmypro
        </Link>
        <nav className="flex items-center gap-6 text-xs font-medium text-neutral-400">
          <Link href="/privacy" className="transition hover:text-white whitespace-nowrap shrink-0">
            Privacy Policy
          </Link>
          <Link href="/terms" className="transition hover:text-white whitespace-nowrap shrink-0">
            Terms of Service
          </Link>
        </nav>
      </header>

      <section className="mx-auto my-16 w-full max-w-2xl space-y-6">
        <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl [text-wrap:balance]">
          Secure YouTube channel access for automated publishing
        </h1>
        <p className="text-sm leading-relaxed text-neutral-400 sm:text-base">
          toolsmypro provides an isolated API gateway that allows invited creators to authorize
          their own YouTube channel using Google OAuth 2.0. Access credentials are encrypted at
          rest and scoped strictly to each creator&apos;s own channel and assigned quota.
        </p>

        <div className="grid grid-cols-1 gap-6 border-t border-white/[0.08] pt-6 sm:grid-cols-3">
          <div>
            <h2 className="text-xs font-semibold text-white">01. Single-use invite</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">
              Creators receive a private, expiring link dedicated to connecting one channel.
            </p>
          </div>
          <div>
            <h2 className="text-xs font-semibold text-white">02. Scoped API keys</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">
              Permissions are strictly isolated to read, schedule, or publish on that channel only.
            </p>
          </div>
          <div>
            <h2 className="text-xs font-semibold text-white">03. Revoke anytime</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-400">
              Disconnect instantly inside your Google Account permissions whenever you choose.
            </p>
          </div>
        </div>

        <p className="border-t border-white/[0.08] pt-5 text-xs text-neutral-500">
          Authorized access only. For onboarding or support, contact{" "}
          <a
            href="mailto:tawnatiyatawnatiya@gmail.com"
            className="text-neutral-300 underline decoration-white/20 underline-offset-4 hover:text-white"
          >
            tawnatiyatawnatiya@gmail.com
          </a>
          .
        </p>
      </section>

      <footer className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-5 text-xs text-neutral-500">
        <span>© {new Date().getFullYear()} toolsmypro</span>
        <div className="flex items-center gap-4">
          <Link href="/privacy" className="hover:text-neutral-300">
            Privacy Policy
          </Link>
          <Link href="/terms" className="hover:text-neutral-300">
            Terms of Service
          </Link>
          <a href="mailto:tawnatiyatawnatiya@gmail.com" className="hover:text-neutral-300">
            Contact
          </a>
        </div>
      </footer>
    </main>
  );
}
