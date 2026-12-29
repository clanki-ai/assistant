import { ArrowLeft } from "lucide-react";
import { type ReactNode, useState } from "react";

import { deleteSpace, renameSpace } from "@clanki/client/data/spaces";
import { useMutation } from "@clanki/client/react";
import type { Space } from "@clanki/contracts/spaces/types";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ConfirmDialog } from "#/components/settings/ConfirmDialog.tsx";
import { NameDialog } from "#/components/settings/NameDialog.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { SpaceContents } from "#/components/settings/SpaceContents.tsx";
import { SpacePeople } from "#/components/settings/SpacePeople.tsx";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";

export function SpaceDetails({
  space,
  spaces,
  problem,
  onBack,
}: {
  space: Space;
  /** All of them, because a table or an app can be in another one. */
  spaces: readonly Space[];
  problem: ReactNode;
  onBack: () => void;
}) {
  return (
    <div className="space-y-6">
      <SettingsGroup
        title={space.name}
        problem={problem}
        action={
          <Button size="sm" variant="outline" onClick={onBack}>
            <ArrowLeft aria-hidden />
            All spaces
          </Button>
        }
      >
        <SpaceName space={space} />
        <DeleteSpace space={space} />
      </SettingsGroup>
      <SpacePeople space={space} />
      <SpaceContents space={space} spaces={spaces} />
    </div>
  );
}

function SpaceName({ space: { id, name } }: { space: Space }) {
  const [isRenaming, setIsRenaming] = useState(false);
  const rename = useMutation(renameSpace);
  return (
    <Item>
      <ItemContent className="min-w-0">
        <ItemTitle>Name</ItemTitle>
        <ItemDescription className="line-clamp-none wrap-anywhere">{name}</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            rename.reset();
            setIsRenaming(true);
          }}
        >
          Rename
        </Button>
      </ItemActions>
      <NameDialog
        open={isRenaming}
        onOpenChange={setIsRenaming}
        title="Rename this space"
        description="Its guests see this name too."
        action="Save"
        initialName={name}
        problem={{ title: "Could not rename the space", error: rename.error }}
        isPending={rename.isPending}
        onSubmit={(next) =>
          rename.run({ id, name: next }, { onSuccess: () => setIsRenaming(false) })
        }
      />
    </Item>
  );
}

function DeleteSpace({ space: { id, name } }: { space: Space }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const remove = useMutation(deleteSpace);
  return (
    <Item>
      <ItemContent>
        <ItemTitle>Delete this space</ItemTitle>
        <ItemDescription className="line-clamp-none">
          You keep its apps and tables, and nobody else sees them any more.
        </ItemDescription>
        <ErrorAlert title="Could not delete the space" error={remove.error} />
      </ItemContent>
      <ItemActions>
        <Button
          variant="outline"
          size="sm"
          disabled={remove.isPending}
          onClick={() => setIsConfirming(true)}
        >
          Delete
        </Button>
      </ItemActions>
      <ConfirmDialog
        open={isConfirming}
        onOpenChange={setIsConfirming}
        title={`Delete ${name}?`}
        action="Delete"
        isDestructive
        onConfirm={() => remove.run(id)}
      >
        Its apps and tables become private again. Its people are removed, and lose access at once.
      </ConfirmDialog>
    </Item>
  );
}
