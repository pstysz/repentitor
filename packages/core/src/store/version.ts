export const SCHEMA_VERSION = 1;

export const ACCEPTED_SCHEMA_VERSIONS: number[] = [SCHEMA_VERSION - 1, SCHEMA_VERSION].filter((version) => version >= 1);
