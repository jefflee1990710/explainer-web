'use client';

import { useState } from 'react';
import { AuthForm } from '@/presentation/components/auth/auth-form';

export function TrialAuth({ zh }: { zh: boolean }) {
  // Paid traffic lands here to register. Existing accounts can switch to sign-in.
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-up');
  return <>
    <div className="mb-6 flex gap-1 rounded-full bg-black/40 p-1">
      {(['sign-in', 'sign-up'] as const).map(value => (
        <button type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)}
          className="flex-1 cursor-pointer rounded-full py-2.5 text-sm font-semibold text-white/75 hover:text-white aria-pressed:bg-[#c6f24b] aria-pressed:text-black">
          {value === 'sign-in' ? (zh ? '登入' : 'Sign in') : (zh ? '註冊' : 'Sign up')}
        </button>
      ))}
    </div>
    <AuthForm mode={mode} tone="dark" nextPath="/free-trial#claim" onSwitchMode={setMode} onAuthSuccess={() => {
      // Reload the server session even if the visitor already arrived at #claim.
      window.history.replaceState(window.history.state, '', '#claim');
      window.location.reload();
    }} />
  </>;
}
