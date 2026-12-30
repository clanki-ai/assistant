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
