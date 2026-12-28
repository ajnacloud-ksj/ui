/**
 * The ONE platform sign-in page (spec v1.1, section E), built from @ajnacloud/ui parts.
 *
 * It renders the machine's state and nothing else: every rule lives in the machine and the
 * backend. Branding can change the org name and logo only; the platform's line
 * (shared/powered-by.ts) is always shown. The page never logs a password, a code or a token.
 */
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { Banner } from "@/components/banner";
import { Button } from "@/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/field";
import { Input } from "@/components/input";
import { LIGHT_SCOPE_STYLE } from "@/components/light-scope";
import { PasswordInput } from "@/components/password-input";

import { AuthenticatorQr, CodeField } from "../shared/authenticator-parts";
import { passwordRuleText } from "../shared/password-rule";
import { POWERED_BY_LINE } from "../shared/powered-by";
import { type AuthConfig, httpStepsClient } from "./http";
import {
  createSignIn,
  type FlowErrorCode,
  type SignInMachine,
  type SignInState,
} from "./machine";

export interface SignInPageProps {
  config: AuthConfig;
  /** Called once with the same-origin address to go to after a successful sign-in. */
  onDone: (next: string) => void;
  /** For tests and hosts that build their own machine; by default one is built from config. */
  machine?: SignInMachine;
  /** The pending sign-in this page continues (the `?request=` value), or null. */
  request?: string | null;
  /** Why the person is here (spec J2), from `noticeFromReason(?reason=)`. */
  notice?: SignInNotice | null;
  /**
   * An app-level refusal at the continue (`?error=`), from `refusalFromError`. The person is
   * signed in at the door; only the app refused them. The page names it and shows no form.
   */
  refusal?: SignInRefusal | null;
  /** Where the person's apps are (the host's own page), shown with a refusal. */
  appsHref?: string;
  /** Where the person's account is (the host's own page), shown with a refusal. */
  accountHref?: string;
}

/** The app-level refusals the continue names (`?error=`): the cockpit's codes. */
export type SignInRefusal = "NOT_A_MEMBER" | "MEMBERSHIP_SUSPENDED";

const REFUSALS: Readonly<
  Record<SignInRefusal, { title: string; text: (org: string) => string }>
> = {
  NOT_A_MEMBER: {
    title: "No access to this app",
    text: (org) =>
      `You do not have access to this app in ${org}. Ask an admin of ${org} to give you access.`,
  },
  MEMBERSHIP_SUSPENDED: {
    title: "Your access is suspended",
    text: (org) =>
      `Your access to this app in ${org} is suspended. Ask an admin of ${org} to resume it.`,
  },
};

/** The refusal for an `?error=` value: an exact literal match only, never text from the URL. */
export function refusalFromError(
  raw: string | null | undefined,
): SignInRefusal | null {
  return raw === "NOT_A_MEMBER" || raw === "MEMBERSHIP_SUSPENDED" ? raw : null;
}

export type SignInNotice = "idle" | "signed_out";

const NOTICES: Readonly<Record<SignInNotice, string>> = {
  idle: "You were signed out because you were inactive. Sign in again to continue.",
  signed_out: "You are signed out.",
};

/** The notice for a `?reason=` value: an exact literal match only, never text from the URL. */
export function noticeFromReason(
  reason: string | null | undefined,
): SignInNotice | null {
  return reason === "idle" || reason === "signed_out" ? reason : null;
}

/** The card's 44 px controls: white, on the card's light tokens. */
const INPUT = "h-11 bg-ajna-card text-[15px] md:text-[15px]";
const PASSWORD_GROUP = { className: "min-h-11 bg-ajna-card" };
const PASSWORD_INPUT = "h-[42px] text-[15px] md:text-[15px]";
const MUTED_LINE = "m-0 text-[15px] leading-snug text-ajna-muted-foreground";

type FormErrorCode = FlowErrorCode | "empty" | "passwords_differ";

const MESSAGES: Readonly<Record<FormErrorCode, string>> = {
  // One neutral sentence for a wrong password AND a security block on the password step: it must
  // not tell which (SDK #869), so it never mentions a reset.
  invalid_credentials:
    "We could not sign you in. Check your email and password, or wait a few minutes and try again.",
  sign_in_blocked:
    "Sign-in was blocked for security reasons. Wait a few minutes and try again, or ask your administrator.",
  code_mismatch: "That code is not correct. Try again.",
  code_expired: "That code has expired. Ask for a new one.",
  password_policy: "The new password does not meet the rules below.",
  rate_limited: "Too many attempts. Wait a few minutes, then try again.",
  session_expired: "Your sign-in took too long. Start again.",
  reload: "Please reload this page and try again.",
  unavailable:
    "Sign-in is not available right now. Try again in a few minutes.",
  login_id_invalid: "Enter your email or your Login ID.",
  login_id_needs_org:
    "Open your organisation's address to sign in with a Login ID.",
  MEMBERSHIP_SUSPENDED:
    "Your access to this organisation is suspended. Contact your administrator.",
  not_org_member: "You are not a member of this organisation.",
  forbidden: "You cannot sign in here. Ask your administrator for access.",
  admin_mfa_contact_admin:
    "Your account needs an authenticator app. Ask your administrator to set it up.",
  invalid_request: "Sign-in could not be completed. Start again.",
  step_in_progress: "That step was already sent. Wait a moment.",
  mfa_reset_required:
    "Your authenticator must be set up again. Ask your administrator to reset it.",
  request_expired:
    "This sign-in request has expired. Go back to the app and start again.",
  authenticator_name_unavailable:
    "Your authenticator cannot be set up right now. Try again in a few minutes.",
  revoke_failed:
    "You are signed out on this device, but your session could not be ended everywhere. Try again.",
  empty: "Enter your email or your Login ID, and your password.",
  passwords_differ: "The two passwords are not the same.",
};

interface CollectorWindow {
  AmazonCognitoAdvancedSecurityData?: {
    getData(username: string, poolId: string, clientId: string): string;
  };
}

function defaultMachine(
  config: AuthConfig,
  request: string | null,
): SignInMachine {
  const collector = config.collector;
  return createSignIn({
    config: { orgSlug: config.orgSlug, request },
    steps: httpStepsClient({
      doorZone: config.doorZone,
      apiBase: config.apiBase,
    }),
    // The host page loads the provider's risk script only when config.collector is set; its
    // data goes to OUR backend, which passes it to the login brick.
    userContextData: collector
      ? (username) => {
          // The provider's script is outside our code: if it throws, sign in without its data
          // (the provider then decides on less), never fail the sign-in.
          try {
            return (
              globalThis as CollectorWindow
            ).AmazonCognitoAdvancedSecurityData?.getData(
              username,
              collector.poolId,
              collector.clientId,
            );
          } catch {
            return undefined;
          }
        }
      : undefined,
  });
}

function field(form: HTMLFormElement, name: string): string {
  return String(new FormData(form).get(name) ?? "");
}

/** Unix epoch SECONDS as the viewer's local time, HH:MM. */
function localTime(epochSeconds: number): string {
  const d = new Date(epochSeconds * 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * " You can ask for a new code after HH:MM." while that time is still ahead. The clock is read
 * once, when the step's view mounts (a lazy state initializer: render itself stays pure).
 */
function NewCodeAfter({ epochSeconds }: { epochSeconds: number }) {
  const [mountedAt] = useState(() => Date.now());
  if (epochSeconds * 1000 <= mountedAt) return null;
  return <> You can ask for a new code after {localTime(epochSeconds)}.</>;
}

/**
 * The no-working-code text: while a new code is still not allowed, when it will be; once that
 * time has passed, to start again (never "Try again after" a time already gone).
 */
function NoCodeText({ epochSeconds }: { epochSeconds: number }) {
  const [mountedAt] = useState(() => Date.now());
  if (epochSeconds * 1000 > mountedAt) {
    return (
      <>
        You cannot get a new code now. Try again after {localTime(epochSeconds)}
        .
      </>
    );
  }
  return (
    <>You cannot use a code from this sign-in. Start again to get a new code.</>
  );
}

export function SignInPage({
  config,
  onDone,
  machine: given,
  notice = null,
  request = null,
  refusal = null,
  appsHref,
  accountHref,
}: SignInPageProps) {
  const id = useId();
  const machine = useMemo(
    () => given ?? defaultMachine(config, request),
    [given, config, request],
  );
  const [state, setState] = useState<SignInState>(machine.state);
  const [error, setError] = useState<FormErrorCode | undefined>();
  const [pending, setPending] = useState(false);
  const doneSent = useRef(false);
  const shown = useRef(machine);
  useEffect(() => {
    // A new machine (a new config or request) starts from ITS state, not the old one's.
    if (shown.current === machine) return;
    shown.current = machine;
    setState(machine.state);
    setError(undefined);
    setPending(false);
    doneSent.current = false;
  }, [machine]);
  const [askingForgot, setAskingForgot] = useState(false);
  // A logo address whose image did not load: the header then shows as with no logo.
  const [brokenLogo, setBrokenLogo] = useState<string | null>(null);

  useEffect(() => {
    if (state.step === "done" && !doneSent.current) {
      doneSent.current = true;
      onDone(state.next);
    }
  }, [state, onDone]);

  async function run(
    step: () => Promise<{ state: SignInState; error?: FlowErrorCode }>,
  ) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    try {
      const result = await step();
      setState(result.state);
      setError(result.error);
      if (result.state.step !== "password") setAskingForgot(false);
    } finally {
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (askingForgot && state.step === "password") {
      const loginId = field(form, "username").trim();
      if (!loginId) return setError("login_id_invalid");
      void run(() => machine.startForgot(loginId));
      return;
    }
    switch (state.step) {
      case "password": {
        const loginId = field(form, "username").trim();
        const password = field(form, "password");
        if (!loginId || !password) return setError("empty");
        void run(() => machine.submitPassword(loginId, password));
        return;
      }
      case "totp":
        void run(() => machine.submitTotp(field(form, "code")));
        return;
      case "admin_email_code":
        void run(() => machine.submitAdminEmailCode(field(form, "code")));
        return;
      case "mfa_setup":
        void run(() => machine.submitMfaSetupCode(field(form, "code")));
        return;
      case "new_password": {
        const first = field(form, "new_password");
        if (first !== field(form, "new_password_again"))
          return setError("passwords_differ");
        void run(() => machine.submitNewPassword(first));
        return;
      }
      case "forgot_code": {
        const first = field(form, "new_password");
        if (first !== field(form, "new_password_again"))
          return setError("passwords_differ");
        void run(() => machine.confirmForgot(field(form, "code"), first));
        return;
      }
      default:
        return;
    }
  }

  function backToPassword() {
    setAskingForgot(false);
    setError(undefined);
    setState(machine.backToPassword().state);
  }

  const brand = config.branding;
  const logoUrl =
    brand.logoUrl && brand.logoUrl !== brokenLogo ? brand.logoUrl : null;
  let title = "Sign in";
  let body: ReactNode = null;
  let submitLabel = "Sign in";

  if (state.step === "password" && askingForgot) {
    title = "Reset your password";
    submitLabel = "Send a code";
    body = (
      <Field>
        <FieldLabel htmlFor={`${id}-user`} required>
          Email or Login ID
        </FieldLabel>
        <Input
          id={`${id}-user`}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          data-testid="signin-email"
          disabled={pending}
          className={INPUT}
        />
      </Field>
    );
  } else if (state.step === "password") {
    body = (
      <>
        {notice && state.notice !== "password_reset" && (
          <Banner
            variant="info"
            data-testid="signin-notice"
            title={NOTICES[notice]}
          />
        )}
        {state.notice === "password_reset" && (
          <Banner
            variant="success"
            data-testid="signin-notice"
            title="Your password is changed. Sign in with the new one."
          />
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-user`} required>
            Email or Login ID
          </FieldLabel>
          <Input
            id={`${id}-user`}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            data-testid="signin-email"
            disabled={pending}
            className={INPUT}
          />
        </Field>
        <div className="relative">
          <Field>
            <FieldLabel htmlFor={`${id}-password`} required>
              Password
            </FieldLabel>
            <PasswordInput
              id={`${id}-password`}
              name="password"
              autoComplete="current-password"
              data-testid="signin-password"
              disabled={pending}
              className={PASSWORD_INPUT}
              containerProps={PASSWORD_GROUP}
            />
          </Field>
          {/* In the label's row, but after the password in the page: Tab goes from the email
              to the password, not to this link. */}
          {config.forgotPassword && (
            <button
              type="button"
              data-testid="signin-forgot"
              className="absolute right-0 top-0 m-0 cursor-pointer rounded-ajna-sm border-0 bg-transparent p-0 font-ajna text-sm leading-snug text-ajna-link outline-2 outline-offset-2 outline-ajna-ring hover:underline focus-visible:outline"
              onClick={() => {
                setError(undefined);
                setAskingForgot(true);
              }}
            >
              Forgot password?
            </button>
          )}
        </div>
      </>
    );
  } else if (state.step === "totp") {
    title = "Enter your code";
    submitLabel = "Continue";
    body = (
      <CodeField
        data-testid="signin-totp"
        id={`${id}-code`}
        label="The 6-digit code from your authenticator app"
      />
    );
  } else if (state.step === "admin_email_code") {
    // Its own title (ui#50): this code comes from the email. The next
    // step (mfa_setup) adds the authenticator app. SDK #853: a second sign-in
    // in the hour REUSES the first mail's code, so the page names when that
    // mail left and never says a new one was sent; no code is tied to a window.
    title = "Check your email";
    submitLabel = "Continue";
    body = state.codeSent ? (
      <>
        <p
          className="text-sm text-ajna-muted-foreground"
          data-testid="signin-email-code-note"
        >
          Your account needs an authenticator app. We sent a 6-digit code to
          your email at {localTime(state.codeSentAt)}. Enter it below.
          <NewCodeAfter epochSeconds={state.newCodeAfter} />
        </p>
        <CodeField
          data-testid="signin-totp"
          id={`${id}-code`}
          label="The 6-digit code from the email"
        />
      </>
    ) : (
      <div className="space-y-4 text-sm" data-testid="signin-email-code-none">
        <p>
          <NoCodeText epochSeconds={state.newCodeAfter} />
        </p>
        <Button type="button" variant="outline" onClick={backToPassword}>
          Start again
        </Button>
      </div>
    );
  } else if (state.step === "mfa_setup") {
    title = "Set up two-step sign-in";
    submitLabel = "Turn on";
    body = (
      <>
        <p className="text-sm text-ajna-muted-foreground">
          Scan this code with an authenticator app, then enter the 6-digit code
          it shows.
        </p>
        <AuthenticatorQr
          id={id}
          otpauthUri={state.otpauthUri}
          secret={state.secret}
          data-testid="signin-mfa-qr"
        />
        <CodeField
          data-testid="signin-totp"
          id={`${id}-code`}
          label="The 6-digit code from your authenticator app"
        />
      </>
    );
  } else if (state.step === "new_password" || state.step === "forgot_code") {
    title =
      state.step === "new_password"
        ? "Choose your password"
        : "Set a new password";
    submitLabel = "Save password";
    body = (
      <>
        {state.step === "forgot_code" && (
          <>
            <p className="text-sm text-ajna-muted-foreground">
              If the account exists, we sent a code to its email. Enter it
              below.
            </p>
            <CodeField
              data-testid="signin-totp"
              id={`${id}-code`}
              label="The 6-digit code from the email"
            />
          </>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-new`} required>
            New password
          </FieldLabel>
          <PasswordInput
            id={`${id}-new`}
            name="new_password"
            autoComplete="new-password"
            data-testid="signin-new-password"
            disabled={pending}
            className={PASSWORD_INPUT}
            containerProps={PASSWORD_GROUP}
          />
          <FieldDescription>
            {passwordRuleText(config.passwordPolicy)}
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-again`} required>
            Type it again
          </FieldLabel>
          <PasswordInput
            id={`${id}-again`}
            name="new_password_again"
            autoComplete="new-password"
            data-testid="signin-new-password-again"
            disabled={pending}
            className={PASSWORD_INPUT}
            containerProps={PASSWORD_GROUP}
          />
        </Field>
      </>
    );
  } else if (state.step === "not_member") {
    title = "No access here";
    body = (
      <div className="space-y-3 text-sm">
        <p>
          You are not a member of {brand.displayName}. Ask an admin of{" "}
          {brand.displayName} to invite you.
        </p>
        {state.orgs.length > 0 && (
          <>
            <p>Your organisations:</p>
            <ul className="space-y-1">
              {state.orgs.map((org) => (
                <li key={org.slug}>
                  <a
                    className="underline"
                    href={org.door}
                    rel="noopener noreferrer"
                  >
                    {org.display_name || org.slug}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    );
  } else if (state.step === "done") {
    title = "Signing you in…";
  }

  if (refusal) {
    const said = REFUSALS[refusal];
    title = said.title;
    body = (
      <div
        className="space-y-4 text-sm"
        data-testid="signin-refusal"
        data-code={refusal}
      >
        <p>{said.text(brand.displayName)}</p>
        {(appsHref || accountHref) && (
          <div className="flex flex-wrap gap-2">
            {appsHref && (
              <a className="underline" href={appsHref}>
                Your apps
              </a>
            )}
            {accountHref && (
              <a className="underline" href={accountHref}>
                My account
              </a>
            )}
          </div>
        )}
      </div>
    );
  }

  const showForm =
    !refusal &&
    state.step !== "not_member" &&
    state.step !== "done" &&
    // No working emailed code: no code field (any code would be refused).
    !(state.step === "admin_email_code" && !state.codeSent);
  const showBack = state.step !== "password" || askingForgot;

  // "Sign in to <name>" and "Signing you in… to <name>" read as one sentence. Under every other
  // heading the name stands alone.
  const namedAsTarget =
    !refusal &&
    ((state.step === "password" && !askingForgot) || state.step === "done");

  return (
    <main className="box-border grid min-h-dvh place-items-center bg-ajna-background p-6 text-ajna-foreground">
      <div className="flex w-full max-w-[400px] flex-col items-center gap-6">
        {/* The card is white in both themes: an organisation's logo is made for a light
            surface. Only the page behind it follows the theme. */}
        <section
          aria-labelledby={`${id}-title`}
          data-testid="signin-card"
          style={LIGHT_SCOPE_STYLE}
          className="box-border flex w-full flex-col gap-7 rounded-[14px] bg-ajna-card px-[22px] pb-[26px] pt-7 font-ajna text-ajna-card-foreground shadow-[0_1px_2px_rgb(16_24_40_/_0.06),0_12px_32px_rgb(16_24_40_/_0.1)] min-[480px]:px-10 min-[480px]:pb-9 min-[480px]:pt-10"
        >
          <header className="flex flex-col gap-7">
            {/* The height is fixed, so a slow image does not move the form when it loads. */}
            {logoUrl && (
              <img
                src={logoUrl}
                alt={brand.displayName}
                referrerPolicy="no-referrer"
                className="block h-9 max-h-9 min-h-9 w-auto max-w-[220px] self-start object-contain object-left"
                onError={() => setBrokenLogo(logoUrl)}
              />
            )}
            <div className="flex min-w-0 flex-col gap-1.5">
              <h1
                id={`${id}-title`}
                className="m-0 text-2xl font-semibold leading-tight tracking-tight"
              >
                {title}
              </h1>
              {/* The platform's own word "to" marks the name as the organisation's own text.
                  With no org (the platform host), the name is the app being signed into. */}
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className={MUTED_LINE}>
                  {namedAsTarget && "to "}
                  <span
                    className="break-words font-medium text-ajna-foreground"
                    data-testid="signin-org"
                  >
                    {brand.displayName}
                  </span>
                </p>
                {brand.appDisplayName &&
                  brand.appDisplayName !== brand.displayName && (
                    <p className={MUTED_LINE} data-testid="signin-app">
                      {brand.appDisplayName}
                    </p>
                  )}
              </div>
            </div>
          </header>
          {showForm ? (
            <form
              className="m-0 flex flex-col gap-[18px]"
              aria-busy={pending}
              noValidate
              onSubmit={onSubmit}
            >
              {error && (
                <FieldError role="alert" data-testid="signin-error">
                  {MESSAGES[error]}
                </FieldError>
              )}
              {body}
              <Button
                type="submit"
                variant="primary"
                loading={pending}
                className="mt-1.5 h-11 w-full text-[15px] font-semibold"
                data-testid="signin-submit"
              >
                {submitLabel}
              </Button>
              {showBack && (
                <div className="flex text-sm">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={backToPassword}
                  >
                    Back to sign-in
                  </Button>
                </div>
              )}
            </form>
          ) : (
            body
          )}
        </section>
        <footer
          className="text-[13px] text-ajna-muted-foreground"
          data-testid="signin-secured"
        >
          {POWERED_BY_LINE}
        </footer>
      </div>
    </main>
  );
}
