# PostHog post-wizard report

The wizard has completed a deep integration of PostHog analytics into the ontology app. Changes include: adding `PostHogProvider` to the root route with EU-region reverse-proxy configuration, creating a singleton `posthog-node` server-side client, identifying authenticated users in the `_authenticated` layout, and instrumenting 14 events across 9 files covering the full user journey — from sign-in, through AI chat engagement and tool approvals, to Gmail integration setup and background sync activity.

| Event name | Description | File |
|---|---|---|
| `sign_in_clicked` | User clicks the Continue with Google button on the login page. | `src/components/GoogleSignInButton.tsx` |
| `sign_in_failed` | Google OAuth sign-in throws an error on the client side. | `src/components/GoogleSignInButton.tsx` |
| `message_sent` | User submits a message in the AI chat interface. | `src/components/Chat.tsx` |
| `conversation_cleared` | User clears the entire chat conversation history. | `src/components/Chat.tsx` |
| `tool_approved` | User approves an AI-requested tool call in the chat. | `src/components/Chat.tsx` |
| `tool_denied` | User denies an AI-requested tool call in the chat. | `src/components/Chat.tsx` |
| `integration_connect_clicked` | User clicks the button to authorize Gmail OAuth access. | `src/routes/_authenticated/integrations/index.tsx` |
| `integration_add_clicked` | User clicks the button to add the Gmail integration after authorizing. | `src/routes/_authenticated/integrations/index.tsx` |
| `integration_refreshed` | User manually refreshes the Gmail integration status. | `src/routes/_authenticated/integrations/index.tsx` |
| `integration_deleted` | User removes the Gmail integration from their account. | `src/routes/_authenticated/integrations/index.tsx` |
| `integration_created` | A Gmail integration was successfully created via the API. | `src/routes/api/integrations.ts` |
| `integration_synced` | A Gmail integration sync was triggered and completed via the API. | `src/routes/api/integrations/$id/sync.ts` |
| `chat_completed` | The AI chat API processed a user message and returned a response. | `src/routes/api/chat.ts` |
| `gmail_push_handled` | A Gmail push notification was received and processed by the webhook handler. | `src/routes/api/integrations/gmail/push.ts` |

## Next steps

We've built some insights and a dashboard for you to keep an eye on user behavior, based on the events we just instrumented:

- **Dashboard**: [Analytics basics (wizard)](https://eu.posthog.com/project/205209/dashboard/759048)
- [Gmail Integration Setup Funnel](https://eu.posthog.com/project/205209/insights/g2SK0BNc)
- [Daily Active Chat Users](https://eu.posthog.com/project/205209/insights/THlTnS4M)
- [Messages Sent & Conversations Cleared](https://eu.posthog.com/project/205209/insights/q7ZRzTHw)
- [AI Tool Approvals vs Denials](https://eu.posthog.com/project/205209/insights/fAxlx8xi)
- [Sign-in Attempts & Failures](https://eu.posthog.com/project/205209/insights/iCRnUY7A)

## Verify before merging

- [ ] Run a full production build (the wizard only verified the files it touched) and fix any lint or type errors introduced by the generated code.
- [ ] Run the test suite — call sites that were rewritten or instrumented may need updated mocks or fixtures.
- [ ] Add `VITE_PUBLIC_POSTHOG_PROJECT_TOKEN` and `VITE_PUBLIC_POSTHOG_HOST` to `.env.example` and any bootstrap scripts so collaborators know what to set.
- [ ] Wire source-map upload (`posthog-cli sourcemap` or your bundler's upload step) into CI so production stack traces de-minify.
- [ ] Confirm the returning-visitor path also calls `identify` — the current `identify` call is in the `_authenticated` layout and fires on every mount, which correctly covers both fresh logins and returning sessions.

### Agent skill

We've left an agent skill folder in your project. You can use this context for further agent development when using Claude Code. This will help ensure the model provides the most up-to-date approaches for integrating PostHog.
