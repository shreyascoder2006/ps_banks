import React from 'react';

/** The Aurus shield, shared by the landing page and the console. */
export default function LogoMark({ className = 'w-8 h-8' }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <path d="M20 2 36 10v10c0 9.2-6.6 15.6-16 18C10.6 35.6 4 29.2 4 20V10L20 2Z" fill="#b8f14d" />
      <path d="M20 8.5 29.5 13v7c0 5.9-4.1 10.1-9.5 11.9C14.1 30.1 10 25.9 10 20v-7L20 8.5Z" fill="#16181d" />
      <circle cx="20" cy="19.5" r="4" fill="#b8f14d" />
    </svg>
  );
}
