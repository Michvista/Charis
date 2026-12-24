import { NextResponse } from 'next/server';

// A sleeping server can take most of a minute to answer.
export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const origin = (url: string) => new URL(url).origin;

const SERVERS = {
  backend: origin(process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8000'),
  styling: origin(process.env.NEXT_PUBLIC_STYLING_URL || 'http://localhost:3300'),
  worker: origin(process.env.JOB_WORKER_URL || 'https://charis-job-worker.onrender.com'),
};

/**
 * Free servers sleep after 15 quiet minutes. The worker takes its jobs from a queue, so
 * without this nothing would ever wake it and AI verdicts would wait forever.
 */
export async function GET() {
  const awake = await Promise.all(
    Object.entries(SERVERS).map(async ([name, url]) => {
      try {
        // Any answer will do, even a 404: it means the server is up.
        const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(55_000) });
        return [name, res.status < 500];
      } catch {
        return [name, false];
      }
    }),
  );
  return NextResponse.json(Object.fromEntries(awake));
}
