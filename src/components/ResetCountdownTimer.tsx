import React, { useEffect, useState } from 'react';

function getNextLocalMidnightMs(): number {
  const now = new Date();
  const next = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return next.getTime();
}

export function formatRemainingHhMmSs(targetIso?: string | null, nowMs = Date.now()): string {
  const parsedTarget = targetIso ? new Date(targetIso).getTime() : NaN;
  const targetMs =
    Number.isFinite(parsedTarget) && parsedTarget > nowMs
      ? parsedTarget
      : getNextLocalMidnightMs();
  const totalSeconds = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')}`;
}

interface ResetCountdownTimerProps {
  nextResetAt?: string | null;
  className?: string;
}

export const ResetCountdownTimer: React.FC<ResetCountdownTimerProps> = ({
  nextResetAt,
  className = '',
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [nextResetAt]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {formatRemainingHhMmSs(nextResetAt, nowMs)}
    </span>
  );
};
