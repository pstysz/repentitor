export const ADMIN_ACTIONS = [] as const satisfies readonly string[];

export type AdminAction = (typeof ADMIN_ACTIONS)[number];
