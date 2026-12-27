import * as SchemaIssue from "effect/SchemaIssue";

/** Names each field that is wrong. */
export function describeIssues(issue: SchemaIssue.Issue): string {
  const { issues } = SchemaIssue.makeFormatterStandardSchemaV1()(issue);
  return issues
    .map(({ path = [], message }) =>
      path.length === 0 ? message : `${path.map(String).join(".")}: ${message}`,
    )
    .join("; ");
}
