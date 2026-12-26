interface Props {
  code: string;
  size?: 'sm' | 'md';
}

/** Minimal bespoke circular vector crests for teams (zero raster dependency). */
export function TeamCrest({ code, size = 'md' }: Props) {
  const upper = code.toUpperCase();
  const dim = size === 'sm' ? 'h-7 w-7' : 'h-11 w-11';

  if (upper === 'IND') {
    return (
      <svg
        viewBox="0 0 40 40"
        className={`${dim} shrink-0 rounded-full ring-1 ring-black/5`}
        aria-hidden="true"
      >
        <defs>
          <clipPath id="indClip">
            <circle cx="20" cy="20" r="20" />
          </clipPath>
        </defs>
        <g clipPath="url(#indClip)">
          <rect width="40" height="13.5" y="0" fill="#ff9933" />
          <rect width="40" height="13.5" y="13.25" fill="#ffffff" />
          <rect width="40" height="13.5" y="26.5" fill="#138808" />
          <circle cx="20" cy="20" r="4.6" fill="none" stroke="#1b439c" strokeWidth="1.2" />
          <circle cx="20" cy="20" r="1.2" fill="#1b439c" />
        </g>
      </svg>
    );
  }

  if (upper === 'AUS') {
    return (
      <svg
        viewBox="0 0 40 40"
        className={`${dim} shrink-0 rounded-full ring-1 ring-black/5`}
        aria-hidden="true"
      >
        <circle cx="20" cy="20" r="20" fill="#0b3d2e" />
        <path
          d="M20 7.5l2.2 6.2 6.5.2-5.1 3.9 1.8 6.3-5.4-3.7-5.4 3.7 1.8-6.3-5.1-3.9 6.5-.2L20 7.5z"
          fill="#f4b41a"
        />
        <circle cx="20" cy="30.5" r="1.5" fill="#f4b41a" />
      </svg>
    );
  }

  return (
    <div
      className={`${dim} flex shrink-0 items-center justify-center rounded-full bg-[#e5e5ea] text-[11px] font-bold text-[#007aff]`}
      aria-hidden="true"
    >
      {upper.slice(0, 3)}
    </div>
  );
}
