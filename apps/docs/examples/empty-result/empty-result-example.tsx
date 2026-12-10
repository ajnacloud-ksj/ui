"use client";

import { Button, EmptyResult } from "@ajnacloud/ui";
import { LayoutGrid } from "lucide-react";

export function EmptyResultExample() {
  return (
    <EmptyResult
      icon={<LayoutGrid className="size-6" />}
      headingLevel={3}
      title="You are not a member of any app yet"
      description="To work in an app, add yourself to it on the Apps page, or ask an owner."
      action={<Button variant="primary">Go to Apps</Button>}
    />
  );
}
