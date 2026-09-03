import type { Request, Response } from 'express';

const clientConfig = Object.freeze({
  market: {
    countryCode: 'IN',
    countryName: 'India',
    defaultPhonePrefix: '+91',
    emergencyNumber: '112',
  },
  journeyDurations: [
    { value: 15, label: '15 minutes' },
    { value: 30, label: '30 minutes' },
    { value: 60, label: '1 hour' },
    { value: 120, label: '2 hours' },
  ],
  transportModes: [
    { value: 'walk', label: 'Walking' },
    { value: 'car', label: 'Car' },
    { value: 'bike', label: 'Bike' },
    { value: 'transit', label: 'Public transport' },
  ],
  snoozeDurations: [
    { value: 15, label: '15 min' },
    { value: 30, label: '30 min' },
    { value: 60, label: '60 min' },
  ],
  zoneCategories: [
    { value: 'harassment', label: 'Harassment' },
    { value: 'assault', label: 'Assault' },
    { value: 'theft', label: 'Theft' },
    { value: 'poor_lighting', label: 'Poor lighting' },
    { value: 'isolated_area', label: 'Isolated area' },
    { value: 'other', label: 'Other' },
  ],
  fakeCallDelays: [
    { value: 5, label: 'In 5 seconds' },
    { value: 10, label: 'In 10 seconds' },
    { value: 30, label: 'In 30 seconds' },
  ],
  fakeCallCallerName: 'Home',
});

export function getClientConfig(_req: Request, res: Response): void {
  res.json({ success: true, status: 200, data: clientConfig });
}
