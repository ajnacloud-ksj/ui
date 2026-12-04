/**
 * The role builder's shapes (contract §7a and §14a). An org admin composes a role for ONE app in
 * that org: a name, one base role and capabilities from the app's generated menu. Each save is
 * a new version; the base roles are read-only.
 */
import type { BaseRole, Capability } from "./scope-contract";

/** One capability of an app's generated menu (from the app's code, never hand-made). */
export interface MenuCapability {
  name: Capability;
  label: string;
  /** The tables the handlers behind this capability write. */
  tables: string[];
  /** The tables they read. */
  reads: string[];
  /** Where the code checks it (for support). */
  checked_in: string[];
}

/** An optional starter role from the app's registry. It never names a person. */
export interface StarterRole {
  name: string;
  base: BaseRole;
  capabilities: Capability[];
}

/** `GET /v1/apps/{app_ns}/capability-menu`. */
export interface CapabilityMenu {
  app_ns: string;
  capabilities: MenuCapability[];
  starter_roles: StarterRole[];
}

/** `PUT /v1/scopes/{scope}/roles/{name}`: `expected_version` 0 creates. */
export interface RoleInput {
  base: BaseRole;
  /** The app capabilities added on top of the base role's own list. */
  capabilities: Capability[];
  expected_version: number;
}

/** The capability that lets a person define roles in a scope (§14a). */
export const ROLE_DEFINE_CAPABILITY = "roles.define";

/** A role name: lower case, starts with a letter, at most 40 characters. */
export const ROLE_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;
