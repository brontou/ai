'use client';

import { useParams } from 'next/navigation';
import { ConnectInviteClient } from '@/components/connect/ConnectInviteClient';

export default function ConnectClientPage() {
  const params = useParams<{ token: string }>();
  return <ConnectInviteClient token={params?.token ?? ''} />;
}
