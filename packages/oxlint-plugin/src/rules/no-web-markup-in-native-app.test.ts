import { ruleTester } from "../testing/rule-tester.ts";
import { noWebMarkupInNativeApp } from "./no-web-markup-in-native-app.ts";

ruleTester.run("no-web-markup-in-native-app", noWebMarkupInNativeApp, {
  valid: [
    {
      name: "text in a component whose name ends in Text",
      code: `const a = <View><BodyText>Hello {ok ? "you" : "all"}</BodyText></View>;`,
    },
    {
      name: "an item of a native menu",
      code: "const a = <Stack.Toolbar.MenuAction>Apps</Stack.Toolbar.MenuAction>;",
    },
    {
      name: "a button of a native toolbar",
      code: "const a = <Stack.Toolbar.Button>Cancel</Stack.Toolbar.Button>;",
    },
    {
      name: "text of a prop",
      code: `const a = <Button label={ok ? "Yes" : "No"} />;`,
    },
    {
      name: "an element of a prop that holds the text",
      code: "const a = <Alert action={<>Go on</>} />;",
    },
  ],
  invalid: [
    { name: "text in another component", code: "const a = <View>Hello</View>;", errors: 1 },
    {
      name: "text that shows only sometimes",
      code: `const a = <View>{ok ? "Yes" : null}{ok && \`No \${name}\`}</View>;`,
      errors: 2,
    },
    { name: "text in a fragment", code: "const a = <View><>Hello</></View>;", errors: 1 },
    {
      name: "text in an element inside Text",
      code: "const a = <Text><View>Hello</View></Text>;",
      errors: 1,
    },
    { name: "a web element", code: "const a = <div />;", errors: 1 },
  ],
});
