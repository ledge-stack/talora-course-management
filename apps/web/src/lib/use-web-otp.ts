'use client';

import { useCallback, useEffect, useRef } from 'react';

type OtpCredential = Credential & { code?: string };
type WebOtpRequestOptions = CredentialRequestOptions & {
  otp?: { transport: string[] };
};

export function useWebOtp(active: boolean, onCode: (code: string) => void) {
  const abortControllerRef = useRef<AbortController | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  const abort = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!active || typeof window === 'undefined' || !('OTPCredential' in window) || !navigator.credentials?.get) {
      abort();
      return;
    }

    const controller = new AbortController();
    abort();
    abortControllerRef.current = controller;

    const options: WebOtpRequestOptions = {
      otp: { transport: ['sms'] },
      signal: controller.signal,
    };

    navigator.credentials
      .get(options)
      .then(credential => {
        if (controller.signal.aborted) return;
        const code = (credential as OtpCredential | null)?.code;
        if (typeof code === 'string' && code.trim()) {
          onCodeRef.current(code.trim());
        }
      })
      .catch(error => {
        if (error instanceof Error && error.name === 'AbortError') return;
      });

    return () => {
      controller.abort();
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    };
  }, [active, abort]);

  return { abort };
}
