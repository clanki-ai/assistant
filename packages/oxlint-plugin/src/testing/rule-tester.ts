import { describe, it } from "vite-plus/test";
import { RuleTester } from "vite-plus/lint/plugins-dev";

/* oxlint-disable vitest/valid-title, vitest/valid-describe-callback, vitest/expect-expect -- hands the functions of vitest to the RuleTester */
RuleTester.describe = (name, cases) => {
  describe(name, cases);
};
RuleTester.it = (name, check) => {
  it(name, check);
};

export const ruleTester = new RuleTester({ languageOptions: { parserOptions: { lang: "tsx" } } });
