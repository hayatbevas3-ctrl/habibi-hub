import heroWaterImg from '../assets/images/firdaus_hero_water_1796962880512.jpg';
import campaignOrphansImg from '../assets/images/firdaus_campaign_orphans_1796962881545.jpg';
import campaignMasjidImg from '../assets/images/firdaus_campaign_masjid_1796962882116.jpg';
import campaignFoodImg from '../assets/images/firdaus_campaign_food_1796962882585.jpg';
import type { CampaignCategory } from '../services/firdausCharityService';

export const FIRDAUS_DEFAULT_MEDIA = {
  heroWater: heroWaterImg,
  orphans: campaignOrphansImg,
  masjid: campaignMasjidImg,
  food: campaignFoodImg,
};

export const FIRDAUS_MEDIA_PRESETS: Array<{ id: string; label: string; src: string; publicPath: string }> = [
  {
    id: 'water',
    label: 'Clean Water Borehole',
    src: heroWaterImg,
    publicPath: '/src/assets/images/firdaus_hero_water_1796962880512.jpg',
  },
  {
    id: 'orphans',
    label: 'Orphan Classroom',
    src: campaignOrphansImg,
    publicPath: '/src/assets/images/firdaus_campaign_orphans_1796962881545.jpg',
  },
  {
    id: 'masjid',
    label: 'Community Masjid',
    src: campaignMasjidImg,
    publicPath: '/src/assets/images/firdaus_campaign_masjid_1796962882116.jpg',
  },
  {
    id: 'food',
    label: 'Food Relief Packages',
    src: campaignFoodImg,
    publicPath: '/src/assets/images/firdaus_campaign_food_1796962882585.jpg',
  },
];

export function resolveFirdausCampaignImage(imageUrl?: string, category?: CampaignCategory, campaignId?: string): string {
  const clean = (imageUrl || '').trim();
  if (clean && (clean.startsWith('https://') || (clean.startsWith('/') && !clean.startsWith('//')))) {
    const presetMatch = FIRDAUS_MEDIA_PRESETS.find((p) => p.publicPath === clean);
    return presetMatch ? presetMatch.src : clean;
  }
  if (campaignId === 'camp_water_uganda') return heroWaterImg;
  if (campaignId === 'camp_orphans_edu') return campaignOrphansImg;
  if (campaignId === 'camp_masjid_roof') return campaignMasjidImg;
  if (campaignId === 'camp_food_relief') return campaignFoodImg;
  switch (category) {
    case 'water':
      return heroWaterImg;
    case 'orphans':
    case 'education':
      return campaignOrphansImg;
    case 'mosque':
      return campaignMasjidImg;
    case 'food':
    case 'medical':
    default:
      return campaignFoodImg;
  }
}
