export interface DeliveryZone {
  code: string;
  name: string;
  states: string[];
  baseFeeKobo: number;
  perKgFeeKobo: number;
  etaMinDays: number;
  etaMaxDays: number;
  supportsPerishables: boolean;
  isHubPickup: boolean;
}

export interface ProductCategory {
  id?: string;
  slug: string;
  name: string;
  isPerishableDefault: boolean;
  liveProductCount?: number;
}

export interface VendorSummary {
  id: string;
  slug: string;
  businessName: string;
  pickupCity: string;
  pickupState: string;
  overallScore: number;
  neatnessAvg: number;
  timelinessAvg: number;
  packagingAvg: number;
  qualityAvg: number;
  isGiftCertified: boolean;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  tagline?: string | null;
  bio?: string | null;
  announcementBar?: string | null;
  brandAccentHex?: string | null;
  businessHours?: string | null;
}

export interface ProductVariant {
  id: string;
  sku: string;
  label: string;
  priceDeltaKobo: number;
  weightGrams: number;
  stockQty: number;
}

export interface ReviewMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  caption?: string;
}

export interface ProductReviewItem {
  id: string;
  productId: string;
  reviewerName: string;
  rating: number;
  title: string;
  body: string;
  createdAt: string;
  isVerifiedPurchase: boolean;
  media: ReviewMediaItem[];
}

export interface CatalogProduct {
  id: string;
  slug: string;
  title: string;
  unitLabel: string;
  weightGrams: number;
  isVariableWeight: boolean;
  minOrderGrams: number;
  stepGrams: number;
  categorySlug: string;
  categoryName: string;
  imageUrl: string;
  description: string;
  soloPriceKobo: number;
  groupPriceKobo: number | null;
  groupTargetSlots: number;
  openPoolFilledSlots: number;
  openPoolCode: string | null;
  poolHoursLeft: number;
  allowLockPay: boolean;
  allowGiftDrop: boolean;
  isPerishable: boolean;
  allowedZoneCodes: string[] | null;
  vendor: VendorSummary;
  variants: ProductVariant[];
  isDemoSample?: boolean;
  isSoldOut?: boolean;
  totalAvailableStock?: number;
  publishedAt?: string | null;
  supplierType?: string;
}

export const DELIVERY_ZONES: DeliveryZone[] = [
  {
    code: 'HUB_PICKUP',
    name: 'BesideMall Hub Pickup',
    states: ['Lagos', 'Abuja (FCT)', 'Oyo', 'Rivers'],
    baseFeeKobo: 0,
    perKgFeeKobo: 0,
    etaMinDays: 0,
    etaMaxDays: 1,
    supportsPerishables: true,
    isHubPickup: true,
  },
  {
    code: 'ZONE_1_METRO',
    name: 'Metro Hubs',
    states: ['Lagos', 'Abuja (FCT)', 'Oyo', 'Rivers'],
    baseFeeKobo: 250_000,
    perKgFeeKobo: 30_000,
    etaMinDays: 1,
    etaMaxDays: 2,
    supportsPerishables: true,
    isHubPickup: false,
  },
  {
    code: 'ZONE_2_SW_SS',
    name: 'South-West & South-South',
    states: ['Ogun', 'Osun', 'Ondo', 'Ekiti', 'Edo', 'Delta', 'Akwa Ibom', 'Cross River', 'Bayelsa'],
    baseFeeKobo: 380_000,
    perKgFeeKobo: 45_000,
    etaMinDays: 2,
    etaMaxDays: 4,
    supportsPerishables: false,
    isHubPickup: false,
  },
  {
    code: 'ZONE_3_SE_NC',
    name: 'South-East & North-Central',
    states: ['Enugu', 'Anambra', 'Imo', 'Abia', 'Ebonyi', 'Kwara', 'Kogi', 'Niger', 'Nasarawa', 'Benue', 'Plateau'],
    baseFeeKobo: 450_000,
    perKgFeeKobo: 55_000,
    etaMinDays: 3,
    etaMaxDays: 5,
    supportsPerishables: false,
    isHubPickup: false,
  },
  {
    code: 'ZONE_4_NORTH',
    name: 'Northern Corridor',
    states: ['Kano', 'Kaduna', 'Katsina', 'Sokoto', 'Kebbi', 'Zamfara', 'Jigawa', 'Bauchi', 'Gombe', 'Yobe', 'Borno', 'Adamawa', 'Taraba'],
    baseFeeKobo: 550_000,
    perKgFeeKobo: 65_000,
    etaMinDays: 4,
    etaMaxDays: 6,
    supportsPerishables: false,
    isHubPickup: false,
  },
];

export const ALL_NIGERIA_STATES: string[] = Array.from(
  new Set(DELIVERY_ZONES.flatMap((z) => z.states))
).sort();

export function resolveZoneForState(stateName: string, preferHubPickup = false): DeliveryZone {
  if (preferHubPickup) {
    const hub = DELIVERY_ZONES.find((z) => z.isHubPickup && z.states.includes(stateName));
    if (hub) return hub;
  }
  return (
    DELIVERY_ZONES.find((z) => !z.isHubPickup && z.states.includes(stateName)) ?? DELIVERY_ZONES[1]
  );
}

export const CATEGORIES: ProductCategory[] = [
  { slug: 'all', name: 'All Foodstuff', isPerishableDefault: false },
  { slug: 'grains-swallows', name: 'Grains & Swallows', isPerishableDefault: false },
  { slug: 'fresh-produce', name: 'Fresh Produce', isPerishableDefault: true },
  { slug: 'oils-condiments', name: 'Oils & Condiments', isPerishableDefault: false },
  { slug: 'proteins-seafood', name: 'Proteins & Seafood', isPerishableDefault: false },
  { slug: 'food-gift-boxes', name: 'Food Gift Boxes', isPerishableDefault: false },
];

export const SHOWCASE_PRODUCTS: CatalogProduct[] = [
  {
    id: 'prod-rice-25kg',
    slug: 'stone-free-parboiled-local-rice-25kg',
    title: 'Stone-Free Parboiled Local Rice',
    unitLabel: '25 kg sealed sack (custom kg available)',
    weightGrams: 25_000,
    isVariableWeight: true,
    minOrderGrams: 5_000,
    stepGrams: 5_000,
    categorySlug: 'grains-swallows',
    categoryName: 'Grains & Swallows',
    imageUrl: '/images/products/rice-25kg.svg',
    description:
      'Double-polished, stone-free Nigerian parboiled rice packed in heat-sealed nylon and moisture-resistant sacks. Measured on digital scales before dispatch.',
    soloPriceKobo: 5_200_000,
    groupPriceKobo: 4_550_000,
    groupTargetSlots: 4,
    openPoolFilledSlots: 3,
    openPoolCode: 'BM-POOL-9012',
    poolHoursLeft: 18,
    allowLockPay: true,
    allowGiftDrop: true,
    isPerishable: false,
    allowedZoneCodes: null,
    vendor: {
      id: 'v-agrobridge',
      slug: 'agrobridge-mills-abuja',
      businessName: 'AgroBridge Mills Abuja',
      pickupCity: 'Wuse II',
      pickupState: 'Abuja (FCT)',
      overallScore: 4.82,
      neatnessAvg: 4.9,
      timelinessAvg: 4.7,
      packagingAvg: 4.9,
      qualityAvg: 4.8,
      isGiftCertified: true,
    },
    variants: [
      { id: 'var-rice-25', sku: 'AB-RICE-25', label: '25 kg Sealed Sack', priceDeltaKobo: 0, weightGrams: 25_000, stockQty: 26 },
      { id: 'var-rice-50', sku: 'AB-RICE-50', label: '50 kg Family Sack', priceDeltaKobo: 4_600_000, weightGrams: 50_000, stockQty: 10 },
    ],
  },
  {
    id: 'prod-tomato-basket',
    slug: 'fresh-tomatoes-rodo-tatase-basket',
    title: 'Fresh Tomatoes, Rodo & Tatase Crate',
    unitLabel: '8 kg breathable crate (custom kg available)',
    weightGrams: 8_000,
    isVariableWeight: true,
    minOrderGrams: 2_000,
    stepGrams: 1_000,
    categorySlug: 'fresh-produce',
    categoryName: 'Fresh Produce',
    imageUrl: '/images/products/tomato-basket.jpg',
    description:
      'Hand-sorted firm Roma tomatoes, scotch bonnet peppers, and tatase packed daily in ventilated crates. Restricted to Metro Hub Zones for peak freshness.',
    soloPriceKobo: 2_600_000,
    groupPriceKobo: 2_150_000,
    groupTargetSlots: 4,
    openPoolFilledSlots: 2,
    openPoolCode: 'BM-POOL-1189',
    poolHoursLeft: 12,
    allowLockPay: false,
    allowGiftDrop: true,
    isPerishable: true,
    allowedZoneCodes: ['HUB_PICKUP', 'ZONE_1_METRO'],
    vendor: {
      id: 'v-greenharvest',
      slug: 'greenharvest-farms',
      businessName: 'GreenHarvest Farms',
      pickupCity: 'Ibadan',
      pickupState: 'Oyo',
      overallScore: 4.65,
      neatnessAvg: 4.7,
      timelinessAvg: 4.8,
      packagingAvg: 4.5,
      qualityAvg: 4.6,
      isGiftCertified: true,
    },
    variants: [
      { id: 'var-veg-whole', sku: 'GH-TOM-8KG', label: 'Whole Fresh Crate (8 kg)', priceDeltaKobo: 0, weightGrams: 8_000, stockQty: 20 },
      { id: 'var-veg-washed', sku: 'GH-TOM-WSH', label: 'Washed & Sorted (8 kg)', priceDeltaKobo: 200_000, weightGrams: 8_000, stockQty: 12 },
    ],
  },
  {
    id: 'prod-cooking-oils',
    slug: 'red-palm-oil-and-groundnut-oil-combo',
    title: 'Pure Red Palm Oil & Groundnut Oil Combo',
    unitLabel: '5 L sealed twin pack (5 kg)',
    weightGrams: 5_000,
    isVariableWeight: false,
    minOrderGrams: 5_000,
    stepGrams: 5_000,
    categorySlug: 'oils-condiments',
    categoryName: 'Oils & Condiments',
    imageUrl: '/images/products/cooking-oils.jpg',
    description:
      'Unadulterated farm-pressed red palm oil paired with clear double-refined groundnut oil in tamper-sealed food-grade bottles.',
    soloPriceKobo: 3_400_000,
    groupPriceKobo: 2_950_000,
    groupTargetSlots: 3,
    openPoolFilledSlots: 2,
    openPoolCode: 'BM-POOL-4821',
    poolHoursLeft: 29,
    allowLockPay: true,
    allowGiftDrop: true,
    isPerishable: false,
    allowedZoneCodes: null,
    vendor: {
      id: 'v-edo-mills',
      slug: 'benin-crown-oil-press',
      businessName: 'Benin Crown Oil Press',
      pickupCity: 'GRA',
      pickupState: 'Edo',
      overallScore: 4.78,
      neatnessAvg: 4.8,
      timelinessAvg: 4.7,
      packagingAvg: 4.9,
      qualityAvg: 4.7,
      isGiftCertified: true,
    },
    variants: [
      { id: 'var-oil-5l', sku: 'BC-OIL-5L', label: '2 x 2.5 L Twin Pack (5 kg)', priceDeltaKobo: 0, weightGrams: 5_000, stockQty: 18 },
      { id: 'var-oil-10l', sku: 'BC-OIL-10L', label: '2 x 5 L Pantry Pack (10 kg)', priceDeltaKobo: 3_100_000, weightGrams: 10_000, stockQty: 9 },
    ],
  },
  {
    id: 'prod-garri-beans',
    slug: 'ijebu-garri-and-oloyin-honey-beans-pack',
    title: 'Crispy Ijebu Garri & Oloyin Honey Beans Pack',
    unitLabel: '10 kg nylon pantry pack (custom kg available)',
    weightGrams: 10_000,
    isVariableWeight: true,
    minOrderGrams: 2_000,
    stepGrams: 2_000,
    categorySlug: 'grains-swallows',
    categoryName: 'Grains & Swallows',
    imageUrl: '/images/products/garri-beans.jpg',
    description:
      'Clean, sand-free Ijebu white garri paired with sweet, fast-cooking brown Oloyin beans in double-sealed clear nylon pouches.',
    soloPriceKobo: 2_800_000,
    groupPriceKobo: 2_400_000,
    groupTargetSlots: 4,
    openPoolFilledSlots: 1,
    openPoolCode: 'BM-POOL-7740',
    poolHoursLeft: 41,
    allowLockPay: true,
    allowGiftDrop: true,
    isPerishable: false,
    allowedZoneCodes: null,
    vendor: {
      id: 'v-ogun-pantry',
      slug: 'ogun-staples-depot',
      businessName: 'Ogun Staples Depot',
      pickupCity: 'Abeokuta',
      pickupState: 'Ogun',
      overallScore: 4.68,
      neatnessAvg: 4.7,
      timelinessAvg: 4.6,
      packagingAvg: 4.7,
      qualityAvg: 4.7,
      isGiftCertified: true,
    },
    variants: [
      { id: 'var-gb-10', sku: 'OS-GB-10', label: '5 kg Garri + 5 kg Beans (10 kg)', priceDeltaKobo: 0, weightGrams: 10_000, stockQty: 24 },
      { id: 'var-gb-20', sku: 'OS-GB-20', label: '10 kg Garri + 10 kg Beans (20 kg)', priceDeltaKobo: 2_500_000, weightGrams: 20_000, stockQty: 11 },
    ],
  },
  {
    id: 'prod-smoked-fish',
    slug: 'oven-dried-smoked-catfish-and-stockfish',
    title: 'Oven-Dried Smoked Catfish & Stockfish Cuts',
    unitLabel: '2 kg vacuum-sealed nylon pack',
    weightGrams: 2_000,
    isVariableWeight: true,
    minOrderGrams: 1_000,
    stepGrams: 500,
    categorySlug: 'proteins-seafood',
    categoryName: 'Proteins & Seafood',
    imageUrl: '/images/products/smoked-fish.svg',
    description:
      'Hygienically kiln-dried, sand-free smoked catfish and cod stockfish cuts vacuum-sealed in food-grade nylon for nationwide delivery.',
    soloPriceKobo: 4_100_000,
    groupPriceKobo: 3_550_000,
    groupTargetSlots: 3,
    openPoolFilledSlots: 2,
    openPoolCode: 'BM-POOL-6210',
    poolHoursLeft: 22,
    allowLockPay: true,
    allowGiftDrop: true,
    isPerishable: false,
    allowedZoneCodes: null,
    vendor: {
      id: 'v-delta-coast',
      slug: 'delta-coast-smokehouse',
      businessName: 'Delta Coast Smokehouse',
      pickupCity: 'Asaba',
      pickupState: 'Delta',
      overallScore: 4.72,
      neatnessAvg: 4.8,
      timelinessAvg: 4.6,
      packagingAvg: 4.8,
      qualityAvg: 4.7,
      isGiftCertified: true,
    },
    variants: [
      { id: 'var-fish-2kg', sku: 'DC-FSH-2KG', label: '2 kg Mixed Soup Pack', priceDeltaKobo: 0, weightGrams: 2_000, stockQty: 15 },
      { id: 'var-fish-4kg', sku: 'DC-FSH-4KG', label: '4 kg Family Pack', priceDeltaKobo: 3_800_000, weightGrams: 4_000, stockQty: 7 },
    ],
  },
  {
    id: 'prod-food-gift-box',
    slug: 'beside-family-foodstuff-gift-box',
    title: 'BesideMall Family Foodstuff Gift Box',
    unitLabel: '12 kg curated pantry hamper',
    weightGrams: 12_000,
    isVariableWeight: false,
    minOrderGrams: 12_000,
    stepGrams: 12_000,
    categorySlug: 'food-gift-boxes',
    categoryName: 'Food Gift Boxes',
    imageUrl: '/images/products/food-gift-box.svg',
    description:
      'Thoughtfully packaged household food hamper with sealed rice, wildflower honey, groundnut oil, red palm oil, crayfish, and spice pouches plus a price-hidden gift card.',
    soloPriceKobo: 6_400_000,
    groupPriceKobo: 5_600_000,
    groupTargetSlots: 4,
    openPoolFilledSlots: 1,
    openPoolCode: 'BM-GIFT-3310',
    poolHoursLeft: 52,
    allowLockPay: true,
    allowGiftDrop: true,
    isPerishable: false,
    allowedZoneCodes: null,
    vendor: {
      id: 'v-velvetbox',
      slug: 'beside-pantry-curations',
      businessName: 'Beside Pantry Curations',
      pickupCity: 'Lekki Phase 1',
      pickupState: 'Lagos',
      overallScore: 4.91,
      neatnessAvg: 5.0,
      timelinessAvg: 4.8,
      packagingAvg: 5.0,
      qualityAvg: 4.85,
      isGiftCertified: true,
    },
    variants: [
      { id: 'var-box-std', sku: 'BP-BOX-STD', label: 'Standard Pantry Box (12 kg)', priceDeltaKobo: 0, weightGrams: 12_000, stockQty: 18 },
      { id: 'var-box-dlx', sku: 'BP-BOX-DLX', label: 'Deluxe Family Hamper (18 kg)', priceDeltaKobo: 1_800_000, weightGrams: 18_000, stockQty: 9 },
    ],
  },
];

export const INITIAL_PRODUCT_REVIEWS: ProductReviewItem[] = [
  {
    id: 'rev-1',
    productId: 'prod-rice-25kg',
    reviewerName: 'Chidinma O. (Lekki)',
    rating: 5,
    title: 'Exact 25.0 kg on our kitchen scale and zero stones',
    body: 'Pre-dispatch photo arrived before the rider left Abuja hub. Double-sealed sack with clean grains.',
    createdAt: '2026-12-10',
    isVerifiedPurchase: true,
    media: [
      { id: 'm-1', type: 'image', url: '/images/products/rice-25kg.svg', caption: 'Delivered sack on scale' },
    ],
  },
  {
    id: 'rev-2',
    productId: 'prod-garri-beans',
    reviewerName: 'Tunde A. (Ibadan)',
    rating: 4.8,
    title: 'Thick sealed nylon pouches, very dry garri',
    body: 'Split a 4-slot Buy Together pool with neighbours. Everything arrived neat and dry.',
    createdAt: '2026-12-11',
    isVerifiedPurchase: true,
    media: [
      { id: 'm-2', type: 'image', url: '/images/products/garri-beans.jpg', caption: 'Sealed nylon pouches' },
    ],
  },
];
