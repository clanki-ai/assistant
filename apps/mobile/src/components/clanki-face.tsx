import { useEffect } from "react";
import { View, type ViewStyle } from "react-native";
import Animated, {
  steps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import type { FaceState } from "@clanki/client/face";
import { ATTENTION, useColors } from "#/lib/theme.ts";

const CREAM = "#fffbeb";
const TAN = "#f1d6a4";
const AMBER = "#fdb768";
const BROWN = "#4a1d02";

/** The face is drawn in a square of this size, from (15, 4), as in the web app. */
const DRAWN = 78;
const WHOLE = { position: "absolute", left: 0, top: 0, width: DRAWN, height: DRAWN } as const;

const BLINK = {
  "0%": { transform: [{ scaleY: 1 }] },
  "91%": { transform: [{ scaleY: 1 }] },
  "95%": { transform: [{ scaleY: 0.1 }] },
  "100%": { transform: [{ scaleY: 1 }] },
};
const GLOW = { from: { opacity: 1 }, to: { opacity: 0.35 } };
const ROLL = {
  "0%": { transform: [{ translateX: 3 }, { translateY: 0 }] },
  "25%": { transform: [{ translateX: 0 }, { translateY: 3 }] },
  "50%": { transform: [{ translateX: -3 }, { translateY: 0 }] },
  "75%": { transform: [{ translateX: 0 }, { translateY: -3 }] },
  "100%": { transform: [{ translateX: 3 }, { translateY: 0 }] },
};
const TWITCH = {
  "0%": { transform: [{ rotate: "0deg" }] },
  "60%": { transform: [{ rotate: "0deg" }] },
  "70%": { transform: [{ rotate: "-14deg" }] },
  "80%": { transform: [{ rotate: "10deg" }] },
  "90%": { transform: [{ rotate: "-14deg" }] },
  "100%": { transform: [{ rotate: "0deg" }] },
};
const FOREVER = { animationIterationCount: "infinite" } as const;
const BACK_AND_FORTH = {
  ...FOREVER,
  animationTimingFunction: "ease-in-out",
  animationDirection: "alternate",
} as const;

const STILL = { antenna: null, pupil: null, light: null, eyes: null };
const AWAKE = { ...STILL, eyes: { ...FOREVER, animationName: BLINK, animationDuration: 4400 } };
const MOVES = {
  still: STILL,
  // The lamp is off until Clanki does something, and stays lit while it waits for the user.
  resting: { ...AWAKE, light: { opacity: 0.35 } },
  writing: AWAKE,
  thinking: {
    ...AWAKE,
    antenna: {
      ...FOREVER,
      animationName: TWITCH,
      animationDuration: 1400,
      animationTimingFunction: "ease-in-out",
    },
    pupil: {
      ...FOREVER,
      animationName: ROLL,
      animationDuration: 1100,
      animationTimingFunction: "linear",
    },
    light: {
      ...BACK_AND_FORTH,
      animationName: GLOW,
      animationDuration: 350,
      animationTimingFunction: steps(1),
    },
  },
} as const;

/** A box with round corners, at its place in the drawing. An edge makes it larger on all sides. */
function Part({ at: [x, y, width, height], radius, color, edge = 0, turn = 0 }: PartProps) {
  return (
    <View
      style={{
        position: "absolute",
        left: x - 15 - edge,
        top: y - 4 - edge,
        width: width + 2 * edge,
        height: height + 2 * edge,
        borderRadius: radius + edge,
        backgroundColor: color,
        transform: [{ rotate: `${turn}deg` }],
      }}
    />
  );
}
type PartProps = {
  at: readonly [x: number, y: number, width: number, height: number];
  radius: number;
  color: string;
  edge?: number;
  turn?: number;
};

const STEM = { at: [57.75, 17.75, 4.5, 15.5], radius: 2.25 } as const;
const ARM = { at: [54.25, 8.435, 4.5, 15.13], radius: 2.25, turn: -41.19 } as const;
const BULB = { at: [47.5, 6.5, 11, 11], radius: 5.5 } as const;
const BOLT = { at: [76.5, 51, 12, 12], radius: 3 } as const;
const HEAD = { at: [20, 30, 60, 48], radius: 22 } as const;

/**
 * Clanki itself, doing what it does right now. Drawn with views, because the app has nothing that
 * draws shapes. The web app has the same face in `ClankiFace.tsx`.
 */
export function ClankiFace({ size, state }: { size: number; state: FaceState }) {
  const colors = useColors();
  const moves = MOVES[state];
  const head = useHead(state);
  // One pixel on the screen at every size.
  const edge = DRAWN / size;
  return (
    <View accessibilityElementsHidden style={{ width: size, height: size }}>
      <View style={[WHOLE, { transformOrigin: [0, 0, 0], transform: [{ scale: size / DRAWN }] }]}>
        <Animated.View style={[WHOLE, { transformOrigin: [37, 56, 0] }, head]}>
          <View style={[WHOLE, { transformOrigin: [35, 52, 0], transform: [{ rotate: "-5deg" }] }]}>
            <Animated.View style={[WHOLE, { transformOrigin: [45, 27, 0] }, moves.antenna]}>
              <Part {...STEM} color={colors.faceEdge} edge={edge} />
              <Part {...ARM} color={colors.faceEdge} edge={edge} />
              <Part {...BULB} color={colors.faceEdge} edge={edge} />
              <Part {...STEM} color={CREAM} />
              <Part {...ARM} color={CREAM} />
              <Part {...BULB} color={CREAM} />
              <Animated.View style={[WHOLE, moves.light]}>
                {state === "still" ? (
                  <>
                    <Part {...BULB} color={`${ATTENTION}80`} edge={3.5} />
                    <Part {...BULB} color={colors.faceEdge} edge={edge} />
                  </>
                ) : null}
                <Part {...BULB} color={state === "still" ? ATTENTION : AMBER} />
              </Animated.View>
            </Animated.View>
            <Part {...BOLT} color={colors.faceEdge} edge={edge} />
            <Part {...HEAD} color={colors.faceEdge} edge={edge} />
            <Part {...BOLT} color={TAN} />
            <Part {...HEAD} color={CREAM} />
            <View
              style={[WHOLE, { transformOrigin: [22, 36.5, 0], transform: [{ rotate: "-8deg" }] }]}
            >
              <Part at={[29, 35, 16, 11]} radius={2.5} color={TAN} />
              <Part at={[30.9, 36.9, 2.2, 2.2]} radius={1.1} color={BROWN} />
              <Part at={[40.9, 36.9, 2.2, 2.2]} radius={1.1} color={BROWN} />
              <Part at={[30.9, 41.9, 2.2, 2.2]} radius={1.1} color={BROWN} />
              <Part at={[40.9, 41.9, 2.2, 2.2]} radius={1.1} color={BROWN} />
            </View>
            <Part at={[50, 41, 24, 24]} radius={12} color={AMBER} />
            <Part at={[53.4, 44.4, 17.2, 17.2]} radius={8.6} color={CREAM} />
            <Animated.View style={[WHOLE, moves.pupil]}>
              <Animated.View style={[WHOLE, { transformOrigin: [47, 49, 0] }, moves.eyes]}>
                <Part at={[57, 48, 10, 10]} radius={5} color={BROWN} />
                <Part at={[62.1, 49.5, 3.4, 3.4]} radius={1.7} color={CREAM} />
              </Animated.View>
            </Animated.View>
            <Animated.View style={[WHOLE, { transformOrigin: [22, 52, 0] }, moves.eyes]}>
              <Part at={[32.6, 51.6, 8.8, 8.8]} radius={4.4} color={BROWN} />
              <Part at={[37.1, 53.1, 2.8, 2.8]} radius={1.4} color={CREAM} />
            </Animated.View>
            <Mouth isTalking={state === "writing"} />
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

/** Turns the head from where it is, because an animation that ends makes it jump back. */
function useHead(state: FaceState) {
  const angle = useSharedValue(0);
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- starts an animation
  useEffect(() => {
    switch (state) {
      case "writing":
        angle.set(swing(-3, 3, 300));
        break;
      case "thinking":
        angle.set(swing(-4, 6, 1500));
        break;
      case "resting":
      case "still":
        angle.set(withTiming(0, { duration: 200 }));
    }
  }, [angle, state]);
  return useAnimatedStyle(() => ({ transform: [{ rotate: `${angle.get()}deg` }] }));
}

const swing = (from: number, to: number, duration: number) =>
  withSequence(
    withTiming(from, { duration: duration / 2 }),
    withRepeat(withTiming(to, { duration }), -1, true),
  );

/** A smile. The jaw opens below it, while what is above it shrinks to show the mouth. */
function Mouth({ isTalking }: { isTalking: boolean }) {
  const opening = useSharedValue(0);
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- starts an animation
  useEffect(() => {
    opening.set(isTalking ? swing(0, 0.75, 200) : withTiming(0, { duration: 200 }));
  }, [opening, isTalking]);
  const jaw = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 + opening.get() }] }));
  const lip = useAnimatedStyle(() => ({ transform: [{ scaleY: 1 - opening.get() }] }));
  return (
    <>
      <Animated.View style={[LOWER_PART, jaw]}>
        <View style={[RING, { backgroundColor: BROWN }]} />
      </Animated.View>
      <Animated.View style={[LOWER_PART, lip]}>
        <View style={[RING, { borderWidth: 1.3, borderColor: "transparent" }]}>
          <View style={{ flex: 1, borderRadius: 8.2, backgroundColor: CREAM }} />
        </View>
      </Animated.View>
      <View style={LOWER_PART}>
        <View style={[RING, { borderWidth: 2.6, borderColor: BROWN }]} />
      </View>
      <Part at={[40.7, 65.7, 2.6, 2.6]} radius={1.3} color={BROWN} />
      <Part at={[53.7, 65.7, 2.6, 2.6]} radius={1.3} color={BROWN} />
    </>
  );
}

/** Shows only the lower part of the ring in it. */
const LOWER_PART: ViewStyle = {
  position: "absolute",
  left: 25.7,
  top: 63,
  width: 15.6,
  height: 4.5,
  overflow: "hidden",
  transformOrigin: [7.8, 0, 0],
};
const RING = {
  position: "absolute",
  left: -1.7,
  bottom: 0,
  width: 19,
  height: 19,
  borderRadius: 9.5,
} as const;
