import type { ReactNode } from "react";

import type { FaceState } from "@clanki/client/face";

const CREAM = "#fffbeb";
const TAN = "#f1d6a4";
const AMBER = "#fdb768";
const BROWN = "#4a1d02";

const ANTENNA = "M60 31V20L53 12";

/** Puts the middle of a part at zero, so that it turns and shrinks around it. */
function Around({ x, y, className, children }: AroundProps) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={className}>{children}</g>
    </g>
  );
}
type AroundProps = { x: number; y: number; className: string; children: ReactNode };

/**
 * Clanki itself, doing what it does right now.
 * `styles.css` moves it. The phone app has the same face in `clanki-face.tsx`.
 */
export function ClankiFace({ size, state }: ClankiFaceProps) {
  // One pixel on the screen at every size. `styles.css` gives it a color on a light page only.
  const edge = 78 / size;
  return (
    <svg
      aria-hidden
      data-state={state}
      width={size}
      height={size}
      viewBox="15 4 78 78"
      className="clanki-face shrink-0 overflow-visible"
    >
      <Around x={52} y={60} className="clanki-head">
        <g transform="translate(-52 -60) rotate(-5 50 56)">
          <Around x={60} y={31} className="clanki-antenna">
            <g
              transform="translate(-60 -31)"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={ANTENNA} className="clanki-edge" strokeWidth={4.5 + 2 * edge} />
              <path d={ANTENNA} stroke={CREAM} strokeWidth={4.5} />
              <circle cx={53} cy={12} r={5.5} fill={CREAM} />
              <circle className="clanki-light" cx={53} cy={12} r={5.5} fill={AMBER} />
              {/* On top of the glow, so that the lamp stays a lamp on a light page. */}
              <circle
                cx={53}
                cy={12}
                r={5.5 + edge / 2}
                className="clanki-edge"
                strokeWidth={edge}
              />
            </g>
          </Around>
          <g className="clanki-edge" fill="none" strokeWidth={2 * edge}>
            <rect x={76.5} y={51} width={12} height={12} rx={3} />
            <rect x={20} y={30} width={60} height={48} rx={22} />
          </g>
          <rect x={76.5} y={51} width={12} height={12} rx={3} fill={TAN} />
          <rect x={20} y={30} width={60} height={48} rx={22} fill={CREAM} />
          <g transform="rotate(-8 37 40.5)">
            <rect x={29} y={35} width={16} height={11} rx={2.5} fill={TAN} />
            <g fill={BROWN}>
              <circle cx={32} cy={38} r={1.1} />
              <circle cx={42} cy={38} r={1.1} />
              <circle cx={32} cy={43} r={1.1} />
              <circle cx={42} cy={43} r={1.1} />
            </g>
          </g>
          <circle cx={62} cy={53} r={12} fill={AMBER} />
          <circle cx={62} cy={53} r={8.6} fill={CREAM} />
          <Around x={62} y={53} className="clanki-pupil">
            <g className="clanki-eye">
              <circle r={5} fill={BROWN} />
              <circle cx={1.8} cy={-1.8} r={1.7} fill={CREAM} />
            </g>
          </Around>
          <Around x={37} y={56} className="clanki-eye">
            <circle r={4.4} fill={BROWN} />
            <circle cx={1.5} cy={-1.5} r={1.4} fill={CREAM} />
          </Around>
          {/* The jaw opens below the smile, while what is above the smile shrinks to show the mouth. */}
          <Around x={48.5} y={67} className="clanki-jaw">
            <path d="M-7.6 0a8.76 8.76 0 0 0 15.2 0z" fill={BROWN} />
          </Around>
          <Around x={48.5} y={67} className="clanki-lip">
            <path d="M-6.5 0a8.2 8.2 0 0 0 13 0z" fill={CREAM} />
          </Around>
          <path
            d="M42 67a8.2 8.2 0 0 0 13 0"
            fill="none"
            stroke={BROWN}
            strokeWidth={2.6}
            strokeLinecap="round"
          />
        </g>
      </Around>
    </svg>
  );
}
type ClankiFaceProps = {
  /** In pixels. */
  size: number;
  state: FaceState;
};
