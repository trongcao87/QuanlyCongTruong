// Trích tọa độ WGS84 từ link Google Maps hoặc chuỗi "lat, lng".

export interface LatLng {
  lat: number;
  lng: number;
}

function valid(lat: number, lng: number): LatLng | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';

export function parseLatLngFromText(raw: string): LatLng | null {
  let text = raw.trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // giữ nguyên nếu không giải mã được
  }

  const patterns: RegExp[] = [
    new RegExp(`!3d${NUM}!4d${NUM}`), // điểm ghim chính xác trong link /place/
    new RegExp(`@${NUM},\\s*${NUM}`), // tâm khung nhìn
    new RegExp(`[?&](?:q|ll|query|center|destination)=${NUM}[,\\s+]+${NUM}`),
    new RegExp(`/place/${NUM},\\s*${NUM}`),
    new RegExp(`^${NUM}\\s*[,;\\s]\\s*${NUM}$`), // dán thẳng "10.80, 106.74"
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const r = valid(Number(m[1]), Number(m[2]));
      if (r) return r;
    }
  }
  return null;
}

export function isGoogleMapsLink(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return /(^|\.)(google\.[a-z.]+|goo\.gl)$/i.test(u.hostname);
  } catch {
    return false;
  }
}
