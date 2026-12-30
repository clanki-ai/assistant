import { PreviewCard as HoverCardPrimitive } from "@base-ui/react/preview-card";

import { cn } from "@/lib/utils";

const HoverCard = HoverCardPrimitive.Root;

function HoverCardTrigger({ delay = 200, ...props }: HoverCardPrimitive.Trigger.Props) {
  return <HoverCardPrimitive.Trigger data-slot="hover-card-trigger" delay={delay} {...props} />;
}

function HoverCardContent({
  align,
  className,
  ...props
}: HoverCardPrimitive.Popup.Props & Pick<HoverCardPrimitive.Positioner.Props, "align">) {
  return (
    <HoverCardPrimitive.Portal>
      <HoverCardPrimitive.Positioner className="isolate z-50" align={align} sideOffset={4}>
        <HoverCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            "flex max-h-(--available-height) max-w-(--available-width) origin-(--transform-origin) flex-col overflow-hidden rounded-2xl bg-popover text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 duration-100 outline-none dark:ring-foreground/20 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className,
          )}
          {...props}
        />
      </HoverCardPrimitive.Positioner>
    </HoverCardPrimitive.Portal>
  );
}

export { HoverCard, HoverCardContent, HoverCardTrigger };
