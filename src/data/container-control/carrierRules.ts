import { CarrierFreeTimeRule } from './types';

// Fix 11 F1 / I1: no built-in USD rate here (the company rate table is the only source).

export const CARRIER_FREE_TIME_RULES: CarrierFreeTimeRule[] = [
  {
    carrierName: 'Maersk Line',
    scac: 'MSKU',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'MSC (Mediterranean Shipping Company)',
    scac: 'MEDU',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'CMA CGM',
    scac: 'CMAU',
    defaultFreeTimeDays: 10,
    demurrageTiers20USD: { days1to5: 50, days6to10: 95, days11to15: 155, days16plus: 210 },
    demurrageTiers40USD: { days1to5: 95, days6to10: 190, days11to15: 310, days16plus: 420 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 80 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 160 }
  },
  {
    carrierName: 'Hapag-Lloyd',
    scac: 'HLCU',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'COSCO Shipping Lines',
    scac: 'COSU',
    defaultFreeTimeDays: 14,
    demurrageTiers20USD: { days1to5: 40, days6to10: 80, days11to15: 140, days16plus: 190 },
    demurrageTiers40USD: { days1to5: 80, days6to10: 160, days11to15: 280, days16plus: 380 },
    detentionTiers20USD: { days1to5: 20, days6to10: 45, days11plus: 70 },
    detentionTiers40USD: { days1to5: 40, days6to10: 90, days11plus: 140 }
  },
  {
    carrierName: 'ONE (Ocean Network Express)',
    scac: 'ONEY',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'Evergreen Line',
    scac: 'EGLV',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'ZIM Integrated Shipping',
    scac: 'ZIMU',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'HMM (Hyundai Merchant Marine)',
    scac: 'HMMU',
    defaultFreeTimeDays: 10,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 145, days16plus: 195 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 290, days16plus: 390 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  },
  {
    carrierName: 'Yang Ming Marine Transport',
    scac: 'YMLU',
    defaultFreeTimeDays: 7,
    demurrageTiers20USD: { days1to5: 45, days6to10: 90, days11to15: 150, days16plus: 200 },
    demurrageTiers40USD: { days1to5: 90, days6to10: 180, days11to15: 300, days16plus: 400 },
    detentionTiers20USD: { days1to5: 25, days6to10: 50, days11plus: 75 },
    detentionTiers40USD: { days1to5: 50, days6to10: 100, days11plus: 150 }
  }
];
