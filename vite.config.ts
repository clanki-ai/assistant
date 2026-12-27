import { defineConfig } from "vite-plus";
import { configDefaults } from "vite-plus/test/config";

const useSharedClient =
  "Make requests with `request()` of `@clanki/client`, which checks the response and explains failures to the user.";

const runWithTheClient =
  "Give the effect to `useMutation()` or `defineQuery()`, or to `client.run()` outside of components, so that it has its services.";

const runAtTheEdges =
  "Return the effect, and let the route wrapper or `runEffect()` run it with the services of the server. In a callback, use `Effect.runPromiseWith()`.";

function restrictRunning(message: string) {
  return [
    ...["runPromise", "runPromiseExit", "runSync", "runSyncExit", "runFork", "runCallback"].map(
      (property) => ({ object: "Effect", property, message }),
    ),
    { object: "ManagedRuntime", property: "make", message },
  ];
}

export default defineConfig({
  // `vp run` caches these, and CI keeps the cache between runs. Commands run directly are not cached.
  run: {
    tasks: {
      "check:code": "vp check && effect-tsgo oxlint --config effect.oxlintrc.json --deny-warnings",
      "check:boundaries": "depcruise --config dependency-cruiser.config.ts apps packages",
      "check:deps": "knip --no-config-hints && knip --production",
      "check:tests": "vp test run",
    },
  },
  fmt: {
    ignorePatterns: ["**/routeTree.gen.ts"],
  },
  lint: {
    plugins: [
      "typescript",
      "unicorn",
      "oxc",
      "import",
      "node",
      "promise",
      "react",
      "jsx-a11y",
      "vitest",
    ],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    categories: {
      correctness: "error",
      suspicious: "error",
      perf: "error",
      pedantic: "error",
    },
    rules: {
      "eslint/max-classes-per-file": "off",
      "eslint/max-lines": "off",
      "eslint/max-lines-per-function": "off",
      "eslint/no-await-in-loop": "off",
      "eslint/no-negated-condition": "off",
      "eslint/require-await": "off",
      "eslint/require-unicode-regexp": "off",
      "typescript/prefer-readonly-parameter-types": "off",
      "oxc/no-map-spread": "off",
      "unicorn/prefer-number-coercion": "off",
      "unicorn/prefer-top-level-await": "off",
      "import/max-dependencies": "off",
      "react/jsx-no-constructed-context-values": "off",
      "react/react-in-jsx-scope": "off",
      "jsx-a11y/prefer-tag-over-role": "off",
      "vitest/no-conditional-in-test": "off",
      "eslint/arrow-body-style": "error",
      "eslint/class-methods-use-this": "error",
      "eslint/curly": "error",
      "eslint/default-case-last": "error",
      "eslint/default-param-last": "error",
      "eslint/func-name-matching": "error",
      "eslint/func-names": ["error", "as-needed", { generators: "never" }],
      "eslint/grouped-accessor-pairs": "error",
      "eslint/guard-for-in": "error",
      "eslint/logical-assignment-operators": "error",
      "eslint/new-cap": ["error", { capIsNew: false }],
      "eslint/no-alert": "error",
      "eslint/no-console": "error",
      "eslint/no-div-regex": "error",
      "eslint/no-empty": "error",
      "eslint/no-empty-function": ["error", { allow: ["arrowFunctions"] }],
      "eslint/no-eq-null": "error",
      "eslint/no-implicit-coercion": "error",
      "eslint/no-implicit-globals": "error",
      "eslint/no-labels": "error",
      "eslint/no-lone-blocks": "error",
      "eslint/no-multi-assign": "error",
      "eslint/no-multi-str": "error",
      "eslint/no-new-func": "error",
      "eslint/no-param-reassign": "error",
      "eslint/no-proto": "error",
      "eslint/no-regex-spaces": "error",
      "eslint/no-restricted-imports": [
        "error",
        {
          name: "effect",
          message:
            "Import the module itself, such as `effect/Effect`. The server is not bundled, and this loads all of them.",
        },
        {
          name: "react",
          importNames: ["useCallback", "useMemo"],
          message: "The React Compiler memoizes. Write the plain value or function.",
        },
        {
          name: "@clanki/db",
          importNames: ["getDb"],
          message:
            "Use `query((db) => …)` from `@clanki/db/service`. `getDb()` hides that this needs the database, and a stop does not wait for its statement.",
        },
      ],
      "eslint/no-return-assign": "error",
      "eslint/no-script-url": "error",
      "eslint/no-sequences": "error",
      "eslint/no-template-curly-in-string": "error",
      "eslint/no-unreachable-loop": "error",
      // A function in Effect is a variable, which another function may use before its definition.
      "eslint/no-use-before-define": ["error", { functions: false, variables: false }],
      "eslint/no-useless-assignment": "error",
      "eslint/no-useless-computed-key": "error",
      "eslint/no-var": "error",
      "eslint/object-shorthand": "error",
      "eslint/operator-assignment": "error",
      "eslint/prefer-arrow-callback": "error",
      "eslint/prefer-const": "error",
      "eslint/prefer-exponentiation-operator": "error",
      "eslint/prefer-numeric-literals": "error",
      "eslint/prefer-object-has-own": "error",
      "eslint/prefer-object-spread": "error",
      "eslint/prefer-regex-literals": "error",
      "eslint/prefer-rest-params": "error",
      "eslint/prefer-spread": "error",
      "eslint/prefer-template": "error",
      "eslint/unicode-bom": "error",
      "eslint/yoda": "error",
      "typescript/adjacent-overload-signatures": "error",
      "typescript/array-type": ["error", { default: "array-simple" }],
      "typescript/ban-tslint-comment": "error",
      "typescript/class-literal-property-style": "error",
      "typescript/consistent-generic-constructors": "error",
      "typescript/consistent-indexed-object-style": "error",
      "typescript/consistent-type-assertions": "error",
      "typescript/consistent-type-definitions": ["error", "type"],
      "typescript/consistent-type-exports": "error",
      "typescript/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
      "typescript/dot-notation": "error",
      "typescript/method-signature-style": "error",
      "typescript/no-confusing-void-expression": ["error", { ignoreArrowShorthand: true }],
      "typescript/no-dynamic-delete": "error",
      "typescript/no-empty-object-type": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-import-type-side-effects": "error",
      "typescript/no-inferrable-types": "error",
      "typescript/no-invalid-void-type": "error",
      "typescript/no-namespace": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-require-imports": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/no-unnecessary-qualifier": "error",
      "typescript/non-nullable-type-assertion-style": "error",
      "typescript/only-throw-error": [
        "error",
        {
          allow: [
            { from: "package", package: "@tanstack/router-core", name: "Redirect" },
            { from: "lib", name: "Response" },
          ],
        },
      ],
      "typescript/prefer-find": "error",
      "typescript/prefer-for-of": "error",
      "typescript/prefer-function-type": "error",
      "typescript/prefer-optional-chain": "error",
      "typescript/prefer-readonly": "error",
      "typescript/prefer-reduce-type-parameter": "error",
      "typescript/prefer-regexp-exec": "error",
      "typescript/prefer-return-this-type": "error",
      "typescript/prefer-string-starts-ends-with": "error",
      "typescript/strict-boolean-expressions": [
        "error",
        { allowNullableBoolean: true, allowNullableString: true },
      ],
      "typescript/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
      "typescript/unified-signatures": "error",
      "typescript/use-unknown-in-catch-callback-variable": "error",
      "oxc/bad-bitwise-operator": "error",
      "oxc/no-barrel-file": "error",
      "unicorn/catch-error-name": "error",
      "unicorn/consistent-date-clone": "error",
      "unicorn/consistent-existence-index-check": "error",
      "unicorn/consistent-template-literal-escape": "error",
      "unicorn/error-message": "error",
      "unicorn/explicit-timer-delay": "error",
      "unicorn/no-abusive-eslint-disable": "error",
      "unicorn/no-anonymous-default-export": "error",
      "unicorn/no-array-for-each": "error",
      "unicorn/no-array-method-this-argument": "error",
      "unicorn/no-array-reduce": "error",
      "unicorn/no-console-spaces": "error",
      "unicorn/no-length-as-slice-end": "error",
      "unicorn/no-magic-array-flat-depth": "error",
      "unicorn/no-process-exit": "error",
      "unicorn/no-unreadable-array-destructuring": "error",
      "unicorn/no-useless-collection-argument": "error",
      "unicorn/no-useless-iterator-to-array": "error",
      "unicorn/no-useless-undefined": [
        "error",
        { checkArguments: false, checkArrowFunctionBody: false },
      ],
      "unicorn/prefer-array-index-of": "error",
      "unicorn/prefer-bigint-literals": "error",
      "unicorn/prefer-class-fields": "error",
      "unicorn/prefer-classlist-toggle": "error",
      "unicorn/prefer-default-parameters": "error",
      "unicorn/prefer-dom-node-text-content": "error",
      "unicorn/prefer-export-from": "error",
      "unicorn/prefer-includes": "error",
      "unicorn/prefer-keyboard-event-key": "error",
      "unicorn/prefer-logical-operator-over-ternary": "error",
      "unicorn/prefer-modern-dom-apis": "error",
      "unicorn/prefer-modern-math-apis": "error",
      "unicorn/prefer-module": "error",
      "unicorn/prefer-negative-index": "error",
      "unicorn/prefer-node-protocol": "error",
      "unicorn/prefer-number-properties": "error",
      "unicorn/prefer-object-from-entries": "error",
      "unicorn/prefer-optional-catch-binding": "error",
      "unicorn/prefer-reflect-apply": "error",
      "unicorn/prefer-response-static-json": "error",
      "unicorn/prefer-spread": "error",
      "unicorn/prefer-string-raw": "error",
      "unicorn/prefer-string-trim-start-end": "error",
      "unicorn/prefer-structured-clone": "error",
      "unicorn/relative-url-style": "error",
      "unicorn/require-array-join-separator": "error",
      "unicorn/require-module-attributes": "error",
      "unicorn/switch-case-break-position": "error",
      "unicorn/throw-new-error": "error",
      "import/first": "error",
      "import/newline-after-import": "error",
      "import/no-amd": "error",
      "import/no-anonymous-default-export": "error",
      "import/no-commonjs": "error",
      "import/no-cycle": "error",
      "import/no-default-export": "error",
      "import/no-duplicates": "error",
      "import/no-dynamic-require": "error",
      "import/no-mutable-exports": "error",
      "import/no-named-default": "error",
      "import/no-webpack-loader-syntax": "error",
      "node/callback-return": "error",
      "node/handle-callback-err": "error",
      "node/no-mixed-requires": "error",
      "node/no-path-concat": "error",
      "node/no-process-env": "error",
      "promise/always-return": ["error", { ignoreLastCallback: true }],
      "promise/catch-or-return": ["error", { allowThen: true, allowFinally: true }],
      "promise/no-nesting": "error",
      "promise/no-return-in-finally": "error",
      "promise/no-return-wrap": "error",
      "promise/param-names": "error",
      "promise/spec-only": "error",
      "react/button-has-type": "error",
      "react/hook-use-state": "error",
      "react/invariant": "error",
      "react/jsx-boolean-value": "error",
      "react/jsx-curly-brace-presence": "error",
      "react/jsx-filename-extension": ["error", { extensions: [".tsx"] }],
      "react/jsx-fragments": "error",
      "react/jsx-pascal-case": "error",
      "react/no-clone-element": "error",
      "react/no-danger": "error",
      "react/no-react-children": "error",
      "react/no-redundant-should-component-update": "error",
      "react/no-set-state": "error",
      "react/no-unknown-property": "error",
      "react/only-export-components": "error",
      "react/prefer-function-component": "error",
      "react/rule-suppression": "error",
      "react/self-closing-comp": "error",
      "react/state-in-constructor": "error",
      "react/syntax": "error",
      "react/todo": "error",
      "react/unsupported-syntax": "error",
      "jsx-a11y/anchor-ambiguous-text": "error",
      "jsx-a11y/label-has-associated-control": ["error", { controlComponents: ["Input"] }],
      "vitest/consistent-each-for": "error",
      "vitest/consistent-test-filename": "error",
      "vitest/consistent-test-it": ["error", { fn: "it" }],
      "vitest/consistent-vitest-vi": "error",
      "vitest/no-alias-methods": "error",
      "vitest/no-duplicate-hooks": "error",
      "vitest/no-identical-title": "error",
      "vitest/no-import-node-test": "error",
      "vitest/no-interpolation-in-snapshots": "error",
      "vitest/no-mocks-import": "error",
      "vitest/no-standalone-expect": [
        "error",
        { additionalTestBlockFunctions: ["it.effect", "it.effect.each"] },
      ],
      "vitest/no-test-prefixes": "error",
      "vitest/no-test-return-statement": "error",
      "vitest/no-unneeded-async-expect-function": "error",
      "vitest/prefer-called-exactly-once-with": "error",
      "vitest/prefer-called-once": "error",
      "vitest/prefer-comparison-matcher": "error",
      "vitest/prefer-each": "error",
      "vitest/prefer-equality-matcher": "error",
      "vitest/prefer-hooks-in-order": "error",
      "vitest/prefer-hooks-on-top": "error",
      "vitest/prefer-import-in-mock": "error",
      "vitest/prefer-mock-promise-shorthand": "error",
      "vitest/prefer-spy-on": "error",
      "vitest/prefer-strict-equal": "error",
      "vitest/prefer-to-be": "error",
      "vitest/prefer-to-be-object": "error",
      "vitest/prefer-to-contain": "error",
      "vitest/prefer-to-have-length": "error",
      "vitest/prefer-todo": "error",
      "clanki/no-dropped-effect-error": "error",
      "clanki/no-em-dash-copy": "error",
      "clanki/no-hookless-use-function": "error",
      "clanki/no-raw-error-alert": "error",
      "clanki/no-real-time-wait-in-tests": "error",
      "clanki/no-test-in-loop": "error",
      "clanki/no-test-timeout-or-unreasoned-skip": "error",
      "clanki/no-throw-in-effect": "error",
      "clanki/no-unreasoned-state-sync": "error",
      "clanki/no-wall-clock-in-tests": "error",
      "clanki/require-error-cause": "error",
      "clanki/require-suppression-reason": "error",
      "clanki/rows-only-writes": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
      "vite-plus/vitest-matcher-types": "error",
    },
    env: {
      builtin: true,
    },
    ignorePatterns: ["**/dist/**", "**/node_modules/**", "**/routeTree.gen.ts"],
    overrides: [
      {
        files: ["**/*.{test,spec}.{ts,tsx}"],
        env: {
          vitest: true,
        },
      },
      {
        files: ["**/*.test.ts", "**/scripts/**", "**/testing/**", "**/bin/**", "**/*.config.ts"],
        rules: {
          "eslint/no-console": "off",
          "node/no-process-env": "off",
          "unicorn/no-process-exit": "off",
        },
      },
      {
        // These read or set the environment of a process they start or are.
        files: [
          "apps/desktop/src/{hidden,main,server}.ts",
          "apps/server/src/config/index.ts",
          "packages/home/src/index.ts",
          "packages/providers/src/claude/{index,program}.ts",
          "packages/providers/src/grok/sdk.ts",
        ],
        rules: { "node/no-process-env": "off" },
      },
      {
        files: ["apps/web/src/**", "apps/mobile/**", "packages/client/src/**"],
        rules: {
          "eslint/no-restricted-globals": [
            "error",
            {
              globals: ["fetch", "EventSource", "WebSocket", "XMLHttpRequest"].map((name) => ({
                name,
                message: useSharedClient,
              })),
              checkGlobalObject: true,
            },
          ],
          "eslint/no-restricted-properties": [
            "error",
            { property: "sendBeacon", message: useSharedClient },
          ],
        },
      },
      {
        // The shared client, and tests.
        files: [
          "packages/client/src/request.ts",
          "{apps/web,apps/mobile,packages/client}/**/*.{test,spec}.{ts,tsx}",
        ],
        rules: {
          "eslint/no-restricted-globals": "off",
          "eslint/no-restricted-properties": "off",
        },
      },
      {
        files: ["apps/server/src/api/routes.ts", "apps/server/src/api/routes/**/*.ts"],
        rules: { "clanki/api-route-requires-session": "error" },
      },
      {
        files: ["apps/mobile/**"],
        rules: { "clanki/no-web-markup-in-native-app": "error" },
      },
      {
        // React shows the 0 of `{count && <List />}`.
        files: ["**/*.tsx"],
        rules: {
          "typescript/strict-boolean-expressions": [
            "error",
            { allowNullableBoolean: true, allowNullableString: true, allowNumber: false },
          ],
        },
      },
      {
        // The rows module, and tests that set up their data directly.
        files: [
          "packages/ontology/src/rows.ts",
          "**/*.test.ts",
          "**/testing/**",
          "apps/server/src/test/**",
        ],
        rules: { "clanki/rows-only-writes": "off" },
      },
      {
        // For Effect. Without React, `use()` of a service looks like a hook. `return yield*` of an error
        // looks like a returned value, which the compiler (`noImplicitReturns`) knows better.
        // `Effect.map(Feeds, …)` and `Effect.forEach()` look like those of an array.
        files: ["apps/server/**", "packages/**"],
        rules: {
          "clanki/no-void-effect": "error",
          "react/rules-of-hooks": "off",
          "typescript/consistent-return": "off",
          "unicorn/no-array-callback-reference": "off",
          "unicorn/no-array-for-each": "off",
          "unicorn/no-array-method-this-argument": "off",
        },
      },
      {
        // These are hooks.
        files: ["packages/client/src/react.ts"],
        rules: { "react/rules-of-hooks": "error" },
      },
      {
        // An effect that a test forgets does not reach anyone.
        files: ["**/*.test.ts", "**/testing/**"],
        rules: { "clanki/no-void-effect": "off" },
      },
      {
        files: ["apps/server/**", "packages/**"],
        rules: {
          "eslint/no-restricted-properties": [
            "error",
            ...restrictRunning(runAtTheEdges),
            {
              object: "db",
              property: "transaction",
              message:
                "It throws, because it can lose writes after the database was busy. Write the statements in one `db.batch()`.",
            },
          ],
        },
      },
      {
        files: ["apps/web/src/**", "apps/mobile/src/**", "packages/client/src/**"],
        rules: {
          "eslint/no-restricted-properties": [
            "error",
            ...restrictRunning(runWithTheClient),
            { property: "sendBeacon", message: useSharedClient },
          ],
        },
      },
      {
        // The rest that has `void` there is a promise, such as `navigate()`.
        files: ["apps/web/src/**", "apps/mobile/src/**"],
        rules: { "clanki/no-void-effect": ["error", { from: "@clanki/client/" }] },
      },
      {
        // Starts the services and runs effects with them. Tests and scripts do so for what they need, and
        // `clanki link` is a process of its own, without the services.
        files: [
          "apps/server/src/lib/services.ts",
          "apps/server/scripts/clanki.ts",
          "packages/client/src/client.ts",
          "{apps/server,packages}/**/*.test.ts",
          "packages/**/testing/**",
          "packages/*/scripts/**",
        ],
        rules: { "eslint/no-restricted-properties": "off" },
      },
      {
        files: ["packages/contracts/src/**"],
        rules: { "clanki/no-raw-schema": "error" },
      },
      {
        // The safer forms themselves.
        files: ["packages/contracts/src/schema.ts"],
        rules: { "clanki/no-raw-schema": "off" },
      },
      {
        files: ["apps/web/src/components/ErrorAlert.tsx"],
        rules: { "clanki/no-raw-error-alert": "off" },
      },
      {
        // Tests check that these are refused.
        files: ["**/*.test.ts"],
        rules: { "eslint/no-script-url": "off" },
      },
      {
        // Loaded by a tool or framework that asks for a default export.
        files: ["**/*.config.ts", "apps/mobile/src/app/**", "packages/oxlint-plugin/src/index.ts"],
        rules: { "import/no-default-export": "off" },
      },
      {
        // TanStack Router takes care of hot reload for the components of a route.
        files: ["apps/web/src/routes/**"],
        rules: { "react/only-export-components": "off" },
      },
      {
        // Only interfaces merge with the declarations of a library.
        files: ["**/*.d.ts"],
        rules: { "typescript/consistent-type-definitions": "off" },
      },
      {
        // Written by the shadcn CLI, which overwrites changes made here.
        files: ["apps/web/src/components/ui/**", "apps/web/src/hooks/use-mobile.ts"],
        rules: {
          "clanki/no-unreasoned-state-sync": "off",
          "eslint/arrow-body-style": "off",
          "eslint/no-implicit-coercion": "off",
          "eslint/no-param-reassign": "off",
          "eslint/no-restricted-imports": "off",
          "eslint/no-shadow": "off",
          "jsx-a11y/label-has-associated-control": "off",
          "react/button-has-type": "off",
          "react/hook-use-state": "off",
          "react/only-export-components": "off",
          "react/set-state-in-effect": "off",
          "typescript/no-confusing-void-expression": "off",
          "typescript/no-unsafe-type-assertion": "off",
          "typescript/strict-boolean-expressions": "off",
          "unicorn/no-negated-condition": "off",
          "unicorn/no-useless-undefined": "off",
        },
      },
    ],
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
      {
        name: "clanki",
        specifier: "./packages/oxlint-plugin/src/index.ts",
      },
    ],
  },
  test: {
    // CI tests only what a pull request affects (`--changed`), and everything when one of these changes.
    // Version upgrades from the catalog change only the pnpm files.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      "**/pnpm-lock.yaml",
      "**/pnpm-workspace.yaml",
    ],
    projects: [
      "apps/*",
      "packages/*",
      { test: { name: "scripts", include: ["scripts/*.test.ts"] } },
    ],
  },
});
