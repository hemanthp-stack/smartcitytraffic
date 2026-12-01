export const INDIA_PRESETS = [
  {
    id: 'blr-silkboard',
    label: 'Bengaluru · Silk Board Junction',
    city: 'Bengaluru, Karnataka',
    lat: 12.9177,
    lng: 77.6238,
    cameraId: 'CAM-KA-BLR-01',
  },
  {
    id: 'del-aiims',
    label: 'New Delhi · AIIMS Ring Road',
    city: 'New Delhi, Delhi',
    lat: 28.5672,
    lng: 77.2100,
    cameraId: 'CAM-DL-ND-04',
  },
  {
    id: 'mum-bandra',
    label: 'Mumbai · Bandra Reclamation',
    city: 'Mumbai, Maharashtra',
    lat: 19.0468,
    lng: 72.8195,
    cameraId: 'CAM-MH-MUM-09',
  },
  {
    id: 'hyd-hitec',
    label: 'Hyderabad · Cyber Towers',
    city: 'Hyderabad, Telangana',
    lat: 17.4504,
    lng: 78.3808,
    cameraId: 'CAM-TG-HYD-03',
  },
  {
    id: 'chn-guindy',
    label: 'Chennai · Kathipara Flyover',
    city: 'Chennai, Tamil Nadu',
    lat: 13.0067,
    lng: 80.2054,
    cameraId: 'CAM-TN-CHN-07',
  },
  {
    id: 'kol-park',
    label: 'Kolkata · Park Street Crossing',
    city: 'Kolkata, West Bengal',
    lat: 22.5515,
    lng: 88.3524,
    cameraId: 'CAM-WB-KOL-02',
  },
  {
    id: 'pun-hinjewadi',
    label: 'Pune · Hinjewadi Phase 1',
    city: 'Pune, Maharashtra',
    lat: 18.5913,
    lng: 73.7389,
    cameraId: 'CAM-MH-PUN-05',
  },
  {
    id: 'jai-miroad',
    label: 'Jaipur · MI Road Panch Batti',
    city: 'Jaipur, Rajasthan',
    lat: 26.9158,
    lng: 75.8124,
    cameraId: 'CAM-RJ-JAI-06',
  },
];

export const INDIA_BOUNDS = [
  [6.4, 68.0],
  [37.6, 97.5],
];

export function isWithinIndia(lat, lng) {
  return lat >= 6.4 && lat <= 37.6 && lng >= 68.0 && lng <= 97.5;
}
