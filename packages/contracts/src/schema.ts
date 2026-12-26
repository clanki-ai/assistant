/**
 * What the schemas of this package are made of, where Effect Schema itself is easy to use wrongly. The
 * lint rule `no-raw-schema` asks for these. What a schema refuses, it also has to tell the AI, which
 * sees tools as JSON Schema. See `tool-input.ts`.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as SchemaTransformation from "effect/SchemaTransformation";

function withoutProto<T extends object>(record: T): T {
  const copy = { ...record };
  Reflect.deleteProperty(copy, "__proto__");
  return copy;
}

/**
 * An object with any names, such as the headers of a request. Code may fill it step by step. Leaves
 * out `__proto__`, because assigning it changes an object.
 */
export const recordOf = <Value extends Schema.Constraint>(value: Value) =>
  Schema.Record(Schema.String, Schema.mutableKey(value)).pipe(
    Schema.decode({
      decode: SchemaGetter.transform(withoutProto),
      encode: SchemaGetter.passthrough(),
    }),
  );

/** Like `recordOf`, with fields that are always there. */
export const recordWith = <
  const Fields extends Schema.Struct.Fields,
  Value extends Schema.Constraint,
>(
  fields: Fields,
  value: Value,
) =>
  Schema.StructWithRest(Schema.Struct(fields), [
    Schema.Record(Schema.String, Schema.mutableKey(value)),
  ]).pipe(
    Schema.decode({
      decode: SchemaGetter.transform(withoutProto),
      encode: SchemaGetter.passthrough(),
    }),
  );

/** For a field that may be left out. `null` and `undefined` are refused like any wrong value. */
export function withDefault<Value extends Schema.Constraint>(
  schema: Value,
  value: Value["Encoded"],
): Schema.withDecodingDefaultKey<Value> {
  const field = Schema.withDecodingDefaultKey<Value>(Effect.succeed(value))(schema);
  return Schema.annotateEncoded<typeof field>({ default: value })(field);
}

type StrictStruct<Fields extends Schema.Struct.Fields> = Schema.Codec<
  Schema.Struct.Type<Fields>,
  Schema.Struct.Encoded<Fields>,
  Schema.Struct.DecodingServices<Fields>,
  Schema.Struct.EncodingServices<Fields>
>;

/**
 * Refuses other fields, which `Schema.Struct` leaves out without a word. Only its own: the objects in
 * it decide for themselves, unlike with the option `onExcessProperty`. It has no `fields`, because
 * another struct made of them would not be strict.
 */
export function strictStruct<const Fields extends Schema.Struct.Fields>(
  fields: Fields,
): StrictStruct<Fields> {
  const otherKeySchema = Schema.String.check(
    Schema.makeFilter((key) => !Object.hasOwn(fields, key)),
  );
  const nothingSchema = Schema.Never.annotate({ message: "Unrecognized key" });
  const { ast } = Schema.StructWithRest(Schema.Struct(fields), [
    Schema.Record(otherKeySchema, nothingSchema),
  ]).pipe(Schema.annotateEncoded({ additionalProperties: false }));
  return Schema.make<StrictStruct<Fields>>(ast);
}

/** Objects that differ by the value of one field. An unknown value gets a message with the known ones. */
export function unionBy<
  const Key extends string,
  const Members extends readonly [TaggedStruct<Key>, ...Array<TaggedStruct<Key>>],
>(key: Key, members: Members) {
  const known = members.map(({ fields }) => JSON.stringify(fields[key].literal)).join(" | ");
  return Schema.Union(members).annotate({ message: `Expected "${key}" to be ${known}` });
}

type TaggedStruct<Key extends string> = Schema.Constraint & {
  readonly fields: Readonly<Record<Key, { readonly literal: string }>>;
};

/** Trims, which hides the checks that follow from the AI. So `told` repeats them for it. */
const trimmedText = (told: Schema.JsonObject) =>
  Schema.String.check(Schema.makeFilter(() => true, { toJsonSchema: () => [told, true] })).pipe(
    Schema.decode(SchemaTransformation.trim()),
  );

/** Text without the spaces around it, instead of `Schema.Trim`. */
export const trimmed = ({ minLength = 0, maxLength }: { minLength?: number; maxLength: number }) =>
  trimmedText(minLength > 0 ? { minLength, maxLength } : { maxLength }).check(
    Schema.isMinLength(minLength),
    Schema.isMaxLength(maxLength),
  );

export const urlSchema = trimmedText({ format: "uri" }).check(
  Schema.makeFilter((url) => URL.canParse(url) || "Invalid URL"),
);

export const positiveIntSchema = Schema.Int.check(Schema.isGreaterThan(0));
export const nonEmptyStringSchema = Schema.String.check(Schema.isMinLength(1));
