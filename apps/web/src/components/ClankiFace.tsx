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
      className="clanki-face shrink-0"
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
              <circle cx={53} cy={12} r={5.5} className="clanki-edge" strokeWidth={2 * edge} />
              <path d={ANTENNA} stroke={CREAM} strokeWidth={4.5} />
              <circle cx={53} cy={12} r={5.5} fill={CREAM} />
              <circle className="clanki-light" cx={53} cy={12} r={5.5} fill={AMBER} />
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
          <path
            className="clanki-rest-mouth"
            d="M40 67.6q4.25 -4.4 8.5 0t8.5 0"
            fill="none"
            stroke={BROWN}
            strokeWidth={2.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Around x={48.5} y={66.5} className="clanki-mouth">
            <path
              d="M-5 0h10a5 5 0 0 1-10 0z"
              fill={BROWN}
              stroke={BROWN}
              strokeWidth={2}
              strokeLinejoin="round"
            />
          </Around>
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
