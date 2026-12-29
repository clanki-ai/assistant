import { type ReactNode, useId, useState } from "react";

import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";

/** A setting that is on or off. While it changes, it shows what the user chose. */
export function SwitchItem({
  title,
  description,
  isOn,
  isChanging,
  isLocked = false,
  onChange,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Undefined while it is not known. */
  isOn: boolean | undefined;
  isChanging: boolean;
  /** Something else decides it, which the description names. */
  isLocked?: boolean;
  onChange: (isOn: boolean) => void;
  /** What there is to say or do about the setting now, below it. */
  children?: ReactNode;
}) {
  const id = useId();
  const [wanted, setWanted] = useState(false);

  return (
    <Item>
      <ItemContent>
        <ItemTitle className="line-clamp-none">
          <label htmlFor={id}>{title}</label>
        </ItemTitle>
        {description === undefined ? null : (
          <ItemDescription id={`${id}-description`} className="line-clamp-none">
            {description}
          </ItemDescription>
        )}
      </ItemContent>
      <ItemActions>
        <Switch
          id={id}
          aria-describedby={description === undefined ? undefined : `${id}-description`}
          checked={isChanging ? wanted : (isOn ?? false)}
          disabled={isOn === undefined || isChanging || isLocked}
          onCheckedChange={(next) => {
            setWanted(next);
            onChange(next);
          }}
        />
      </ItemActions>
      <div className="min-w-0 basis-full space-y-2 empty:hidden">{children}</div>
    </Item>
  );
}
