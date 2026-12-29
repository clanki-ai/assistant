import { useState } from "react";
import { ActivityIndicator, Share, View } from "react-native";

import {
  addMember,
  inviteAgain,
  inviteNeedQuery,
  reloadInviteNeed,
  removeMember,
} from "@clanki/client/data/spaces";
import { describeMember } from "@clanki/client/member-status";
import { useMutation } from "@clanki/client/react";
import type { InviteNeed, Member, Space } from "@clanki/contracts/spaces/types";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { QrCode } from "#/components/qr-code.tsx";
import { ActionRow, InfoRow, RowAction, RowGroup, Section } from "#/components/section.tsx";
import { askName, confirm } from "#/lib/ask.ts";
import { formatTime } from "#/lib/format-time.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

type Invite = { memberId: string; href: string; hasReplaced: boolean };

const NEEDS: Record<NonNullable<InviteNeed>, string> = {
  "turn-on-connect": "Turn on Connect to add people",
  "sign-in-to-connect": "Sign in to Connect to add people",
};

export function SpacePeople({ space }: { space: Space }) {
  const { data: need, error } = useScreenQuery(inviteNeedQuery());
  const reload = useMutation(reloadInviteNeed);
  const add = useMutation(addMember);
  const [invite, setInvite] = useState<Invite | null>(null);
  const canInvite = need === null;
  const invited = space.members.find(({ id }) => id === invite?.memberId);

  return (
    <Section title="People">
      <LoadError
        title="Could not check whether you can add people"
        error={error}
        isRetrying={reload.isPending}
        onRetry={reload.run}
      />
      {need === undefined && !error ? (
        <ActivityIndicator accessibilityLabel="Checking whether you can add people" />
      ) : null}
      {invite && invited ? <InviteLink invite={invite} member={invited} /> : null}
      <ErrorAlert title="Could not add this person" error={add.error} />
      <RowGroup>
        {need ? (
          <InfoRow
            title={NEEDS[need]}
            detail="Their phones reach your Clanki through it. Open Settings, then Account, in Clanki on the computer that runs it."
          />
        ) : null}
        {space.members.map((member) => (
          <MemberRow
            key={member.id}
            spaceId={space.id}
            member={member}
            canInvite={canInvite}
            onInvite={setInvite}
          />
        ))}
        {canInvite ? (
          <ActionRow
            icon="plus"
            title={add.isPending ? "Making a link…" : "Add person"}
            isDisabled={add.isPending}
            onPress={() =>
              askName({
                title: `Add a person to ${space.name}`,
                message: "You then get a link for them.",
                action: "Make link",
                onName: (name) =>
                  add.run(
                    { id: space.id, name },
                    {
                      onSuccess: ({ member, href }) =>
                        setInvite({ memberId: member.id, href, hasReplaced: false }),
                    },
                  ),
              })
            }
          />
        ) : null}
      </RowGroup>
      <BodyText isMuted>
        Guests only see the apps and tables of this space. They cannot change anything or chat with
        Clanki.
      </BodyText>
    </Section>
  );
}

type MemberRowProps = {
  spaceId: string;
  member: Member;
  canInvite: boolean;
  onInvite: (invite: Invite) => void;
};

function MemberRow({ spaceId, member, canInvite, onInvite }: MemberRowProps) {
  const { id: memberId, name, invitedUntil } = member;
  const again = useMutation(inviteAgain);
  const remove = useMutation(removeMember);
  return (
    <InfoRow title={name} detail={describeMember(member)}>
      <View style={{ flexDirection: "row", gap: 28 }}>
        {canInvite ? (
          <RowAction
            label={again.isPending ? "Making a link…" : "New link"}
            spokenLabel={`New link for ${name}`}
            isDisabled={again.isPending}
            onPress={() =>
              again.run(
                { id: spaceId, memberId },
                {
                  onSuccess: ({ href }) =>
                    onInvite({ memberId, href, hasReplaced: invitedUntil !== null }),
                },
              )
            }
          />
        ) : null}
        <RowAction
          isDestructive
          label={remove.isPending ? "Removing…" : "Remove"}
          spokenLabel={`Remove ${name}`}
          isDisabled={remove.isPending}
          onPress={() =>
            confirm({
              title: `Remove ${name}?`,
              message: "They lose access at once.",
              action: "Remove",
              onConfirm: () => remove.run({ id: spaceId, memberId }),
            })
          }
        />
      </View>
      {again.error ? (
        <ErrorAlert title={`Could not make a link for ${name}`} error={again.error} />
      ) : null}
      {remove.error ? <ErrorAlert title={`Could not remove ${name}`} error={remove.error} /> : null}
    </InfoRow>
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
      <RowGroup>
        <InfoRow
          title={`${name} is connected`}
          detail={`If this was somebody else, remove ${name} from the list.`}
        />
      </RowGroup>
    );
  }
  return (
    <RowGroup>
      <InfoRow
        title={`Link for ${name}`}
        detail={[
          "They scan this code in the Clanki app on their phone. Or send them the link, to paste there.",
          "It works once, for whoever uses it first. You cannot see it again after you leave this page.",
          hasReplaced ? "The link from before does not work any more." : null,
          `Works until ${formatTime(invitedUntil)}.`,
        ]
          .filter((text) => text !== null)
          .join("\n\n")}
      >
        <QrCode text={href} label={`Code that connects the phone of ${name}`} />
        <Button
          isPrimary
          isSmall
          label="Send link"
          onPress={() => void Share.share({ message: href })}
        />
      </InfoRow>
    </RowGroup>
  );
}
