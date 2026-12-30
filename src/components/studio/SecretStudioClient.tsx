'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import StudioApp from './StudioApp';
import { OwnerLoginGate } from './OwnerLoginGate';

interface SecretStudioClientProps {
  initialAuthenticated: boolean;
  initialNeedsSetup: boolean;
}

export function SecretStudioClient({
  initialAuthenticated,
  initialNeedsSetup,
}: SecretStudioClientProps) {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);

  if (!authenticated) {
    return (
      <OwnerLoginGate
        initialNeedsSetup={initialNeedsSetup}
        onAuthenticated={() => {
          setAuthenticated(true);
          router.refresh();
        }}
      />
    );
  }

  return <StudioApp />;
}
