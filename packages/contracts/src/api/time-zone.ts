import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** A name such as Europe/Amsterdam. Not an offset such as +02:00, which has no summer time. */
export const timeZoneNameSchema = Schema.String.check(
  Schema.makeFilter(
    (name) =>
      (/^[a-z]/i.test(name) && Option.isSome(DateTime.zoneMakeNamed(name))) ||
      "Enter a time zone such as Europe/Amsterdam",
  ),
);

/** Null follows the computer that runs Clanki. */
export const chooseTimeZoneSchema = Schema.Struct({ chosen: Schema.NullOr(timeZoneNameSchema) });

export const timeZoneSchema = Schema.Struct({
  ...chooseTimeZoneSchema.fields,
  /** Of the computer that runs Clanki. */
  automatic: Schema.String,
});
