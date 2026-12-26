import { ruleTester } from "../testing/rule-tester.ts";
import { noUnreasonedStateSync } from "./no-unreasoned-state-sync.ts";

ruleTester.run("no-unreasoned-state-sync", noUnreasonedStateSync, {
  valid: [
    "const [value] = useState(0);",
    { filename: "a.test.tsx", code: "useEffect(() => {}, []);" },
  ],
  invalid: [
    { code: "useEffect(() => {}, []);", errors: [{ message: /^Reconsider this effect/ }] },
    { code: "React.useLayoutEffect(() => {});", errors: 1 },
  ],
});
