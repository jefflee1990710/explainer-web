import { requireScroAdmin } from '@/service/academy/admin';
import { getAffiliateAdminDataAction } from '@/presentation/actions/affiliate-admin';
import { AffiliateAdmin } from './affiliate-admin';

export const dynamic = 'force-dynamic';

export default async function AffiliatesPage({ searchParams }: {
  searchParams: Promise<{ query?: string; userId?: string }>;
}) {
  // Gate before querying any financial or account information.
  await requireScroAdmin();
  const { query = '', userId } = await searchParams;
  const data = await getAffiliateAdminDataAction({ query, userId });
  return <AffiliateAdmin data={data} query={query} />;
}
