export default function Mark({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="brand-mark"
    >
      <path d="M3 16 21.5 4 23 20 9 32z" fill="currentColor" />
      <path d="M45 16 26.5 4 25 20 39 32z" fill="currentColor" />
      <path d="m3 24 6 11 13 8V25L11 35 8 31zM45 24l-6 11-13 8V25l11 10 3-4z" fill="currentColor" />
      <path d="M24 14c1 6 3 8 9 9-6 1-8 3-9 9-1-6-3-8-9-9 6-1 8-3 9-9Z" fill="var(--mark-cut,#182c42)" />
    </svg>
  );
}
