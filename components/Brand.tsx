export function Brand() {
  return (
    <div className="inline-flex items-center gap-2 text-[13.5px] font-semibold tracking-tight text-neutral-100">
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
        <rect width="24" height="24" rx="5" fill="#f4f4f5" />
        <path d="m6 9.5 6-3 6 3-6 3z" fill="#0a0a0a" />
        <path d="m6 12.75 6 3 6-3M6 16 12 19l6-3" fill="none" stroke="#0a0a0a" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <span>ContextPack</span>
    </div>
  );
}
