import type { ReactNode } from 'react';

/** Poster drawings used when no picture is uploaded. They take their colours from the message. */

const A = 'var(--lp-accent)';
const T = 'var(--lp-text)';

const around = (count: number, node: ReactNode, offset = 0) =>
  Array.from({ length: count }, (_, i) => (
    <g key={i} transform={`rotate(${(360 / count) * i + offset} 100 100)`}>
      {node}
    </g>
  ));

const flame = (
  <g className="lp-flicker">
    <path d="M100 34 C126 68 122 102 100 110 C78 102 74 68 100 34Z" fill={A} />
    <path d="M100 62 C112 80 110 98 100 103 C90 98 88 80 100 62Z" fill="#fff6d8" />
  </g>
);

const ART: Record<string, ReactNode> = {
  burst: (
    <>
      {around(12, <path d="M100 74 L96 24 L100 14 L104 24Z" fill={A} />)}
      {around(12, <circle cx="100" cy="34" r="4" fill={T} />, 15)}
      <circle cx="100" cy="100" r="13" fill={T} />
    </>
  ),
  rangoli: (
    <>
      {around(16, <circle cx="100" cy="14" r="4" fill={A} />)}
      {around(8, <path d="M100 96 C78 70 80 42 100 24 C120 42 122 70 100 96Z" fill={A} />)}
      {around(8, <path d="M100 98 C88 82 89 62 100 50 C111 62 112 82 100 98Z" fill={T} opacity="0.85" />, 22.5)}
      <circle cx="100" cy="100" r="14" fill={A} stroke={T} strokeWidth="4" />
    </>
  ),
  diya: (
    <>
      {flame}
      <path d="M28 116 Q100 142 172 116 Q160 176 100 176 Q40 176 28 116Z" fill={A} />
      <path d="M28 116 Q100 142 172 116 Q100 104 28 116Z" fill={T} opacity="0.9" />
      {[62, 81, 100, 119, 138].map((x, i) => (
        <circle key={x} cx={x} cy={151 + [0, 5, 7, 5, 0][i]} r="4.5" fill={T} />
      ))}
    </>
  ),
  kite: (
    <>
      <path d="M104 14 L164 78 L96 146 L40 70Z" fill={A} />
      <path d="M104 14 L96 146 L40 70Z" fill={T} opacity="0.55" />
      <path d="M104 14 L96 146 M40 70 Q104 52 164 78" stroke={T} strokeWidth="3" fill="none" />
      <path d="M96 146 Q72 162 94 174 T80 198" stroke={T} strokeWidth="3" fill="none" />
      <path d="M82 158 l-12 -7 v14z M82 158 l12 -7 v14z" fill={A} />
    </>
  ),
  chakra: (
    <>
      <path d="M12 62 Q56 24 100 46 T188 38 V60 Q144 70 100 68 T12 84Z" fill="#ff9933" />
      <path d="M12 140 Q56 120 100 132 T188 120 V142 Q144 172 100 154 T12 162Z" fill="#138808" />
      <circle cx="100" cy="100" r="46" fill="#ffffff" />
      <circle cx="100" cy="100" r="38" fill="none" stroke="#000080" strokeWidth="5" />
      {around(24, <path d="M100 96 L98.6 66 H101.4Z" fill="#000080" />)}
      <circle cx="100" cy="100" r="7" fill="#000080" />
    </>
  ),
  splash: (
    <>
      <path d="M100 30 C118 30 116 58 134 54 C156 48 166 66 150 82 C140 92 172 96 168 116 C164 136 138 122 134 138 C130 158 112 176 98 158 C90 148 72 170 56 156 C40 140 64 128 52 116 C40 104 24 96 36 78 C48 62 66 78 74 62 C80 50 84 30 100 30Z" fill="#ff3d81" />
      <path d="M104 56 C124 54 120 74 136 78 C154 84 142 104 130 106 C116 110 126 132 108 134 C90 136 92 120 78 118 C58 114 62 92 76 88 C88 84 86 58 104 56Z" fill={A} />
      <circle cx="102" cy="96" r="17" fill="#19c3b2" />
      <circle cx="34" cy="48" r="9" fill="#19c3b2" />
      <circle cx="170" cy="44" r="7" fill={A} />
      <circle cx="178" cy="150" r="10" fill="#2f9bff" />
      <circle cx="28" cy="160" r="6" fill={A} />
    </>
  ),
  leaves: (
    <>
      <path d="M8 44 Q100 92 192 44" stroke={T} strokeWidth="4" fill="none" />
      {[24, 62, 100, 138, 176].map((x, i) => {
        const y = [52, 65, 68, 65, 52][i];
        return (
          <g key={x}>
            <path d={`M${x} ${y} C${x - 22} ${y + 30} ${x - 14} ${y + 68} ${x} ${y + 88} C${x + 14} ${y + 68} ${x + 22} ${y + 30} ${x} ${y}Z`} fill="#58b947" />
            <path d={`M${x} ${y} V${y + 78}`} stroke="#d9f5c8" strokeWidth="2" />
            <circle cx={x} cy={y} r="11" fill={A} />
            <circle cx={x} cy={y} r="4" fill={T} />
          </g>
        );
      })}
    </>
  ),
  moon: (
    <>
      <path d="M122 22 A80 80 0 1 0 176 128 A66 66 0 1 1 122 22Z" fill={A} />
      <path d="M140 58 L147 77 L167 78 L151 90 L157 110 L140 98 L123 110 L129 90 L113 78 L133 77Z" fill={T} />
    </>
  ),
  tree: (
    <>
      <rect x="90" y="158" width="20" height="26" rx="3" fill="#8a5a34" />
      <path d="M100 34 L136 84 H118 L152 124 H130 L166 164 H34 L70 124 H48 L82 84 H64Z" fill="#35a66a" />
      <path d="M100 12 L106 28 L122 28 L109 38 L114 54 L100 44 L86 54 L91 38 L78 28 L94 28Z" fill={A} />
      {[[92, 80], [112, 104], [80, 118], [100, 138], [132, 148], [64, 150]].map(([x, y], i) => (
        <circle key={x} cx={x} cy={y} r="6" fill={i % 2 ? '#ff6b6b' : A} />
      ))}
    </>
  ),
  cake: (
    <>
      <g transform="translate(50 -2) scale(0.5)">{flame}</g>
      <rect x="95" y="54" width="10" height="32" rx="3" fill={T} />
      <rect x="54" y="86" width="92" height="38" rx="10" fill={A} />
      <rect x="32" y="120" width="136" height="52" rx="12" fill={T} />
      <path d="M32 132 Q49 152 66 134 Q83 156 100 134 Q117 156 134 134 Q151 152 168 132 V122 Q168 120 156 120 H44 Q32 120 32 122Z" fill="#ff7aa8" />
      <rect x="20" y="172" width="160" height="8" rx="4" fill={A} />
    </>
  ),
  gift: (
    <>
      <path d="M100 62 C60 62 50 18 78 22 C94 24 100 48 100 62 C100 48 106 24 122 22 C150 18 140 62 100 62Z" fill="none" stroke={A} strokeWidth="10" />
      <rect x="28" y="62" width="144" height="34" rx="8" fill={A} />
      <rect x="40" y="96" width="120" height="82" rx="8" fill={A} opacity="0.85" />
      <rect x="88" y="62" width="24" height="116" fill="#ffffff" opacity="0.9" />
    </>
  ),
  megaphone: (
    <>
      <path d="M40 84 L124 42 V148 L40 112Z" fill={A} />
      <rect x="22" y="80" width="26" height="36" rx="8" fill={T} />
      <path d="M58 118 L70 164 H90 L80 126Z" fill={T} />
      <path d="M142 74 Q156 95 142 116 M158 58 Q182 95 158 132" stroke={A} strokeWidth="8" strokeLinecap="round" fill="none" />
    </>
  ),
  gear: (
    <>
      <g className="lp-turn">
        {around(8, <rect x="86" y="20" width="28" height="36" rx="6" fill={A} />)}
        <circle cx="100" cy="100" r="40" fill="none" stroke={A} strokeWidth="26" />
      </g>
      <circle cx="100" cy="100" r="12" fill={T} />
    </>
  ),
};

export function PopupArt({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      {ART[name] ?? ART.rangoli}
    </svg>
  );
}
