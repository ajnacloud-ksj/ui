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
export type { ScopedMembersProps } from "./scoped/scoped-members";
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
  InviteInput,
  Me as ScopeMe,
  Membership,
  MemberStatus as ScopeMemberStatus,
  RoleDefinition,
  ScopeEntry,
  ScopeEnv,
  ScopeErrorCode,
  ScopeId,
  ScopeKind,
} from "./scoped/scope-contract";
