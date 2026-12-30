import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "YouTube Channel Connect",
  description: "Secure single-use channel connection link.",
  robots: { index: false, follow: false },
};

export default function ConnectLayout({ children }: { children: React.ReactNode }) {
  return children;
}
