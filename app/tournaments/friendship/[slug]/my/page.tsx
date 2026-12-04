'use client';

import { PublicPage } from '@/components/friendship/public/PublicKit';
import { usePublicEvent } from '@/components/friendship/public/PublicContext';
import View from '@/components/friendship/public/MyMatchView';

export default function Page() {
  const { slug } = usePublicEvent();
  return <PublicPage>{(p) => <View p={p} slug={slug} />}</PublicPage>;
}
