import type { AiPurpose } from "@clanki/contracts/api/schemas";
import { AI_NOT_CONFIGURED, AppError } from "@clanki/contracts/errors";

export class AiNotConfigured extends AppError {
  readonly _tag = "AiNotConfigured";

  constructor(purpose: AiPurpose) {
    super(
      `No AI model is chosen for ${purpose === "chat" ? "chats" : "automations"}. Choose one in the settings, under Providers.`,
      AI_NOT_CONFIGURED,
      503,
    );
  }
}

export class ProviderNotFound extends AppError {
  readonly _tag = "ProviderNotFound";

  constructor(name: string) {
    super(`Unknown AI provider "${name}"`, "provider_not_found", 404);
  }
}
