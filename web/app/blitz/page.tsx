import type { Metadata } from 'next';
import { CommandCenter } from '@/components/CommandCenter';

export const metadata: Metadata = {
  title: 'Drone Blitz — Global Firefight: Drone Command',
  description: 'One drone, one clock: put out every fire in the area before time runs out. Pick from six national drones and seven missions.',
};

export default function BlitzPage() {
  return <CommandCenter blitz="drone" />;
}
