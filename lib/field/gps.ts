export type GpsFix = { latitude: number; longitude: number; accuracy_m: number };

/**
 * One GPS reading from the phone. GPS works with no mobile signal at all, so
 * this is safe to call in the field. Rejects with a human-readable message.
 */
export function getPosition(timeoutMs = 25000): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("This device can't provide a location."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracy_m: Math.round(pos.coords.accuracy),
        }),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error("Location is blocked. Allow location for this site in your browser settings."));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error("Couldn't get a GPS fix in time. Step outside or near a window and try again."));
        } else {
          reject(new Error("Couldn't read the location. Make sure GPS / Location is switched on."));
        }
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    );
  });
}
