import { Image } from "react-native";

import mark from "../../assets/icon.png";

/** Clanki itself, as on the Home Screen. */
export function ClankiMark({ size }: { size: number }) {
  return (
    <Image
      accessible={false}
      source={mark}
      style={{ width: size, height: size, borderRadius: size * 0.24, borderCurve: "continuous" }}
    />
  );
}
