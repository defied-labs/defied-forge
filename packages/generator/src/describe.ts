import { type ConfigField, labelFor } from "@defied-forge/stack-config";
import type { Selection } from "./types";

/** "database:postgres-drizzle" -> "Postgres + Drizzle", using the wizard's labels (CLI output and the site's hero). */
export function describeSelection(selection: Selection): string {
  const separator = selection.indexOf(":");
  const field = selection.slice(0, separator);
  const value = selection.slice(separator + 1);
  return field === "addon" ? labelFor("addons", value) : labelFor(field as ConfigField, value);
}
