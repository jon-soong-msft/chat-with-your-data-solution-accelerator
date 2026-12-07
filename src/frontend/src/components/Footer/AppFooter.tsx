/**
 * Unobtrusive release badge pinned to the bottom-left corner of the viewport
 * so testers can tell which build they are exercising. It floats above the
 * layout without taking space or intercepting clicks; the number comes from
 * `APP_VERSION` (frontend `package.json`).
 */
import { type JSX } from "react";
import { APP_VERSION } from "@/version";
import styles from "./AppFooter.module.css";

export function AppFooter(): JSX.Element {
  return (
    <footer className={styles.footer} data-testid="app-footer">
      <span>Version {APP_VERSION}</span>
    </footer>
  );
}
