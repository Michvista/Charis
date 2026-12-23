'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { getLook, type Look } from '@/api/tryon.api';

const POLL_MS = 2500;
const LOOK_KEY = 'charis.fitting_room.look';

/** Follow a look until it is finished, surviving reloads and dropped requests. */
export function useLook(token: string | undefined) {
  const [look, setLookState] = useState<Look | null>(null);
  const [seconds, setSeconds] = useState(0);
  const latest = useRef<string | null>(null);

  const setLook = useCallback((next: Look | null) => {
    latest.current = next?.id ?? null;
    if (next) sessionStorage.setItem(LOOK_KEY, next.id);
    else sessionStorage.removeItem(LOOK_KEY);
    setLookState(next);
  }, []);

  useEffect(() => {
    const id = sessionStorage.getItem(LOOK_KEY);
    if (!token || !id || latest.current) return;
    getLook(token, id)
      .then((found) => {
        if (!latest.current) setLook(found);
      })
      .catch(() => sessionStorage.removeItem(LOOK_KEY));
  }, [token, setLook]);

  const id = look?.id;
  const running = look?.status === 'running';

  useEffect(() => {
    if (!token || !id || !running) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;

    const poll = async () => {
      try {
        const next = await getLook(token, id);
        if (stopped) return;
        setLookState(next);
      } catch (err) {
        if (stopped) return;
        if (err instanceof ApiError && err.status === 404) {
          setLook(null);
          return;
        }
        // Anything else is worth another try: the look is kept on the server.
      }
      timer = setTimeout(poll, POLL_MS);
    };
    timer = setTimeout(poll, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [token, id, running, setLook]);

  const startedAt = look?.created_at;
  useEffect(() => {
    if (!running || !startedAt) return;
    const tick = () => setSeconds(Math.max(0, Math.round((Date.now() - Date.parse(startedAt)) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [running, startedAt]);

  return { look, setLook, running, seconds };
}
