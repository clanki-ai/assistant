import { ruleTester } from "../testing/rule-tester.ts";
import { requireErrorCause } from "./require-error-cause.ts";

ruleTester.run("require-error-cause", requireErrorCause, {
  valid: [
    "try { run(); } catch (error) { throw new Error('Failed', { cause: error }); }",
    "try { run(); } catch (error) { throw error; }",
    "try { run(); } catch { throw new Error('Failed'); }",
    "try { run(); } catch (error) { report(() => { throw new Error('later'); }); }",
    "throw new Error('Failed');",
  ],
  invalid: [
    {
      code: "try { run(); } catch (error) { throw new AppError('Failed', 'failed', 500); }",
      errors: [{ message: /^Keep the caught error/ }],
    },
    {
      code: "try { run(); } catch (error) { if (bad) { throw new Error(String(error)); } }",
      errors: 1,
    },
  ],
});
