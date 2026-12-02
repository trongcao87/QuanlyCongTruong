import type { SiteZone } from './types';

/**
 * Firestore không lưu được mảng lồng nhau, nên đa giác ranh giới được lưu dưới dạng chuỗi JSON
 * (`polygonJson`). Khi nạp lại phải giải mã về `polygonCoords`, nếu không bản đồ sẽ mất đường ranh giới.
 */
export function normalizeZone<T extends Partial<SiteZone> & { polygonJson?: string }>(raw: T): T {
  if (raw.polygonCoords && raw.polygonCoords.length >= 4) return raw;
  if (typeof raw.polygonJson === 'string' && raw.polygonJson) {
    try {
      const parsed = JSON.parse(raw.polygonJson);
      if (Array.isArray(parsed) && parsed.length >= 4) {
        return { ...raw, polygonCoords: parsed as Array<[number, number]> };
      }
    } catch {
      // chuỗi hỏng: giữ nguyên, bản đồ sẽ dùng vùng tròn dự phòng
    }
  }
  return raw;
}

/** Giải mã đa giác và, với mỗi công trường, chỉ giữ bản ACTIVE có version cao nhất (các bản ACTIVE cũ → DRAFT). */
export function normalizeZones<T extends Partial<SiteZone> & { polygonJson?: string }>(list: T[]): T[] {
  const zones = list.map(normalizeZone);
  const newest = new Map<string, T>();
  for (const z of zones) {
    if (z.status !== 'ACTIVE' || !z.siteId) continue;
    const cur = newest.get(z.siteId);
    if (!cur || (z.version ?? 0) > (cur.version ?? 0)) newest.set(z.siteId, z);
  }
  return zones.map((z) =>
    z.status === 'ACTIVE' && z.siteId && newest.get(z.siteId) !== z ? { ...z, status: 'DRAFT' as const } : z
  );
}
