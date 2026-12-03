import { VideoGuideScreen } from '@/features/video-guide/video-guide-screen';

export default async function VideoGuidePage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string | string[] }>;
}) {
  const { topic } = await searchParams;
  const selected = typeof topic === 'string' ? topic : undefined;
  return <VideoGuideScreen key={selected} topic={selected} />;
}
