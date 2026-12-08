/** Package version. A test keeps it in sync with package.json. */
export const VERSION = '0.1.0';

/** Published package name. A test keeps it in sync with package.json. */
export const PACKAGE_NAME = '@maheshmthorat/env-drift';

/**
 * How to run the CLI in suggestions. The full scoped name, never bare
 * `npx env-drift`: when this package is not installed locally, npx would
 * look that name up on npmjs.com, where it is not this package.
 */
export const RUN = `npx ${PACKAGE_NAME}`;
