'use client';

import React from 'react';

interface DeukerLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
}

export function DeukerLogo({ size = 'md', showWordmark = true }: DeukerLogoProps) {
  const iconPx = size === 'sm' ? 24 : size === 'lg' ? 40 : 30;
  const textClass =
    size === 'sm'
      ? 'text-base tracking-[0.14em]'
      : size === 'lg'
        ? 'text-2xl tracking-[0.16em]'
        : 'text-lg tracking-[0.15em]';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width={iconPx}
        height={iconPx}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="60" height="60" rx="12" fill="#141619" stroke="#262A32" strokeWidth="2" />
        <path
          d="M15 16H33C43.4934 16 51 23.1634 51 32C51 40.8366 43.4934 48 33 48H15V16Z"
          stroke="#FF6A00"
          strokeWidth="5.5"
          strokeLinejoin="miter"
        />
        <rect x="13" y="30" width="40" height="4" fill="#FFFFFF" />
      </svg>
      {showWordmark && (
        <span className={`font-semibold text-white font-[var(--font-plus-jakarta)] ${textClass}`}>
          DEUKER
        </span>
      )}
    </span>
  );
}
