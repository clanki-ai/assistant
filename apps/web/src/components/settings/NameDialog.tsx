import { type ReactNode, useId, useState } from "react";

import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type NameFormProps = {
  title: string;
  description: ReactNode;
  action: string;
  initialName?: string;
  problem: { title: string; error: Error | null };
  isPending: boolean;
  onSubmit: (name: string) => void;
};

/** Stays open until the page closes it, so that it can show what went wrong. */
export function NameDialog({
  open,
  onOpenChange,
  ...form
}: NameFormProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NameForm {...form} />
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  title,
  description,
  action,
  initialName = "",
  problem,
  isPending,
  onSubmit,
}: NameFormProps) {
  const id = useId();
  const [name, setName] = useState(initialName);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(name);
      }}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="font-medium">
          Name
        </label>
        <Input
          id={id}
          required
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
        />
      </div>
      <ErrorAlert title={problem.title} error={problem.error} />
      <Button type="submit" className="self-end" disabled={isPending || !name.trim()}>
        {action}
      </Button>
    </form>
  );
}
