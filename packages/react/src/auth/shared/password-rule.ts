import type { PasswordPolicy } from "../signin/http";

/** The platform password rule in words, from `GET /v1/auth/config`'s `password_policy`. */
export function passwordRuleText(policy: PasswordPolicy | null): string {
  if (policy === null)
    return "Use a password that meets your organisation's rules.";
  const parts = [`at least ${policy.minLength} characters`];
  if (policy.requireUpper) parts.push("an upper-case letter");
  if (policy.requireLower) parts.push("a lower-case letter");
  if (policy.requireDigit) parts.push("a number");
  if (policy.requireSymbol) parts.push("a symbol");
  return `Use ${parts.join(", ")}.`;
}

/**
 * What a proposed password misses under the rule, in words. Empty when it meets the rule, or
 * when the rule is not known (the server still checks every password).
 */
export function passwordRuleProblems(
  policy: PasswordPolicy | null,
  password: string,
): string[] {
  if (policy === null) return [];
  const problems: string[] = [];
  if (password.length < policy.minLength)
    problems.push(`at least ${policy.minLength} characters`);
  if (policy.requireUpper && !/[A-Z]/.test(password))
    problems.push("an upper-case letter");
  if (policy.requireLower && !/[a-z]/.test(password))
    problems.push("a lower-case letter");
  if (policy.requireDigit && !/[0-9]/.test(password)) problems.push("a number");
  if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(password))
    problems.push("a symbol");
  return problems;
}
