// The ATAM_FLOW logo: an "A" with a flowing line through it. The line moves like current; hover speeds it up.
// All motion is CSS (see .logo-mark in shell.css) and switches off for people who ask for reduced motion.
export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 220 220" role="img" aria-label="ATAM_FLOW">
      <defs>
        <linearGradient id="lm-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#4f8dff" /><stop offset="1" stopColor="#2dd4bf" /></linearGradient>
        <linearGradient id="lm-t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#12204a" /><stop offset="1" stopColor="#060a13" /></linearGradient>
      </defs>
      <rect className="lm-tile" x="14" y="14" width="192" height="192" rx="42" fill="url(#lm-t)" stroke="url(#lm-g)" strokeWidth="6" />
      <path d="M60 172 L110 52 L160 172" fill="none" stroke="#fff" strokeWidth="20" strokeLinejoin="miter" />
      <path className="lm-speed lm-s1" d="M30 108 H62" stroke="#4f8dff" strokeWidth="6" strokeLinecap="round" />
      <path className="lm-speed lm-s2" d="M22 148 H52" stroke="#4f8dff" strokeWidth="6" strokeLinecap="round" />
      <path d="M22 128 C70 128 76 150 110 140 C140 131 150 118 176 118" fill="none" stroke="url(#lm-g)" strokeWidth="12" strokeLinecap="round" />
      <path className="lm-current" d="M22 128 C70 128 76 150 110 140 C140 131 150 118 176 118" fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="4" strokeLinecap="round" />
      <path className="lm-arrow" d="M170 100 L200 118 L170 136 Z" fill="#2dd4bf" />
    </svg>
  );
}

export function Logo({ size = 34, showName = true }: { size?: number; showName?: boolean }) {
  return (
    <span className="logo-lockup"><LogoMark size={size} />{showName && <span className="name"><b>ATAM</b><span>FLOW</span></span>}</span>
  );
}
