import type { Metadata } from 'next';
import { ClientReviewViewer } from './client-review-viewer';

export const metadata: Metadata = { title:'Scro · Review', robots:{index:false,follow:false}, referrer:'no-referrer' };

export default function ReviewPage() {
  return <main className="grid min-h-screen place-items-center bg-[#10141c] p-5 text-white"><ClientReviewViewer /></main>;
}
