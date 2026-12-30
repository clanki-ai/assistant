import {
  cubicBezier,
  Easing,
  FadeIn,
  ReduceMotion,
  useReducedMotion,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

const CURVE = [0.23, 1, 0.32, 1] as const;
const EASE_OUT = Easing.bezier(...CURVE);
/** Of a transition in a style, which goes on with Reduce Motion: only give it what may still move then. */
export const TRANSITION_EASE_OUT = cubicBezier(...CURVE);

/** Also with Reduce Motion, where Reanimated would show it at once. */
export const fadeIn = (duration: number) =>
  FadeIn.duration(duration).easing(EASE_OUT).reduceMotion(ReduceMotion.Never);

/** Only for rare moments. As `--ease-spring` of the web app. */
const SPRING = { duration: 300, dampingRatio: 0.7 };
const FADE_MS = 150;

const popIn = (scale: number, delay: number) => () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ scale }] },
    animations: {
      opacity: withDelay(delay, withTiming(1, { duration: FADE_MS, easing: EASE_OUT })),
      transform: [{ scale: withDelay(delay, withSpring(1, SPRING)) }],
    },
  };
};

/** Fades in and bounces from `scale` to its own size. With Reduce Motion, it only fades. */
export function usePopIn(scale: number, delay = 0) {
  return useReducedMotion() ? fadeIn(FADE_MS).delay(delay) : popIn(scale, delay);
}

/** For what is already on the screen, so it begins and ends at its own size. Not with Reduce Motion. */
export const pop = () => {
  "worklet";
  return {
    initialValues: { transform: [{ scale: 1 }] },
    animations: {
      transform: [
        {
          scale: withSequence(
            withTiming(1.08, { duration: 80, easing: EASE_OUT }),
            withSpring(1, SPRING),
          ),
        },
      ],
    },
  };
};
