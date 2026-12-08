import { expr, projectID } from 'firebase-functions/params';

export const RUNTIME_ACCOUNT = expr`functions-runtime@${projectID}.iam.gserviceaccount.com`;
export const DOC_SYNC_ACCOUNT = expr`doc-sync@${projectID}.iam.gserviceaccount.com`;
