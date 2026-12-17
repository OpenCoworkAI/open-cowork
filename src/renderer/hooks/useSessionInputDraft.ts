import { useCallback } from 'react';
import { useAppStore } from '../store';

export function useSessionInputDraft(sessionId: string | null): [string, (value: string) => void] {
  const prompt = useAppStore((s) => (sessionId ? (s.sessionInputDrafts[sessionId] ?? '') : ''));

  // An earlier send can finish after switching sessions. Its setter must still
  // clear the submitting session's draft, never the currently visible one.
  const setPrompt = useCallback(
    (value: string) => {
      const state = useAppStore.getState();
      if (sessionId && state.sessions.some((session) => session.id === sessionId)) {
        state.setSessionInputDraft(sessionId, value);
      }
    },
    [sessionId]
  );

  return [prompt, setPrompt];
}
