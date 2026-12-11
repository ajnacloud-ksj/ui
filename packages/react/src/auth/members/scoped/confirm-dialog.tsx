import { useState } from "react";

import { Button } from "@/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/dialog";

/** One change waiting for the person's confirmation. */
export interface ConfirmRequest {
  title: string;
  description: string;
  confirmText: string;
  destructive?: boolean;
  run: () => Promise<void>;
  /** The change cannot alter the caller's own answer (an invite): afterwards only the members
   *  are read again. Without it the caller's own /me here is read again too (a role change,
   *  suspend or remove may be the caller's own). */
  keepsMe?: boolean;
  /** How the change is recorded, said at the end of the description. Without it: the cockpit's
   *  audit trail (members, roles, settings). "email": the person's own /v1/me routes, which keep
   *  no audit trail and send the person an email about the change. */
  notice?: "email";
  /** The dialog's test id (its OK button adds "-ok"). Without it: "scope-members-confirm". */
  testId?: string;
}

interface ConfirmDialogProps {
  request: ConfirmRequest | null;
  onClose: () => void;
}

/** Every change is confirmed here first. The text says the change is recorded. */
export function ConfirmDialog({ request, onClose }: ConfirmDialogProps) {
  const [pending, setPending] = useState(false);
  async function confirm() {
    if (!request) return;
    setPending(true);
    try {
      await request.run();
    } finally {
      setPending(false);
      onClose();
    }
  }
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid={request?.testId ?? "scope-members-confirm"}>
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription>
            {request?.description}{" "}
            {request?.notice === "email"
              ? "We send you an email about this change."
              : "The change is recorded in the audit trail."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={request?.destructive ? "destructive" : "primary"}
            onClick={() => void confirm()}
            disabled={pending}
            data-testid={`${request?.testId ?? "scope-members-confirm"}-ok`}
          >
            {request?.confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
