'use client';

/** Pose the guided enrollment is waiting for. */
export type BlueprintPose = 'straight' | 'left' | 'right' | 'up' | 'down';

const ROTATE: Record<BlueprintPose, string> = {
  straight: 'rotateY(0deg) rotateX(0deg)',
  left: 'rotateY(-28deg) rotateX(2deg)',
  right: 'rotateY(28deg) rotateX(2deg)',
  up: 'rotateY(0deg) rotateX(-18deg)',
  down: 'rotateY(0deg) rotateX(18deg)',
};

const HINT: Record<BlueprintPose, string> = {
  straight: 'Match the blueprint · face forward',
  left: 'Turn left to match the blueprint',
  right: 'Turn right to match the blueprint',
  up: 'Lift chin to match the blueprint',
  down: 'Lower chin to match the blueprint',
};

/**
 * 3D wireframe head that shows the target pose as a face-position blueprint.
 * Pure CSS/SVG — no WebGL dependency, works on enrollment phones.
 */
export function FaceBlueprint({ pose, ready = false, dimmed = false }: { pose: BlueprintPose; ready?: boolean; dimmed?: boolean }) {
  const stroke = ready ? 'rgba(52, 211, 153, 0.95)' : 'rgba(125, 211, 252, 0.92)';
  const glow = ready ? '0 0 18px rgba(52, 211, 153, 0.45)' : '0 0 16px rgba(56, 189, 248, 0.35)';
  return (
    <div className={`pointer-events-none absolute inset-0 flex items-center justify-center ${dimmed ? 'opacity-40' : 'opacity-100'}`}>
      <div className="relative h-[78%] w-[72%]" style={{ perspective: '900px' }}>
        <div
          className="absolute inset-0 transition-transform duration-500 ease-out"
          style={{ transformStyle: 'preserve-3d', transform: ROTATE[pose] }}
        >
          <svg viewBox="0 0 200 260" className="h-full w-full" aria-hidden>
            <defs>
              <linearGradient id="bpGrid" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={ready ? '#34d399' : '#7dd3fc'} stopOpacity="0.15" />
                <stop offset="100%" stopColor={ready ? '#34d399' : '#38bdf8'} stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {/* Head oval */}
            <ellipse cx="100" cy="118" rx="62" ry="86" fill="url(#bpGrid)" stroke={stroke} strokeWidth="1.6" style={{ filter: `drop-shadow(${glow})` }} />
            {/* Meridians / blueprint grid */}
            <ellipse cx="100" cy="118" rx="42" ry="86" fill="none" stroke={stroke} strokeWidth="0.7" strokeOpacity="0.45" />
            <ellipse cx="100" cy="118" rx="22" ry="86" fill="none" stroke={stroke} strokeWidth="0.55" strokeOpacity="0.35" />
            <path d="M38 118 Q100 98 162 118" fill="none" stroke={stroke} strokeWidth="0.7" strokeOpacity="0.45" />
            <path d="M40 150 Q100 168 160 150" fill="none" stroke={stroke} strokeWidth="0.7" strokeOpacity="0.4" />
            <path d="M48 78 Q100 60 152 78" fill="none" stroke={stroke} strokeWidth="0.7" strokeOpacity="0.4" />
            {/* Eyes band — match the capture eye line */}
            <line x1="52" y1="108" x2="148" y2="108" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
            <circle cx="78" cy="108" r="7" fill="none" stroke={stroke} strokeWidth="1.3" />
            <circle cx="122" cy="108" r="7" fill="none" stroke={stroke} strokeWidth="1.3" />
            <circle cx="78" cy="108" r="2.2" fill={stroke} />
            <circle cx="122" cy="108" r="2.2" fill={stroke} />
            {/* Nose bridge */}
            <path d="M100 108 L100 138 L92 148 L108 148" fill="none" stroke={stroke} strokeWidth="1.1" strokeLinejoin="round" />
            {/* Mouth */}
            <path d="M78 168 Q100 180 122 168" fill="none" stroke={stroke} strokeWidth="1.2" strokeLinecap="round" />
            {/* Jaw / chin */}
            <path d="M55 170 Q100 214 145 170" fill="none" stroke={stroke} strokeWidth="1.1" strokeOpacity="0.7" />
            {/* Crosshair center */}
            <circle cx="100" cy="118" r="3" fill="none" stroke={stroke} strokeWidth="1" strokeOpacity="0.7" />
          </svg>
        </div>
      </div>
      <span className="absolute bottom-[6%] left-1/2 max-w-[90%] -translate-x-1/2 rounded bg-black/65 px-2 py-0.5 text-center text-[10px] font-medium tracking-wide text-sky-100 uppercase">
        {HINT[pose]}
      </span>
    </div>
  );
}
