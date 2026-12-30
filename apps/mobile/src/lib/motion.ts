import {
  cubicBezier,
  Easing,
  FadeIn,
  Keyframe,
  ReduceMotion,
  useReducedMotion,
} from "react-native-reanimated";

const CURVE = [0.23, 1, 0.32, 1] as const;
const EASE_OUT = Easing.bezier(...CURVE);
/** Of a transition in a style, which goes on with Reduce Motion: only give it what may still move then. */
export const TRANSITION_EASE_OUT = cubicBezier(...CURVE);

/** Also with Reduce Motion, where Reanimated would show it at once. */
export const fadeIn = (duration: number) =>
  FadeIn.duration(duration).easing(EASE_OUT).reduceMotion(ReduceMotion.Never);

const growIn = (scale: number, duration: number) =>
  new Keyframe({
    from: { opacity: 0, transform: [{ scale }] },
    to: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
  })
    .duration(duration)
    .reduceMotion(ReduceMotion.Never);

/** Fades in and grows from `scale`. With Reduce Motion, it only fades. */
export function useGrowIn(scale: number, duration: number) {
  return useReducedMotion() ? fadeIn(duration) : growIn(scale, duration);
}
