import { getRouteApi, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";

import { addMember, inviteAgain, inviteNeedQuery, removeMember } from "@clanki/client/data/spaces";
import { describeMember } from "@clanki/client/member-status";
import { useMutation, useQuery } from "@clanki/client/react";
import type { InviteNeed, Member, Space } from "@clanki/contracts/spaces/types";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { LinkCode } from "#/components/settings/LinkCode.tsx";
import { NameDialog } from "#/components/settings/NameDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { cn } from "@/lib/utils";

const route = getRouteApi("/_authenticated");

type Invite = { memberId: string; href: string; hasReplaced: boolean };

export function SpacePeople({ space }: { space: Space }) {
  const { data: need, error } = useQuery(inviteNeedQuery());
  const [isAdding, setIsAdding] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [isShowing, setIsShowing] = useState(false);
  const add = useMutation(addMember);
  const canInvite = need === null;
  const invited = space.members.find(({ id }) => id === invite?.memberId);
  const show = (next: Invite) => {
    setInvite(next);
    setIsShowing(true);
  };

  return (
    <SettingsGroup
      title="People"
      description="Guests only see the apps and tables of this space. They cannot change anything or chat with Clanki."
      role="list"
      problem={<ErrorAlert title="Could not check whether you can add people" error={error} />}
      action={
        <Button
          size="sm"
          disabled={!canInvite}
          onClick={() => {
            add.reset();
            setIsAdding(true);
          }}
        >
          <Plus aria-hidden />
          Add person
        </Button>
      }
    >
      {need ? <ConnectNeeded need={need} /> : null}
      {space.members.map((member) => (
        <MemberItem
          key={member.id}
          spaceId={space.id}
          member={member}
          canInvite={canInvite}
          onInvite={show}
        />
      ))}
      {space.members.length === 0 && !need ? (
        <Item role="listitem" className="text-muted-foreground">
          Nobody yet.
        </Item>
      ) : null}
      <NameDialog
        open={isAdding}
        onOpenChange={setIsAdding}
        title={`Add a person to ${space.name}`}
        description="You then get a link for them."
        action="Make link"
        problem={{ title: "Could not add this person", error: add.error }}
        isPending={add.isPending}
        onSubmit={(name) =>
          add.run(
            { id: space.id, name },
            {
              onSuccess: ({ member, href }) => {
                setIsAdding(false);
                show({ memberId: member.id, href, hasReplaced: false });
              },
            },
          )
        }
      />
      <Dialog open={isShowing && invited !== undefined} onOpenChange={setIsShowing}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          {invite && invited ? <InviteLink invite={invite} member={invited} /> : null}
        </DialogContent>
      </Dialog>
    </SettingsGroup>
  );
}

const NEEDS = {
  "turn-on-connect": {
    title: "Turn on Connect to add people",
    action: "Turn on Connect",
  },
  "sign-in-to-connect": {
    title: "Sign in to Connect to add people",
    action: "Sign in to Connect",
  },
};

function ConnectNeeded({ need }: { need: NonNullable<InviteNeed> }) {
  const { session } = route.useRouteContext();
  const isDesktop = session.kind === "desktop";
  const { title, action } = NEEDS[need];
  return (
    <Item role="listitem">
      <ItemContent>
        <ItemTitle className="line-clamp-none">{title}</ItemTitle>
        <ItemDescription className="line-clamp-none">
          {isDesktop
            ? "Their phones reach your Clanki through it."
            : "Their phones reach your Clanki through it. Open Settings, then Account, in Clanki on the computer that runs it."}
        </ItemDescription>
      </ItemContent>
      {isDesktop ? (
        <ItemActions>
          <Link
            to="."
            search={{ settings: "account" }}
            replace
            resetScroll={false}
            className={cn(buttonVariants({ size: "sm", variant: "outline" }))}
          >
            {action}
          </Link>
        </ItemActions>
      ) : null}
    </Item>
  );
}

function MemberItem({
  spaceId,
  member,
  canInvite,
  onInvite,
}: {
  spaceId: string;
  member: Member;
  canInvite: boolean;
  onInvite: (invite: Invite) => void;
}) {
  const { id: memberId, name, invitedUntil } = member;
  const [isConfirming, setIsConfirming] = useState(false);
  const again = useMutation(inviteAgain);
  const remove = useMutation(removeMember);

  return (
    <Item role="listitem">
      <ItemContent className="min-w-0 basis-60">
        <ItemTitle className="line-clamp-none wrap-anywhere">{name}</ItemTitle>
        <ItemDescription className="line-clamp-none">{describeMember(member)}</ItemDescription>
        <ErrorAlert title={`Could not make a link for ${name}`} error={again.error} />
        <ErrorAlert title={`Could not remove ${name}`} error={remove.error} />
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          aria-label={`New link for ${name}`}
          disabled={!canInvite || again.isPending}
          onClick={() =>
            again.run(
              { id: spaceId, memberId },
              {
                onSuccess: ({ href }) =>
                  onInvite({ memberId, href, hasReplaced: invitedUntil !== null }),
              },
            )
          }
        >
          New link
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Remove ${name}`}
          disabled={remove.isPending}
          onClick={() => setIsConfirming(true)}
        >
          Remove
        </Button>
      </ItemActions>
      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Remove ${name}?`}
        action="Remove"
        isDestructive
        onConfirm={() => remove.run({ id: spaceId, memberId })}
      >
        They lose access at once.
      </ConfirmDialog>
    </Item>
  );
}

function InviteLink({
  invite: { href, hasReplaced },
  member: { name, invitedUntil },
}: {
  invite: Invite;
  member: Member;
}) {
  // It works once, so the server forgets it when somebody uses it.
  if (invitedUntil === null) {
    return (
      <DialogHeader>
        <DialogTitle>{name} is connected</DialogTitle>
        <DialogDescription>
          If this was somebody else, close this and remove {name} from the list.
        </DialogDescription>
      </DialogHeader>
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Link for {name}</DialogTitle>
        <DialogDescription>
          On their phone, they open the Clanki app and scan this code, or paste the link that you
          send them.
        </DialogDescription>
      </DialogHeader>
      <p className="text-sm">
        It works once, for whoever uses it first. You cannot see it again after you close this.
        {hasReplaced ? " The link from before does not work any more." : null}
      </p>
      <div className="flex flex-col items-center gap-3">
        <LinkCode
          href={href}
          label={`Code that connects the phone of ${name}`}
          worksUntil={formatEntityDate(invitedUntil)}
        />
      </div>
    </>
  );
}
