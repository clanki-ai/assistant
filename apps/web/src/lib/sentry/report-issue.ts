import { getFeedback } from "@sentry/react";
import { log } from "@clanki/contracts/log";

let activeDialog: { removeFromDom: () => void } | null = null;

export async function openReportIssueDialog(): Promise<void> {
  const feedback = getFeedback();
  if (!feedback) {
    log.warn("Sentry feedback is not configured");
    return;
  }

  activeDialog?.removeFromDom();

  const dialog = await feedback.createForm({
    formTitle: "Report an issue",
    messagePlaceholder: "What went wrong? Include steps to reproduce if you can.",
    submitButtonLabel: "Send report",
    successMessageText: "Thanks, we received your report.",
    tags: {
      source: "report-issue",
    },
  });

  activeDialog = dialog;
  dialog.appendToDom();
  dialog.open();
}
