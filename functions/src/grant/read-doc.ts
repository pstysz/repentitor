import { auth, docs, type docs_v1 } from '@googleapis/docs';

export type DocsApi = {
  documents: {
    get(params: { documentId: string; suggestionsViewMode: string }): Promise<{ data: docs_v1.Schema$Document }>;
  };
};
export type ReadDoc = { document: docs_v1.Schema$Document } | { status: number };

export const docsFor = (accessToken: string): DocsApi => {
  const client = new auth.OAuth2();
  client.setCredentials({ access_token: accessToken });
  return docs({ version: 'v1', auth: client }) as unknown as DocsApi;
};

const statusOf = (error: unknown): number | undefined => {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === 'number' ? status : undefined;
};

export const readDoc = async (
  { grantToken, docs: docsClient }: { grantToken: (uid: string) => Promise<string | 'none' | 'refused'>; docs: (accessToken: string) => DocsApi },
  uid: string,
  docId: string,
): Promise<ReadDoc> => {
  const token = await grantToken(uid);
  if (token === 'none' || token === 'refused') return { status: 401 };
  try {
    const { data } = await docsClient(token).documents.get({ documentId: docId, suggestionsViewMode: 'PREVIEW_WITHOUT_SUGGESTIONS' });
    return { document: data };
  } catch (error) {
    const status = statusOf(error);
    if (status === undefined) throw error;
    return { status };
  }
};
