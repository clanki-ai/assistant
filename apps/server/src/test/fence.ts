/** What a tool returned, without the marker for content from outside. */
export const readFenced = (text: string): string =>
  /^<outside_content id="(\w+)">\n([^]*)\n<\/outside_content id="\1">$/.exec(text)?.[2] ??
  `Not marked: ${text}`;
