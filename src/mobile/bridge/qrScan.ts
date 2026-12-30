import { inspectCompanionPairingInput, type CompanionPairInputInspection } from './companionTransport';

export interface BarcodeDetectionResult {
  rawValue?: string;
}

export interface BarcodeDetectorLike {
  detect(source: unknown): Promise<BarcodeDetectionResult[]>;
}

export type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export interface ScannedPairingQr {
  kind: 'pair' | 'address' | 'invalid';
  normalizedInput: string;
  pin: string;
  error: string;
  inspection: CompanionPairInputInspection | null;
}

export const QR_SCAN_UNSUPPORTED_MESSAGE =
  '当前系统 WebView 不支持应用内扫码，请用系统相机扫描电脑端二维码后复制配对串粘贴，或改用 USB 一键配对 / 搜索附近的电脑。';

const PRIVATE_SCAN_HOST_RE =
  /^(?:localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})$/;

function invalid(error: string, inspection: CompanionPairInputInspection | null = null): ScannedPairingQr {
  return { kind: 'invalid', normalizedInput: '', pin: '', error, inspection };
}

export function getBarcodeDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof ctor === 'function' ? (ctor as BarcodeDetectorCtor) : null;
}

export function cameraScanSupport(): { supported: boolean; reason: string } {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: '当前环境不支持相机扫码。' };
  }
  const hasCamera = typeof navigator.mediaDevices?.getUserMedia === 'function';
  if (!getBarcodeDetectorCtor() || !hasCamera) {
    return { supported: false, reason: QR_SCAN_UNSUPPORTED_MESSAGE };
  }
  return { supported: true, reason: '' };
}

export function describeCameraError(error: unknown): string {
  const name = error && typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name ?? '') : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return '未获得相机权限：请在系统设置中允许 Learning OS 使用相机，或改用「USB 一键配对」「搜索附近的电脑」。';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return '未检测到可用摄像头，请改用「USB 一键配对」「搜索附近的电脑」，或用系统相机扫码后粘贴配对串。';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return '相机正被其他应用占用，请关闭其他相机应用后重试。';
  }
  return '无法打开相机，请重试，或改用「USB 一键配对」「搜索附近的电脑」。';
}

/**
 * Interprets a scanned QR code. Computer-side pairing QRs carry the JSON pair payload
 * (also accepted as a lo-pair:// URI); a plain private/loopback address QR is accepted
 * as a convenience and returns kind 'address' so the user only needs to enter the PIN.
 */
function appendLoopbackFallback(
  normalizedInput: string,
  endpoints: CompanionPairInputInspection['endpoints']
): string {
  if (endpoints.some((ep) => ep.host === '127.0.0.1' || ep.host === 'localhost')) {
    return normalizedInput;
  }
  try {
    const obj = JSON.parse(normalizedInput) as { endpoints?: Array<{ kind?: string; url?: string }> };
    if (!Array.isArray(obj.endpoints) || obj.endpoints.length === 0) return normalizedInput;
    const port = endpoints[0]?.port || 5202;
    const list = obj.endpoints.slice();
    // 电脑端旧版配对串可能没带 USB 回环地址：补在 VPN 之前，扫码后在 USB（adb reverse）下也能连通。
    let insertAt = list.length;
    for (let i = 0; i < list.length; i += 1) {
      if (list[i]?.kind === 'vpn') {
        insertAt = i;
        break;
      }
    }
    list.splice(insertAt, 0, { kind: 'lan', url: `http://127.0.0.1:${port}` });
    return JSON.stringify({ ...obj, endpoints: list });
  } catch {
    return normalizedInput;
  }
}

export function parseScannedPairingQr(raw: string, now = Date.now()): ScannedPairingQr {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return invalid('未识别到二维码内容，请重新对准电脑端二维码。');
  const inspection = inspectCompanionPairingInput(trimmed, { now });
  if (inspection.kind === 'pair-json' || inspection.kind === 'pair-uri') {
    if (inspection.error) return invalid(inspection.error, inspection);
    if (!inspection.pinValid) return invalid('二维码中的 6 位配对码格式不正确，请在电脑端重新生成二维码。', inspection);
    const baseInput = inspection.normalizedInput || trimmed;
    return {
      kind: 'pair',
      normalizedInput: appendLoopbackFallback(baseInput, inspection.endpoints),
      pin: inspection.pin,
      error: '',
      inspection
    };
  }
  if (inspection.kind === 'address' && !inspection.error && inspection.endpoints.length === 1) {
    const host = inspection.endpoints[0].host.toLowerCase();
    if (PRIVATE_SCAN_HOST_RE.test(host)) {
      return {
        kind: 'address',
        normalizedInput: inspection.normalizedInput || trimmed,
        pin: '',
        error: '',
        inspection
      };
    }
  }
  return invalid('这不是 Learning OS 电脑端配对二维码，请扫描电脑端「设置 → 局域网伴侣」里生成的二维码。', inspection);
}
