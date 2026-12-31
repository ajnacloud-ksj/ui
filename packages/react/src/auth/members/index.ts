export { MembersBlock } from "./members-block";
export type { MembersBlockProps } from "./members-block";
export {
  MEMBERS_ERROR_CODES,
  MembersError,
  membersApi,
  membersErrorMessage,
} from "./members-api";
export {
  LEGACY_REMOVAL_CONDITION,
  MEMBER_ACTIONS_H3,
  MEMBER_ACTIONS_LEGACY,
  MEMBER_ACTIONS_UNAVAILABLE_MESSAGE,
  MemberActionsUnavailableError,
  SUSPEND_REASON_MAX,
  memberActionsMode,
  setMemberAccess,
} from "./member-actions";
export type { MemberAccessOptions, MemberActionsMode } from "./member-actions";
export type {
  InviteBody,
  InviteResult,
  ListQuery,
  Member,
  MemberPage,
  MembersApi,
  MembersApiOptions,
  MembersCapabilities,
  MembersErrorCode,
  MembersFetch,
  MemberStatus,
  RoleOption,
  WriteOptions,
} from "./members-api";

// The scope-based Members screen (roles and membership, §14/§14a): one screen for the platform,
// an org or an app in an org. It replaces MembersBlock when its hosts move to the scope API.
export { ScopedMembers } from "./scoped/scoped-members";
export type { KnownScopes, ScopedMembersProps } from "./scoped/scoped-members";
export {
  ScopeMembersScreen,
  STEP_UP_TICK_MS,
} from "./scoped/scope-members-screen";
export type { ScopeMembersScreenProps } from "./scoped/scope-members-screen";
export {
  checkEnv,
  loadScopeEnv,
  ScopeMembersError,
  scopeMembersApi,
  scopeMembersErrorMessage,
  withEnv,
} from "./scoped/scope-api";
export type {
  ScopeClientCode,
  ScopeMembersApi,
  ScopeMembersApiOptions,
  ScopeMembersFetch,
} from "./scoped/scope-api";
export {
  assignableRoles,
  can,
  checkScope,
  orgScopeFor,
  sameOrgScope,
  scopeParts,
  leastRole,
  pickScope,
  ScopeContractError,
  stepUpFresh,
  validateMembers,
} from "./scoped/scope-rules";
export type {
  MemberProblem,
  ScopeParts,
  ScopePlace,
} from "./scoped/scope-rules";
export {
  BASE_ROLES,
  INVITE_DAYS,
  MEMBER_STATUSES as SCOPE_MEMBER_STATUSES,
  SCOPE_ENVS,
  SCOPE_ERROR_CODES,
} from "./scoped/scope-contract";
export type {
  AuditEntry,
  AuditPage,
  BaseRole,
  Capability,
  HeldRole,
  InviteInput,
  KnownAnswer as ScopeKnownAnswer,
  Me as ScopeMe,
  Membership,
  MemberStatus as ScopeMemberStatus,
  MemberRoleChanges,
  RoleDefinition,
  RoleDelta,
  ScopeEntry,
  ScopeEnv,
  ScopeErrorCode,
  ScopeId,
  ScopeKind,
} from "./scoped/scope-contract";

// The org admin's role builder for one app in that org (§7a).
export { RoleBuilder } from "./scoped/role-builder";
export type { RoleBuilderProps } from "./scoped/role-builder";
export {
  ROLE_DEFINE_CAPABILITY,
  ROLE_NAME_PATTERN,
} from "./scoped/role-contract";
export type {
  CapabilityMenu,
  MenuCapability,
  RoleInput,
  StarterRole,
} from "./scoped/role-contract";
export {
  draftProblems,
  isBaseRoleName,
  roleChanges,
  unknownCapabilities,
} from "./scoped/role-rules";
export type {
  DraftContext,
  DraftProblem,
  DraftProblemCode,
  RoleChanges,
  RoleDraft,
} from "./scoped/role-rules";
export { membershipActivity } from "./scoped/scope-activity";
export type { MembershipActivityContext } from "./scoped/scope-activity";
