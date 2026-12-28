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

/** To try again is safe, because Apple did not get the change. */
export class IcloudNotReached extends AppError {
  readonly _tag = "IcloudNotReached";

  constructor() {
    super(
      "Clanki could not reach iCloud, so nothing was changed. Try again later.",
      "icloud_not_reached",
      502,
    );
  }
}

export class IcloudUnanswered extends AppError {
  readonly _tag = "IcloudUnanswered";

  constructor() {
    super(
      "iCloud gave no answer. The change may still have taken effect, so look in the calendar before you try again.",
      "icloud_unanswered",
      502,
    );
  }
}

export class IcloudNotAccepted extends AppError {
  readonly _tag = "IcloudNotAccepted";

  constructor() {
    super(
      "iCloud did not accept this change, so nothing was changed. Maybe this calendar can only be read.",
      "icloud_not_accepted",
      422,
    );
  }
}

/** The input of a tool that can never be right. */
export class InvalidEvent extends AppError {
  readonly _tag = "InvalidEvent";

  constructor(message: string) {
    super(message, "invalid_event", 400);
  }
}

export class EventNotFound extends AppError {
  readonly _tag = "EventNotFound";

  constructor() {
    super(
      "This event is not in your calendars any more, or it ended more than a month ago.",
      "event_not_found",
      404,
    );
  }
}

export class EventChanged extends AppError {
  readonly _tag = "EventChanged";

  constructor() {
    super(
      "This event was changed somewhere else in the meantime, so Clanki left it as it is. Look at it again first.",
      "event_changed",
      409,
    );
  }
}

export class EventHasGuests extends AppError {
  readonly _tag = "EventHasGuests";

  constructor() {
    super(
      "This event has guests. Apple may mail them when it changes or is deleted, so Clanki does not do that. The user can do it in their own calendar app.",
      "event_has_guests",
      409,
    );
  }
}

export class NothingToChange extends AppError {
  readonly _tag = "NothingToChange";

  constructor() {
    super(
      "The event is like that already, so there is nothing to change.",
      "nothing_to_change",
      409,
    );
  }
}
