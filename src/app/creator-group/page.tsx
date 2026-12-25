import type { Metadata } from 'next';
import { PolicyLayout } from '@/presentation/components/legal/policy-layout';
import { CreatorGroupInvite } from './creator-group-invite';

export const metadata: Metadata = {
  title: 'Scro Creator Community | Free AI Tutorials, Prompts & Resources',
  description: 'Join the Scro Telegram community for free AI tutorials, prompts, creative resources, Canvas workflows and occasional free credit opportunities.',
  alternates: { canonical: '/creator-group' },
  openGraph: {
    title: 'Create more with the Scro community',
    description: 'Free tutorials. Better prompts. Fresh creative resources. Join us on Telegram.',
    url: '/creator-group',
    images: [{ url: '/creator-group.jpg', width: 1600, height: 900, alt: 'Scro Creator Community — Free tutorials, prompts and creative resources' }],
  },
  twitter: {
    card: 'summary_large_image',
    images: ['/creator-group.jpg'],
  },
};

export default function CreatorGroupPage() {
  return <PolicyLayout><CreatorGroupInvite /></PolicyLayout>;
}
