import {
  type ComponentPropsWithoutRef,
  forwardRef,
  type ReactNode,
} from "react";

import { cn } from "@/utils";

export interface PageHeaderProps extends Omit<
  ComponentPropsWithoutRef<"div">,
  "title"
> {
  /** The page's one h1. Say what the page holds, for example "People in Acme Nurseries". */
  title: string;
  /** One line that says what the page is for. Not a repeat of the title. */
  description?: ReactNode;
  /** The total in the set the page lists. 0 is shown; leave it out when the number means nothing. */
  count?: number;
  /** Decorative artwork before the title, for example an app's icon tile. Hidden from screen readers. */
  media?: ReactNode;
  /** The trail to this page (a list of links). Placed in a nav labelled "Breadcrumb", before the title. */
  breadcrumb?: ReactNode;
  /** The page's main actions, at the end of the header. */
  actions?: ReactNode;
}

/**
 * The top of a page: where it is, what it holds, what it is for, and what you can do.
 * One shape for every app (moved here from the apps' own copies).
 */
export const PageHeader = forwardRef<HTMLDivElement, PageHeaderProps>(
  function PageHeader(
    {
      title,
      description,
      count,
      media,
      breadcrumb,
      actions,
      className,
      ...props
    },
    ref,
  ) {
    return (
      <div
        {...props}
        ref={ref}
        data-ajna-component="page-header"
        data-slot="page-header"
        className={cn(
          "box-border flex w-full min-w-0 flex-col gap-3 font-ajna text-ajna-foreground",
          className,
        )}
      >
        {breadcrumb != null && (
          <nav
            aria-label="Breadcrumb"
            data-slot="page-header-breadcrumb"
            className="text-sm text-ajna-muted-foreground"
          >
            {breadcrumb}
          </nav>
        )}
        <div className="flex flex-wrap items-end justify-between gap-4">
          {/* flex 1 1 20rem: on a narrow screen the actions wrap below the title (a
              flex-1 class would set the basis to 0 and squeeze the title). */}
          <div
            data-slot="page-header-title"
            className="flex min-w-0 items-center gap-3.5"
            style={{ flex: "1 1 20rem" }}
          >
            {media != null && (
              <div
                aria-hidden="true"
                data-slot="page-header-media"
                className="flex shrink-0 items-center justify-center"
              >
                {media}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="m-0 break-words text-[1.75rem] font-black leading-tight tracking-tight">
                {title}
                {count != null && (
                  <span className="text-base font-normal tabular-nums text-ajna-muted-foreground">
                    {` (${count})`}
                  </span>
                )}
              </h1>
              {description != null && (
                <p className="mb-0 mt-1.5 max-w-2xl text-sm text-ajna-muted-foreground">
                  {description}
                </p>
              )}
            </div>
          </div>
          {actions != null && (
            <div
              data-slot="page-header-actions"
              className="flex shrink-0 flex-wrap items-center gap-2"
            >
              {actions}
            </div>
          )}
        </div>
      </div>
    );
  },
);
PageHeader.displayName = "PageHeader";
