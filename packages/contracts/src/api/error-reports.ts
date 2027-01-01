import * as Schema from "effect/Schema";

export const switchErrorReportsSchema = Schema.Struct({ isOn: Schema.Boolean });

export const errorReportsSchema = Schema.Struct({
  /** Where reports go. Null when whoever built this Clanki collects none. */
  dsn: Schema.NullOr(Schema.String),
  /** Null until the owner chose, and nothing is sent until then. */
  isOn: Schema.NullOr(Schema.Boolean),
});

/** In the format of Sentry. */
export const errorReportSchema = Schema.Struct({ envelope: Schema.String });
