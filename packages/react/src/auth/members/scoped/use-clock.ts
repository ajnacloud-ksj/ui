import { useEffect, useState } from "react";

/** How often a screen re-checks the step-up window (ms), besides on window focus. */
export const STEP_UP_TICK_MS = 15_000;

/** The system clock in epoch seconds. */
export const systemClock = (): number => Math.floor(Date.now() / 1000);

/** The clock, re-read every STEP_UP_TICK_MS and on window focus, so a window ends on time. */
export function useClock(nowSeconds: () => number): number {
  const [now, setNow] = useState(nowSeconds);
  useEffect(() => {
    const tick = () => setNow(nowSeconds());
    const timer = setInterval(tick, STEP_UP_TICK_MS);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [nowSeconds]);
  return now;
}
