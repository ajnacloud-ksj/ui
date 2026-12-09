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
      <DialogContent data-testid="scope-members-confirm">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          <DialogDescription>
            {request?.description} The change is recorded in the audit trail.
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
            data-testid="scope-members-confirm-ok"
          >
            {request?.confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
