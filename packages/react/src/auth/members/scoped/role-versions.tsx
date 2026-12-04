import { useEffect, useState } from "react";

import { Banner } from "@/components/banner";

import { roleChanges } from "./role-rules";
import { type ScopeMembersApi, scopeMembersErrorMessage } from "./scope-api";
import type { RoleDefinition, ScopeId } from "./scope-contract";

interface RoleVersionsProps {
  api: ScopeMembersApi;
  scope: ScopeId;
  name: string;
}

type VersionsLoad =
  | { name: string; state: "failed"; error: unknown }
  | { name: string; state: "ready"; versions: RoleDefinition[] };

/** Every saved version of one role: who, when, and what changed from the version before. */
export function RoleVersions({ api, scope, name }: RoleVersionsProps) {
  const [load, setLoad] = useState<VersionsLoad | null>(null);
  useEffect(() => {
    let live = true;
    api.roleVersions(scope, name).then(
      (versions) => live && setLoad({ name, state: "ready", versions }),
      (error: unknown) => live && setLoad({ name, state: "failed", error }),
    );
    return () => {
      live = false;
    };
  }, [api, scope, name]);

  if (!load || load.name !== name) return <p>Loading versions…</p>;
  if (load.state === "failed")
    return (
      <Banner
        variant="destructive"
        data-testid="role-versions-error"
        title={`Versions of ${name}`}
        description={scopeMembersErrorMessage(load.error)}
      />
    );
  const ordered = [...load.versions].sort((a, b) => b.version - a.version);
  return (
    <section aria-label={`Versions of ${name}`} data-testid="role-versions">
      <h3 className="text-sm font-semibold">Versions of {name}</h3>
      <ul className="space-y-1 text-sm">
        {ordered.map((v) => {
          const before = load.versions.find((o) => o.version === v.version - 1);
          const c = roleChanges(before ?? null, v);
          return (
            <li key={v.version} data-testid={`role-version-${v.version}`}>
              Version {v.version} · {v.updated_at} · {v.updated_by} · base{" "}
              {v.base}
              {c.added.length > 0 && ` · added ${c.added.join(", ")}`}
              {c.removed.length > 0 && ` · removed ${c.removed.join(", ")}`}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
