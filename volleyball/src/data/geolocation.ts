import type { Coords } from '../domain/geo';

export class GeolocationError extends Error {}

export function geolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

/** 浏览器定位只在本地计算距离，不上传用户坐标。 */
export function getCurrentCoords(): Promise<Coords> {
  return new Promise((resolve, reject) => {
    if (!geolocationSupported()) {
      reject(new GeolocationError('当前浏览器不支持定位'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          reject(new GeolocationError('定位未授权，请在浏览器地址栏允许定位后重试'));
        } else if (error.code === error.TIMEOUT) {
          reject(new GeolocationError('定位超时，请重试'));
        } else {
          reject(new GeolocationError('暂时拿不到位置，请检查系统定位是否开启'));
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 },
    );
  });
}
