"use client";

import { type ApiBuild, BuildInfo, Sidebar } from "@ajnacloud/ui";
import { Home, Settings } from "lucide-react";

// In an app, this reads the API's GET /v1/meta/build with the app's own client.
async function fetchApiBuild(): Promise<ApiBuild> {
  return {
    commit: "9b1d4c07e2a85f63d0c1b7a4e5f29d8c3a6b0e17",
    ref: "develop",
    built_at: "2026-12-20T16:42:09Z",
    sdk: "1.8.0",
  };
}

export function BuildInfoSidebar() {
  return (
    <Sidebar.Provider
      contained
      mobileBreakpoint={0}
      className="h-[360px] overflow-hidden rounded-lg border border-[hsl(var(--ajna-border))] bg-[hsl(var(--ajna-background))]"
    >
      <Sidebar>
        <Sidebar.Content>
          <Sidebar.Menu>
            <Sidebar.MenuButton icon={<Home />} tooltip="Overview" active>
              Overview
            </Sidebar.MenuButton>
            <Sidebar.MenuButton icon={<Settings />} tooltip="Settings">
              Settings
            </Sidebar.MenuButton>
          </Sidebar.Menu>
        </Sidebar.Content>
        <Sidebar.Footer>
          <Sidebar.Trigger />
          <BuildInfo
            commit="4f2a9e1c8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a39"
            gitRef="develop"
            time="2026-12-21T09:15:30Z"
            fetchApiBuild={fetchApiBuild}
            className="group-data-[state=collapsed]/sidebar:hidden"
          />
        </Sidebar.Footer>
      </Sidebar>
    </Sidebar.Provider>
  );
}
