import packageJson from "../../package.json";

/** The project name lives in package.json only: rename the app there. */
export const SITE_NAME = packageJson.name;
