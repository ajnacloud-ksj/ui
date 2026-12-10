import {
  ArrowUpDown,
  Check,
  Clock,
  ImageIcon,
  Pause,
  Play,
  Send,
  Settings,
  Shield,
  UserMinus,
  UserPlus,
} from "lucide-react";

/** The kinds of change an activity entry can picture. */
export type ActivityIconKind =
  | "invite"
  | "send"
  | "expired"
  | "accept"
  | "role-change"
  | "pause"
  | "resume"
  | "remove"
  | "role"
  | "settings"
  | "image";

const ICONS = {
  invite: UserPlus,
  send: Send,
  expired: Clock,
  accept: Check,
  "role-change": ArrowUpDown,
  pause: Pause,
  resume: Play,
  remove: UserMinus,
  role: Shield,
  settings: Settings,
  image: ImageIcon,
} as const;

/** The picture of a kind of change, for `ActivityItem.icon` (decoration only). */
export function ActivityIcon({ kind }: { kind: ActivityIconKind }) {
  const Icon = ICONS[kind];
  return <Icon aria-hidden="true" />;
}
