"use client";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Button,
  PageHeader,
} from "@ajnacloud/ui";

export function PageHeaderExample() {
  return (
    <PageHeader
      breadcrumb={
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="#">Apps</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink href="#">Plant Manager</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Members</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      }
      media={
        <span className="flex size-12 items-center justify-center rounded-xl bg-green-700 text-xl font-black text-white">
          P
        </span>
      }
      title="Members of Plant Manager"
      count={5}
      description="Their role in Plant Manager decides what they can see and do in it."
      actions={<Button variant="primary">Invite to Plant Manager</Button>}
    />
  );
}
