import { ruleTester } from "../testing/rule-tester.ts";
import { noHooklessUseFunction } from "./no-hookless-use-function.ts";

ruleTester.run("no-hookless-use-function", noHooklessUseFunction, {
  valid: [
    "function useCount() { return useState(0); }",
    "const useTheme = () => use(ThemeContext);",
    "const useSession = () => React.useContext(SessionContext);",
    "function formatCount(count: number) { return String(count); }",
  ],
  invalid: [
    { code: "function useLabel(count: number) { return String(count); }", errors: 1 },
    {
      code: "const useHandler = () => () => useState(0);",
      errors: [{ message: /^`useHandler` calls no hooks/ }],
    },
  ],
});
