/**
 * Gate for the admin section, driven by the `GET /api/admin/status`
 * probe result. Renders its children (the admin layout) only once access
 * is granted, a spinner while the probe is in flight, and an explanation
 * with a way back to chat when the user lacks the Admin role or the
 * check failed. The backend enforces the role on every admin API call;
 * this gate keeps other users from landing on admin pages that cannot
 * load.
 */
import { type JSX, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Button, Spinner, Text } from "@fluentui/react-components";
import { AdminAccess } from "@/models/admin";
import { Section, SectionPath } from "@/models/sections";
import styles from "./AdminAccessGate.module.css";

interface AdminAccessGateProps {
  access: AdminAccess;
  children: ReactNode;
}

const BLOCKED_MESSAGES = {
  [AdminAccess.Denied]: {
    title: "Admin access required",
    body:
      "Only signed-in users with the Admin role can use the admin console. " +
      "To get access, ask an administrator to assign you the Admin role, " +
      "then sign out and sign in again.",
  },
  [AdminAccess.Unavailable]: {
    title: "Couldn't check admin access",
    body: "The service didn't respond. Try again in a moment.",
  },
};

export function AdminAccessGate({
  access,
  children,
}: AdminAccessGateProps): JSX.Element {
  const navigate = useNavigate();
  if (access === AdminAccess.Granted) {
    return <>{children}</>;
  }
  if (access === AdminAccess.Checking) {
    return (
      <div className={styles.container} data-testid="admin-access-checking">
        <Spinner label="Checking admin access…" />
      </div>
    );
  }
  const message = BLOCKED_MESSAGES[access];
  return (
    <section
      className={styles.container}
      role="alert"
      data-testid={`admin-access-${access}`}
    >
      <Text as="h2" className={styles.title} weight="semibold">
        {message.title}
      </Text>
      <Text as="p" className={styles.message}>
        {message.body}
      </Text>
      <Button
        appearance="primary"
        data-testid="admin-access-back"
        onClick={() => {
          void navigate(SectionPath[Section.Chat]);
        }}
      >
        Back to chat
      </Button>
    </section>
  );
}
