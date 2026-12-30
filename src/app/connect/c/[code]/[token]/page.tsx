'use client';

import { useParams } from 'next/navigation';
import { ConnectInviteClient } from '@/components/connect/ConnectInviteClient';

export default function PersonalizedConnectClientPage() {
  const params = useParams<{ code: string; token: string }>();
  return (
    <ConnectInviteClient
      clientCode={params?.code ?? ''}
      token={params?.token ?? ''}
    />
  );
}
