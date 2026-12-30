'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, XCircle } from 'lucide-react';

function ResultContent() {
  const sp = useSearchParams();
  const ok = sp.get('status') === 'ok';
  const channel = sp.get('channel') ?? '';
  const msg = sp.get('msg') ?? '';

  return (
    <div className="w-full max-w-md space-y-4 rounded-2xl border border-white/10 bg-[#120d1f] p-7 text-center shadow-2xl">
      {ok ? (
        <>
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
          <h1 className="text-lg font-extrabold text-white">تم ربط قناتك بنجاح</h1>
          <p className="text-sm text-white/65">
            {channel ? `تم ربط "${channel}" بشكل آمن ومشفّر.` : 'تم حفظ الربط بشكل آمن ومشفّر.'}
          </p>
          <p className="text-xs text-white/45">يمكنك إغلاق هذه الصفحة الآن والبدء باستعمال مفتاح MCP الخاص بك.</p>
        </>
      ) : (
        <>
          <XCircle className="mx-auto h-12 w-12 text-red-400" />
          <h1 className="text-lg font-extrabold text-white">تعذّر إكمال الربط</h1>
          <p className="text-sm text-red-200/90">{msg || 'حدث خطأ أثناء ربط القناة. اطلب رابطاً جديداً من المسؤول.'}</p>
        </>
      )}
    </div>
  );
}

export default function ConnectResultPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0a0714] px-4 py-12 text-white">
      <Suspense fallback={<div className="text-sm text-white/40">جارٍ التحقق...</div>}>
        <ResultContent />
      </Suspense>
    </main>
  );
}
