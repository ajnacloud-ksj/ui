import { Banner } from "@/components/banner";
import { Button } from "@/components/button";

import type { ContinueError } from "./continue-error";
import { continueMessage } from "./sign-in-page";

export interface ContinueRefusalProps {
  /** The refusal from `takeContinueError()` (`?error=`). */
  error: ContinueError;
  /** The person chose to go back to their apps (the host's workspace). Never called on its own. */
  onBack: () => void;
}

/**
 * The authorize continue's refusal for a person who is STILL signed in to the portal (an
 * app-level refusal keeps the portal session). The host shows this instead of routing a signed-in
 * person away from `/auth/login`; the person leaves only by choosing to.
 */
export function ContinueRefusal({ error, onBack }: ContinueRefusalProps) {
  return (
    <div className="mx-auto flex max-w-sm flex-col gap-4 p-6">
      <Banner
        variant="destructive"
        data-testid="signin-continue-refusal"
        title={continueMessage(error)}
      />
      <Button variant="primary" onClick={onBack}>
        Back to your apps
      </Button>
    </div>
  );
}
