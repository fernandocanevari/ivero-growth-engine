// The stored Vault secret is never read by the Edge Function.
export async function constantTimeEqual(left: string, right: string): Promise<boolean> {
  const encode = new TextEncoder();
  const [a, b] = await Promise.all([left, right].map(value => crypto.subtle.digest('SHA-256', encode.encode(value))));
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}
export async function authorizeCollection(req: Request, db: any, caller: any, serviceKey: string, allowCron: boolean): Promise<number | null> {
  const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (token && serviceKey && await constantTimeEqual(token, serviceKey)) return null;
  const cronHeader = req.headers.get('x-collection-cron-secret');
  if (allowCron && cronHeader) {
    const { data, error } = await db.rpc('verify_collection_cron_secret', { p_secret: cronHeader });
    if (!error && data === true) return null;
  }
  if (!token) return 401;
  const { data, error } = await caller.auth.getClaims(token);
  const userId = data?.claims?.sub;
  if (error || !userId) return 401;
  const role = await caller.rpc('has_role', { _user_id: userId, _role: 'admin' });
  return !role.error && role.data === true ? null : 403;
}
