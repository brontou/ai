import type { Metadata } from 'next';
import { ClientPortalApp } from '@/components/portal/ClientPortalApp';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'بوابة إدارة القناة',
  robots: { index: false, follow: false },
};

export default async function ClientPortalPage({
  params,
}: {
  params: Promise<{ code: string; token: string }>;
}) {
  const { code, token } = await params;
  return <ClientPortalApp code={code} token={token} />;
}
