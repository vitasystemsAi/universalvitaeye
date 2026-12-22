'use client';

/** Pose the guided enrollment is waiting for. */
export type BlueprintPose = 'straight' | 'left' | 'right' | 'up' | 'down';

const ROTATE: Record<BlueprintPose, string> = {
  straight: 'rotateY(0deg) rotateX(0deg)',
  left: 'rotateY(-22deg) rotateX(2deg)',
  right: 'rotateY(22deg) rotateX(2deg)',
  up: 'rotateY(0deg) rotateX(-14deg)',
  down: 'rotateY(0deg) rotateX(14deg)',
};

/**
 * Soft 3D head outline — a position hint, not a busy mesh over the real face.
 */
export function FaceBlueprint({ pose, ready = false, dimmed = false }: { pose: BlueprintPose; ready?: boolean; dimmed?: boolean }) {
  const stroke = ready ? 'rgba(52, 211, 153, 0.75)' : 'rgba(186, 230, 253, 0.55)';
  return (
    <div className={`pointer-events-none absolute inset-0 flex items-center justify-center ${dimmed ? 'opacity-25' : ready ? 'opacity-70' : 'opacity-45'}`}>
      <div className="relative h-[72%] w-[68%]" style={{ perspective: '820px' }}>
        <div
          className="absolute inset-0 transition-transform duration-400 ease-out"
          style={{ transformStyle: 'preserve-3d', transform: ROTATE[pose] }}
        >
          <svg viewBox="0 0 200 260" className="h-full w-full" aria-hidden>
            <ellipse cx="100" cy="118" rx="58" ry="80" fill="none" stroke={stroke} strokeWidth="2" strokeDasharray={ready ? undefined : '6 5'} />
            <line x1="58" y1="108" x2="142" y2="108" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="80" cy="108" r="5" fill="none" stroke={stroke} strokeWidth="1.2" />
            <circle cx="120" cy="108" r="5" fill="none" stroke={stroke} strokeWidth="1.2" />
            <path d="M100 112 L100 136 L94 144 L106 144" fill="none" stroke={stroke} strokeWidth="1.1" strokeLinejoin="round" />
            <path d="M82 164 Q100 174 118 164" fill="none" stroke={stroke} strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>
      </div>
    </div>
  );
}

const COACH: Record<BlueprintPose, { short: string; arrow: 'none' | 'left' | 'right' | 'up' | 'down' }> = {
  straight: { short: 'Look at the camera', arrow: 'none' },
  left: { short: 'Turn left a little', arrow: 'left' },
  right: { short: 'Turn right a little', arrow: 'right' },
  up: { short: 'Chin up a little', arrow: 'up' },
  down: { short: 'Chin down a little', arrow: 'down' },
};

/** One big coaching cue — arrow + short phrase. Avoids stacked conflicting messages. */
export function PoseCoach({ pose, ready, holdProgress }: { pose: BlueprintPose; ready: boolean; holdProgress?: number }) {
  const coach = COACH[pose];
  return (
    <div className="pointer-events-none absolute inset-0 z-[7]">
      {coach.arrow === 'left' && !ready && (
        <div className="absolute top-1/2 left-2 -translate-y-1/2 animate-pulse text-5xl font-light text-sky-200/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">‹</div>
      )}
      {coach.arrow === 'right' && !ready && (
        <div className="absolute top-1/2 right-2 -translate-y-1/2 animate-pulse text-5xl font-light text-sky-200/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">›</div>
      )}
      {coach.arrow === 'up' && !ready && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 animate-pulse text-4xl font-light text-sky-200/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">˄</div>
      )}
      {coach.arrow === 'down' && !ready && (
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 animate-pulse text-4xl font-light text-sky-200/90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">˅</div>
      )}
      {typeof holdProgress === 'number' && (
        <div className="absolute inset-x-8 top-3 h-1.5 overflow-hidden rounded-full bg-white/20">
          <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-75" style={{ width: `${Math.round(holdProgress * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

export function StepRail({ step, total }: { step: number; total: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Photo ${Math.min(step + 1, total)} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`h-2 w-2 rounded-full ${i < step ? 'bg-emerald-400' : i === step ? 'bg-sky-300 ring-2 ring-sky-300/40' : 'bg-white/25'}`}
        />
      ))}
      <span className="ml-1 text-[11px] font-medium text-white/90">{Math.min(step + 1, total)}/{total}</span>
    </div>
  );
}

export function coachCopy(pose: BlueprintPose): string {
  return COACH[pose].short;
}
