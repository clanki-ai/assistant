import * as Sentry from "@sentry/react";
import { getFeedback, getReplay } from "@sentry/react";
import { log } from "@clanki/contracts/log";

let activeDialog: { open: () => void; close: () => void; removeFromDom: () => void } | null = null;

function getReportContext() {
  return {
    url: window.location.href,
    path: window.location.pathname,
    userAgent: navigator.userAgent,
  };
}

export function registerReportIssueHooks(): void {
  Sentry.getClient()?.on("beforeSendFeedback", (feedbackEvent) => {
    const feedbackContext = feedbackEvent.contexts.feedback;

    feedbackEvent.contexts = {
      ...feedbackEvent.contexts,
      feedback: {
        ...feedbackContext,
        source: "report-issue",
      },
      report: getReportContext(),
    };
  });
}

/**
 * Opens Sentry's feedback form after starting session replay so the report
 * can include recent network activity from the active replay session.
 */
export async function openReportIssueDialog(): Promise<void> {
  const feedback = getFeedback();
  if (!feedback) {
    log.warn("Sentry feedback is not configured");
    return;
  }

  getReplay()?.start();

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
