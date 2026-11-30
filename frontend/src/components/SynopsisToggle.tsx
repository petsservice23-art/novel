'use client';

import { useState } from 'react';

interface SynopsisToggleProps {
  text: string;
  maxLines?: number; // approx chars per line * maxLines
}

export default function SynopsisToggle({ text, maxLines = 4 }: SynopsisToggleProps) {
  const [expanded, setExpanded] = useState(false);

  // ~90 chars per line on average
  const CHAR_LIMIT = maxLines * 90;
  const isLong = text.length > CHAR_LIMIT;
  const displayText = isLong && !expanded ? text.slice(0, CHAR_LIMIT).trimEnd() + '…' : text;

  return (
    <div
      style={{
        color: 'var(--text-secondary)',
        lineHeight: '1.85',
        fontSize: '15px',
        whiteSpace: 'pre-wrap',
        background: 'var(--bg-card)',
        padding: '20px',
        borderRadius: '14px',
        border: '1px solid var(--border)',
        position: 'relative',
      }}
    >
      {displayText}

      {isLong && (
        <button
          onClick={() => setExpanded(prev => !prev)}
          style={{
            display: 'block',
            marginTop: '10px',
            background: 'none',
            border: 'none',
            color: 'var(--accent)',
            fontSize: '14px',
            fontWeight: '700',
            cursor: 'pointer',
            padding: '0',
            letterSpacing: '0.01em',
          }}
          aria-expanded={expanded}
        >
          {expanded ? '▲ Show Less' : '▼ Read More'}
        </button>
      )}
    </div>
  );
}
