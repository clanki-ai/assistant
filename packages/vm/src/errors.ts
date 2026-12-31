import { AppError } from "@clanki/contracts/errors";

/** This computer cannot run a VM, so trying again does not help. */
export class VmUnsupported extends AppError {
  readonly _tag = "VmUnsupported";

  constructor(message: string) {
    super(message, "vm_unsupported", 501);
  }
}

export class VmFailed extends AppError {
  readonly _tag = "VmFailed";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "vm_failed", 502, options);
  }
}

export class PageUnreadable extends AppError {
  readonly _tag = "PageUnreadable";

  constructor(message: string) {
    super(message, "page_unreadable", 502);
  }
}

/** The element is not on the page now, or it is no longer the one that was inspected. */
export class PageChanged extends AppError {
  readonly _tag = "PageChanged";

  constructor(message: string) {
    super(message, "page_changed", 409);
  }
}

/** The element is of a kind for which this cannot be done, so nothing happened. */
export class ActionImpossible extends AppError {
  readonly _tag = "ActionImpossible";

  constructor(message: string) {
    super(message, "action_impossible", 422);
  }
}

/** Nothing is wrong, so trying again later can help. */
export class NoBrowserFree extends AppError {
  readonly _tag = "NoBrowserFree";

  constructor() {
    super(
      "Nothing was opened, because all browsers are in use by other work. Try again later.",
      "no_browser_free",
      503,
    );
  }
}
