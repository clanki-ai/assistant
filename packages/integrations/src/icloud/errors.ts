import { AppError } from "@clanki/contracts/errors";

/** None of these has a cause, because the request that failed holds the password. */
export class IcloudRefused extends AppError {
  readonly _tag = "IcloudRefused";

  constructor() {
    super(
      "Apple did not accept this app-specific password for this address. Check both, or make a new password. Apple removes them when you change the password of your Apple Account.",
      "icloud_key_refused",
      422,
    );
  }
}

export class IcloudUnreachable extends AppError {
  readonly _tag = "IcloudUnreachable";

  constructor() {
    super(
      "Clanki could not get your calendars from iCloud. It tries again later by itself.",
      "icloud_unreachable",
      502,
    );
  }
}

export class IcloudNotConnected extends AppError {
  readonly _tag = "IcloudNotConnected";

  constructor() {
    super("iCloud is not connected.", "integration_not_connected", 409);
  }
}

export class CalendarNotFound extends AppError {
  readonly _tag = "CalendarNotFound";

  constructor() {
    super("This calendar is not in iCloud any more.", "calendar_not_found", 404);
  }
}

export class IcloudExists extends AppError {
  readonly _tag = "IcloudExists";

  constructor(address: string) {
    super(
      `${address} is connected already. Disconnect it before you connect another account.`,
      "icloud_exists",
      409,
    );
  }
}
