import packageJson from "__rootPackageJson__";

/** The project name lives in the repository's package.json only: rename the app there. */
export const SITE_NAME = packageJson.name;
