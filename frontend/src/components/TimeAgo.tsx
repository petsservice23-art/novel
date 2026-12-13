'use client';

import { useState, useEffect } from 'react';
import { formatTimeAgo } from '@/utils/timeAgo';

interface TimeAgoProps {
  date: string | number | Date | undefined | null;
  className?: string;
  style?: React.CSSProperties;
}

const formatStaticUtcDate = (date: string | number | Date | undefined | null): string => {
  if (!date) return 'Recently';
  const d = new Date(date);
  if (isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

/**
 * Live-updating time-ago label.
 * Updates every 60 seconds so "2 hours ago" automatically becomes "3 hours ago", etc.
 * Server renders a deterministic UTC date (no Date.now() drift across ISR writes),
 * and the client switches to live relative time immediately on mount.
 */
export default function TimeAgo({ date, className, style }: TimeAgoProps) {
  const [label, setLabel] = useState(() =>
    typeof window === 'undefined' ? formatStaticUtcDate(date) : formatTimeAgo(date)
  );

  useEffect(() => {
    // Recalculate immediately on mount (client may differ from server by a few seconds)
    setLabel(formatTimeAgo(date));

    // Recalculate every 60 seconds so the label grows older in real-time
    const interval = setInterval(() => {
      setLabel(formatTimeAgo(date));
    }, 60_000);

    return () => clearInterval(interval);
  }, [date]);

  return (
    <span className={className} style={style} suppressHydrationWarning>
      {label}
    </span>
  );
}
