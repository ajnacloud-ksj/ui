"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Popover } from "@/components/popover";
import { Spinner } from "@/components/spinner";
import { cn } from "@/utils";

import { readBuildEnv } from "./build-env.js";
import { buildLabel, buildsDiffer, type BuildStamp } from "./build-label.js";

/** The body of the SDK's GET /v1/meta/build that BuildInfo shows. */
export interface ApiBuild {
  commit: string | null;
  ref: string | null;
  built_at: string | null;
  sdk?: string;
}

export interface BuildInfoProps {
  /** The UI's commit. Defaults to import.meta.env.VITE_AJNA_BUILD_COMMIT; null means unknown. */
  commit?: string | null;
  /** The UI's branch. Defaults to import.meta.env.VITE_AJNA_BUILD_REF. */
  gitRef?: string | null;
  /** The UI's UTC build time. Defaults to import.meta.env.VITE_AJNA_BUILD_TIME. */
  time?: string | null;
  /** Reads the API's build. When given, the label opens a popover that compares both builds. */
  fetchApiBuild?: () => Promise<ApiBuild>;
  className?: string;
}

type ApiState =
  | { status: "loading" }
  | { status: "ready"; build: ApiBuild }
  | { status: "error" };

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function toApiBuild(value: unknown): ApiBuild {
  const body = (typeof value === "object" && value !== null ? value : {}) as {
    [key: string]: unknown;
  };
  return {
    commit: text(body.commit),
    ref: text(body.ref),
    built_at: text(body.built_at),
    sdk: text(body.sdk) ?? undefined,
  };
}

const labelClasses =
  "min-w-0 truncate font-ajna text-xs leading-4 tabular-nums text-ajna-muted-foreground";

export function BuildInfo({
  commit,
  gitRef,
  time,
  fetchApiBuild,
  className,
}: BuildInfoProps) {
  const env = readBuildEnv();
  const ui: BuildStamp = {
    commit: commit === undefined ? env.commit : commit,
    ref: gitRef === undefined ? env.ref : gitRef,
    time: time === undefined ? env.time : time,
  };
  const label = buildLabel(ui);
  const uiTime = text(ui.time);
  const [api, setApi] = useState<ApiState>({ status: "loading" });
  const request = useRef(0);

  useEffect(() => {
    return () => {
      request.current += 1;
    };
  }, []);

  if (label === null) return null;

  if (!fetchApiBuild) {
    return (
      <span
        data-ajna-component="build-info"
        className={cn(labelClasses, className)}
      >
        {label}
      </span>
    );
  }

  async function load(fetcher: () => Promise<ApiBuild>) {
    const id = ++request.current;
    setApi({ status: "loading" });
    try {
      const build = toApiBuild(await fetcher());
      if (id === request.current) setApi({ status: "ready", build });
    } catch {
      if (id === request.current) setApi({ status: "error" });
    }
  }

  const apiLabel =
    api.status === "ready"
      ? buildLabel({ commit: api.build.commit, ref: api.build.ref })
      : null;
  const mismatch =
    api.status === "ready" && buildsDiffer(ui.commit, api.build.commit);

  return (
    <Popover.Root
      onOpenChange={(open) => {
        if (open) void load(fetchApiBuild);
      }}
    >
      <Popover.Trigger
        data-ajna-component="build-info"
        className={cn(
          labelClasses,
          "cursor-pointer rounded-ajna-sm border-0 bg-transparent p-0 text-left outline-none hover:text-ajna-foreground focus-visible:ring-2 focus-visible:ring-ajna-ring",
          className,
        )}
      >
        {label}
      </Popover.Trigger>
      <Popover.Content
        side="top"
        align="start"
        data-ajna-component="build-info-content"
        className="w-64 gap-3"
      >
        <Popover.Header>
          <Popover.Title>Build</Popover.Title>
        </Popover.Header>
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs leading-4">
          <dt className="text-ajna-muted-foreground">UI</dt>
          <dd className="m-0 flex min-w-0 flex-col">
            <span data-build-label className="tabular-nums">
              {label}
            </span>
            {uiTime && (
              <time
                dateTime={uiTime}
                className="tabular-nums text-ajna-muted-foreground"
              >
                {uiTime}
              </time>
            )}
          </dd>
          <dt className="text-ajna-muted-foreground">API</dt>
          <dd className="m-0 flex min-w-0 flex-col" aria-live="polite">
            {api.status === "loading" ? (
              <span className="flex items-center gap-2">
                <Spinner size={12} aria-hidden="true" />
                Loading
              </span>
            ) : api.status === "error" ? (
              <span>Unavailable</span>
            ) : (
              <>
                {apiLabel ? (
                  <span data-build-label className="tabular-nums">
                    {apiLabel}
                  </span>
                ) : (
                  <span>Unknown</span>
                )}
                {api.build.built_at && (
                  <time
                    dateTime={api.build.built_at}
                    className="tabular-nums text-ajna-muted-foreground"
                  >
                    {api.build.built_at}
                  </time>
                )}
                {api.build.sdk && (
                  <span className="text-ajna-muted-foreground">
                    SDK {api.build.sdk}
                  </span>
                )}
              </>
            )}
          </dd>
        </dl>
        {mismatch && (
          <p
            data-build-mismatch
            className="m-0 flex items-start gap-2 text-xs leading-4 text-ajna-warning"
          >
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            The UI and the API run different commits.
          </p>
        )}
      </Popover.Content>
    </Popover.Root>
  );
}
