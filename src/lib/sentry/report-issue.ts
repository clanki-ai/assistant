import * as Sentry from "@sentry/react";
import { getFeedback, getReplay } from "@sentry/react";

let activeDialog: { open: () => void; close: () => void; removeFromDom: () => void } | null = null;
let pendingReportContext: ReturnType<typeof getReportContext> | null = null;

function getReportContext() {
  return {
    url: window.location.href,
    path: window.location.pathname,
    userAgent: navigator.userAgent,
  };
}

type FeedbackEvent = {
  contexts: {
    feedback?: Record<string, unknown>;
    report?: Record<string, unknown>;
    [key: string]: unknown;
  };
};

export function enrichReportIssueFeedback(
  feedbackEvent: FeedbackEvent,
  reportContext: ReturnType<typeof getReportContext>,
): void {
  const feedbackContext = feedbackEvent.contexts.feedback;

  feedbackEvent.contexts = {
    ...feedbackEvent.contexts,
    feedback: {
      ...feedbackContext,
      source: "report-issue",
    },
    report: reportContext,
  };
}

export function registerReportIssueHooks(): void {
  Sentry.getClient()?.on("beforeSendFeedback", (feedbackEvent) => {
    if (!pendingReportContext) {
      return;
    }

    enrichReportIssueFeedback(feedbackEvent, pendingReportContext);
    pendingReportContext = null;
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
  pendingReportContext = getReportContext();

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
