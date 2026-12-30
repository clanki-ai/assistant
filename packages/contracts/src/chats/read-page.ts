import * as Schema from "effect/Schema";

export const READ_PAGE_TOOL = "read_page";

/** Without a name before the host, which can make an address look like that of another website. */
const ADDRESS = /^https?:\/\/([^\s/?#@\\]+)([/?#]\S*)?$/;

export const readPageSchema = Schema.Struct({
  address: Schema.String.check(Schema.isPattern(ADDRESS), Schema.isMaxLength(2000)),
});

/** The website, for showing. Not with `URL`, which the phone app has only a part of. */
export const getPageHost = (address: string): string => ADDRESS.exec(address)?.[1] ?? address;
