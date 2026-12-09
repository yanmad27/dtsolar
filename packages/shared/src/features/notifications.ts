import type { AlertType } from './alerts';
import type { Severity } from './domain';

/** Notification bell: unseen open alerts, seen state per user (docs/api-contract.md "Search & notifications"). */
export const NOTIFICATIONS_LIMIT = 5;

export interface NotificationItem {
  /** Alert id (decimal string). */
  id: string;
  type: AlertType;
  severity: Severity;
  title: string;
  siteId: string;
  siteName: string | null;
  detectedAt: string;
  /** True when the CALLER has marked it seen. */
  seen: boolean;
  /** Web route (the alerts screen). */
  href: string;
}

export interface NotificationsResponse {
  /** Open alerts the caller has not marked seen (all of them, not just the 5 listed). */
  unseenCount: number;
  /** Latest 5 open alerts (seen or not), newest first. */
  items: NotificationItem[];
}

export interface AlertSeenResponse { id: string; seen: true; seenAt: string; unseenCount: number }
