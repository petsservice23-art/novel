'use client';

import { useState, useEffect } from 'react';
import { formatTimeAgo } from '@/utils/timeAgo';

interface TimeAgoProps {
  date: string | number | Date | undefined | null;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Live-updating time-ago label.
 * Updates every 60 seconds so "2 hours ago" automatically becomes "3 hours ago", etc.
 * Server renders the initial value (via suppressHydrationWarning) so there's no flash.
 */
export default function TimeAgo({ date, className, style }: TimeAgoProps) {
  const [label, setLabel] = useState(() => formatTimeAgo(date));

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
