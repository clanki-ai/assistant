import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { gmailNoticeQueryOptions } from "#/lib/integrations/api.ts";
import { dismissGmailNotice } from "#/lib/integrations/client.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Shown after the upgrade that removed the old Gmail connection, until the user closes it. */
export default function GmailNotice() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: isShown = false } = useQuery(gmailNoticeQueryOptions());
  const { mutate: dismiss } = useMutation({
    mutationFn: dismissGmailNotice,
    onMutate: () => queryClient.setQueryData(gmailNoticeQueryOptions().queryKey, false),
  });

  return (
    <AlertDialog
      open={isShown}
      onOpenChange={(open) => {
        if (!open) {
          dismiss();
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Connect Gmail again</AlertDialogTitle>
          <AlertDialogDescription>
            Clanki now reads Gmail with an app password, which brings in new mail within seconds.
            Your old connection was removed, so no new mail arrives until you connect again. The
            mail that you have stays, and Clanki continues from there.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Later</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              dismiss();
              void navigate({ to: ".", search: { settings: "integrations" } });
            }}
          >
            Connect Gmail
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
