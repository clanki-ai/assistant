import { View } from "react-native";
import Animated, { steps } from "react-native-reanimated";

import type { FaceState } from "@clanki/client/face";
import { useColors } from "#/lib/theme.ts";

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
const ROCK = {
  from: { transform: [{ rotate: "-4deg" }] },
  to: { transform: [{ rotate: "6deg" }] },
};
const CHAT = {
  from: { transform: [{ rotate: "-3deg" }] },
  to: { transform: [{ rotate: "3deg" }] },
};
const TALK = { from: { transform: [{ scaleY: 0.3 }] }, to: { transform: [{ scaleY: 1 }] } };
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

const STILL = { head: null, antenna: null, pupil: null, light: null, eyes: null, mouth: null };
const AWAKE = { ...STILL, eyes: { ...FOREVER, animationName: BLINK, animationDuration: 4400 } };
const MOVES = {
  still: STILL,
  resting: {
    ...AWAKE,
    light: { ...BACK_AND_FORTH, animationName: GLOW, animationDuration: 2600 },
  },
  writing: {
    ...AWAKE,
    head: { ...BACK_AND_FORTH, animationName: CHAT, animationDuration: 300 },
    mouth: { ...BACK_AND_FORTH, animationName: TALK, animationDuration: 200 },
  },
  thinking: {
    ...AWAKE,
    head: { ...BACK_AND_FORTH, animationName: ROCK, animationDuration: 1500 },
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
  // One pixel on the screen at every size.
  const edge = DRAWN / size;
  return (
    <View accessibilityElementsHidden style={{ width: size, height: size }}>
      <View style={[WHOLE, { transformOrigin: [0, 0, 0], transform: [{ scale: size / DRAWN }] }]}>
        <Animated.View style={[WHOLE, { transformOrigin: [37, 56, 0] }, moves.head]}>
          <View style={[WHOLE, { transformOrigin: [35, 52, 0], transform: [{ rotate: "-5deg" }] }]}>
            <Animated.View style={[WHOLE, { transformOrigin: [45, 27, 0] }, moves.antenna]}>
              <Part {...STEM} color={colors.faceEdge} edge={edge} />
              <Part {...ARM} color={colors.faceEdge} edge={edge} />
              <Part {...BULB} color={colors.faceEdge} edge={edge} />
              <Part {...STEM} color={CREAM} />
              <Part {...ARM} color={CREAM} />
              <Part {...BULB} color={CREAM} />
              <Animated.View style={[WHOLE, moves.light]}>
                <Part {...BULB} color={AMBER} />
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
            {state === "writing" ? (
              <Animated.View
                style={[
                  {
                    position: "absolute",
                    left: 27.5,
                    top: 61.5,
                    width: 12,
                    height: 7,
                    borderRadius: 1,
                    borderBottomLeftRadius: 6,
                    borderBottomRightRadius: 6,
                    backgroundColor: BROWN,
                    transformOrigin: [6, 1, 0],
                  },
                  moves.mouth,
                ]}
              />
            ) : (
              <RestMouth />
            )}
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

/** A tilde: a hump up and a hump down, with straight pieces between them and at both ends. */
const RestMouth = () => (
  <>
    <Part at={[38.43, 65.61, 4.6, 2.6]} radius={1.3} color={BROWN} turn={-43.7} />
    <Hump x={41.45} isUp />
    <Part at={[45.2, 66.3, 6.6, 2.6]} radius={1.3} color={BROWN} turn={43.7} />
    <Hump x={49.95} isUp={false} />
    <Part at={[53.98, 66.99, 4.6, 2.6]} radius={1.3} color={BROWN} turn={-43.7} />
  </>
);

/** The upper or lower part of a ring. */
const Hump = ({ x, isUp }: { x: number; isUp: boolean }) => (
  <View
    style={{
      position: "absolute",
      left: x - 15,
      top: isUp ? 60.1 : 63.32,
      width: 5.6,
      height: 3.78,
      overflow: "hidden",
    }}
  >
    <View
      style={{
        position: "absolute",
        left: -3.7,
        [isUp ? "top" : "bottom"]: 0,
        width: 13,
        height: 13,
        borderRadius: 6.5,
        borderWidth: 2.6,
        borderColor: BROWN,
      }}
    />
  </View>
);
