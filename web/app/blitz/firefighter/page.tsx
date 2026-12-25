import type { Metadata } from 'next';
import { CommandCenter } from '@/components/CommandCenter';

export const metadata: Metadata = {
  title: 'Firefighter Blitz — Global Firefight: Drone Command',
  description: 'On foot with a hose and one minute on the clock: put out one patch of fire before time runs out. Six national firefighters, seven missions.',
};

export default function FirefighterBlitzPage() {
  return <CommandCenter blitz="firefighter" />;
}
