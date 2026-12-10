import { createElement, forwardRef, type ReactNode } from "react";

import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  type EmptyProps,
  EmptyTitle,
} from "@/components/empty";
import { IconStack } from "@/components/icon-stack";
import { cn } from "@/utils";

export interface EmptyResultProps extends Omit<EmptyProps, "title"> {
  /** The artwork (an icon), drawn on an IconStack. Decorative: hidden from screen readers. */
  icon: ReactNode;
  /** The heading level in the host's outline: 2 under a page's h1, 3 inside a section. */
  headingLevel: 2 | 3 | 4;
  /** What is empty, in words, for example "No people match". */
  title: ReactNode;
  /** Why it is empty, or what the person can do. */
  description?: ReactNode;
  /** The next step: one link or button. */
  action?: ReactNode;
}

/** An empty list or page that says what is empty and what to do next (moved here from the apps). */
export const EmptyResult = forwardRef<HTMLDivElement, EmptyResultProps>(
  function EmptyResult(
    { icon, headingLevel, title, description, action, className, ...props },
    ref,
  ) {
    return (
      <Empty
        {...props}
        ref={ref}
        className={cn(
          "rounded-xl border border-ajna-border bg-ajna-card py-12",
          className,
        )}
      >
        <EmptyHeader>
          <IconStack aria-hidden="true" className="text-ajna-primary">
            {icon}
          </IconStack>
          <EmptyTitle render={createElement(`h${headingLevel}`)}>
            {title}
          </EmptyTitle>
          {description != null && (
            <EmptyDescription>{description}</EmptyDescription>
          )}
        </EmptyHeader>
        {action != null && <EmptyContent>{action}</EmptyContent>}
      </Empty>
    );
  },
);
EmptyResult.displayName = "EmptyResult";
