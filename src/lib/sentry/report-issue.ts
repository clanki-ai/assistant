import * as Sentry from "@sentry/react";
import { getFeedback, getReplay } from "@sentry/react";

let activeDialog: { open: () => void; close: () => void; removeFromDom: () => void } | null = null;
let pendingAssociatedEventId: string | null = null;

function getReportContext() {
  return {
    url: window.location.href,
    path: window.location.pathname,
    userAgent: navigator.userAgent,
  };
}

export function registerReportIssueHooks(): void {
  Sentry.getClient()?.on("beforeSendFeedback", (feedbackEvent) => {
    if (!pendingAssociatedEventId) {
      return;
    }

    const feedbackContext = feedbackEvent.contexts.feedback;

    feedbackEvent.contexts = {
      ...feedbackEvent.contexts,
      feedback: {
        ...feedbackContext,
        associated_event_id: pendingAssociatedEventId,
        source: "report-issue",
      },
    };
    pendingAssociatedEventId = null;
  });
}

/**
 * Opens Sentry's feedback form after starting session replay so the report
 * can include recent network activity and a performance trace.
 */
export async function openReportIssueDialog(): Promise<void> {
  const feedback = getFeedback();
  if (!feedback) {
    console.warn("Sentry feedback is not configured");
    return;
  }

  getReplay()?.start();

  pendingAssociatedEventId = Sentry.captureMessage("User reported an issue", {
    level: "info",
    tags: { source: "report-issue" },
    contexts: {
      report: getReportContext(),
    },
  });

  activeDialog?.removeFromDom();

  const dialog = await feedback.createForm({
    formTitle: "Report an issue",
    messagePlaceholder: "What went wrong? Include steps to reproduce if you can.",
    submitButtonLabel: "Send report",
    successMessageText: "Thanks — we received your report.",
    tags: {
      source: "report-issue",
    },
  });

  activeDialog = dialog;
  dialog.appendToDom();
  dialog.open();
}
