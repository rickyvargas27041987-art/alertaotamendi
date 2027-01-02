// Accept only files created by the app's signed-upload convention, not arbitrary
// external URLs, older unknown paths, or other buckets.
export function ownedMediaPath(value, base) {
  try {
    const u = new URL(value), host = new URL(base);
    const prefix = "/storage/v1/object/public/alertas/";
    if (u.protocol !== "https:" || u.origin !== host.origin || u.search || u.hash || !u.pathname.startsWith(prefix)) return null;
    const path = u.pathname.slice(prefix.length);
    return /^(fotos|videos|audios)\/\d{4}-\d{2}-\d{2}\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[a-z0-9]{1,8}$/i.test(path) ? path : null;
  } catch { return null; }
}
