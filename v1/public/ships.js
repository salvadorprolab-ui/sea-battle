export function buildShipSVG(len, horiz) {
  const w = len * 100,
    h = 100;
  const vbW = horiz ? w : h,
    vbH = horiz ? h : w;
  const transform = horiz ? "" : `transform="translate(100, 0) rotate(90)"`;
  let hullPath = "",
    details = "";

  if (len === 4) {
    hullPath = `M 20,22 L ${w - 75},18 Q ${w - 22},24 ${w - 8},50 Q ${w - 22},76 ${w - 75},82 L 20,78 Q 8,66 8,50 Q 8,34 20,22 Z`;
    details = `
          <path d="M 32,28 L ${w - 82},25 Q ${w - 38},32 ${w - 24},50 Q ${w - 38},68 ${w - 82},75 L 32,72 Z" fill="#334155" stroke="#64748B" stroke-width="1.5"/>
          <rect x="44" y="34" width="38" height="32" rx="7" fill="#64748B" stroke="#94A3B8" stroke-width="2"/>
          <line x1="46" y1="43" x2="14" y2="43" stroke="#CBD5E1" stroke-width="4" stroke-linecap="round"/>
          <line x1="46" y1="57" x2="14" y2="57" stroke="#CBD5E1" stroke-width="4" stroke-linecap="round"/>
          <rect x="128" y="29" width="96" height="42" rx="8" fill="#1E293B" stroke="#94A3B8" stroke-width="2"/>
          <rect x="148" y="36" width="52" height="28" rx="5" fill="#475569"/>
          <circle cx="174" cy="50" r="8" fill="#38BDF8" opacity="0.85"/>
          <rect x="242" y="34" width="36" height="32" rx="7" fill="#64748B" stroke="#94A3B8" stroke-width="2"/>
          <line x1="276" y1="43" x2="310" y2="43" stroke="#E2E8F0" stroke-width="4" stroke-linecap="round"/>
          <line x1="276" y1="57" x2="310" y2="57" stroke="#E2E8F0" stroke-width="4" stroke-linecap="round"/>
          <rect x="308" y="36" width="34" height="28" rx="6" fill="#64748B" stroke="#CBD5E1" stroke-width="2"/>
          <line x1="340" y1="44" x2="376" y2="44" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
          <line x1="340" y1="56" x2="376" y2="56" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
        `;
  } else if (len === 3) {
    hullPath = `M 18,24 L ${w - 65},20 Q ${w - 20},27 ${w - 8},50 Q ${w - 20},73 ${w - 65},80 L 18,76 Q 8,65 8,50 Q 8,35 18,24 Z`;
    details = `
          <path d="M 28,30 L ${w - 72},27 Q ${w - 35},34 ${w - 22},50 Q ${w - 35},66 ${w - 72},73 L 28,70 Z" fill="#334155" stroke="#64748B" stroke-width="1.5"/>
          <rect x="38" y="35" width="34" height="30" rx="6" fill="#64748B" stroke="#94A3B8" stroke-width="2"/>
          <line x1="40" y1="44" x2="12" y2="44" stroke="#CBD5E1" stroke-width="3.8" stroke-linecap="round"/>
          <line x1="40" y1="56" x2="12" y2="56" stroke="#CBD5E1" stroke-width="3.8" stroke-linecap="round"/>
          <rect x="108" y="30" width="76" height="40" rx="8" fill="#1E293B" stroke="#94A3B8" stroke-width="2"/>
          <rect x="124" y="38" width="42" height="24" rx="4" fill="#475569"/>
          <circle cx="145" cy="50" r="6.5" fill="#38BDF8" opacity="0.85"/>
          <rect x="206" y="35" width="36" height="30" rx="6" fill="#64748B" stroke="#CBD5E1" stroke-width="2"/>
          <line x1="240" y1="44" x2="276" y2="44" stroke="#F8FAFC" stroke-width="3.8" stroke-linecap="round"/>
          <line x1="240" y1="56" x2="276" y2="56" stroke="#F8FAFC" stroke-width="3.8" stroke-linecap="round"/>
        `;
  } else if (len === 2) {
    hullPath = `M 16,26 L ${w - 52},22 Q ${w - 18},30 ${w - 8},50 Q ${w - 18},70 ${w - 52},78 L 16,74 Q 8,64 8,50 Q 8,36 16,26 Z`;
    details = `
          <path d="M 24,32 L ${w - 58},29 Q ${w - 30},36 ${w - 20},50 Q ${w - 30},64 ${w - 58},71 L 24,68 Z" fill="#334155"/>
          <rect x="46" y="32" width="56" height="36" rx="7" fill="#1E293B" stroke="#94A3B8" stroke-width="2"/>
          <circle cx="72" cy="50" r="5.5" fill="#38BDF8" opacity="0.85"/>
          <rect x="122" y="36" width="32" height="28" rx="6" fill="#64748B" stroke="#CBD5E1" stroke-width="2"/>
          <line x1="152" y1="45" x2="184" y2="45" stroke="#F8FAFC" stroke-width="3.6" stroke-linecap="round"/>
          <line x1="152" y1="55" x2="184" y2="55" stroke="#F8FAFC" stroke-width="3.6" stroke-linecap="round"/>
        `;
  } else {
    hullPath = `M 16,28 L 54,23 Q 82,30 92,50 Q 82,70 54,77 L 16,72 Q 9,62 9,50 Q 9,38 16,28 Z`;
    details = `
          <rect x="24" y="36" width="32" height="28" rx="6" fill="#1E293B" stroke="#94A3B8" stroke-width="2"/>
          <circle cx="40" cy="50" r="5" fill="#38BDF8" opacity="0.9"/>
          <line x1="56" y1="50" x2="86" y2="50" stroke="#F8FAFC" stroke-width="4" stroke-linecap="round"/>
        `;
  }

  return `
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="100%" height="100%" preserveAspectRatio="none">
          <g ${transform}>
            <path d="${hullPath}" fill="none" stroke="rgba(186, 230, 253, 0.35)" stroke-width="6"/>
            <path d="${hullPath}" fill="#475569" stroke="#CBD5E1" stroke-width="2.4"/>
            ${details}
          </g>
        </svg>
      `;
}
