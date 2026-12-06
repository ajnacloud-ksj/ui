import { Field, FieldLabel } from "@/components/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/input-otp";
import { QrCode } from "@/components/qr-code";

interface CodeFieldProps {
  id: string;
  label: string;
  /** The form field name (default "code"). */
  name?: string;
  "data-testid"?: string;
}

/** The 6-digit authenticator code input (sign-in and My account). */
export function CodeField({
  id,
  label,
  name = "code",
  "data-testid": testId,
}: CodeFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputOTP
        id={id}
        name={name}
        length={6}
        data-testid={testId}
        autoComplete="one-time-code"
      >
        <InputOTPGroup>
          <InputOTPSlot aria-label="Digit 1" />
          <InputOTPSlot aria-label="Digit 2" />
          <InputOTPSlot aria-label="Digit 3" />
          <InputOTPSlot aria-label="Digit 4" />
          <InputOTPSlot aria-label="Digit 5" />
          <InputOTPSlot aria-label="Digit 6" />
        </InputOTPGroup>
      </InputOTP>
    </Field>
  );
}

interface AuthenticatorQrProps {
  id: string;
  otpauthUri: string;
  secret: string;
  "data-testid"?: string;
}

/** The authenticator set-up code to scan, and the same key to type. */
export function AuthenticatorQr({
  id,
  otpauthUri,
  secret,
  "data-testid": testId,
}: AuthenticatorQrProps) {
  return (
    <>
      <div data-testid={testId} className="flex justify-center">
        <QrCode.Root value={otpauthUri} size="lg">
          <QrCode.Frame
            aria-label="Authenticator set-up code"
            className="bg-white text-black"
          />
        </QrCode.Root>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-secret`}>
          Or enter this key by hand
        </FieldLabel>
        <code
          id={`${id}-secret`}
          className="block break-all rounded-md bg-ajna-muted p-2 text-sm"
        >
          {secret}
        </code>
      </Field>
    </>
  );
}
