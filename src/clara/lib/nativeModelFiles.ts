import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';


export interface NativeModelFile {
  name: string;
  path: string;
  size: number;
}


export interface DownloadProgress {
  received: number;
  total: number;
}


export interface NativeModelStatus {
  exists: boolean;
  size: number;
  gguf: boolean;
}


interface SofeyModelFilesPlugin {
  pickModel(): Promise<NativeModelFile>;
  /** Total physical memory in GB (the WebView's own figure is capped at 8). */
  deviceRam(): Promise<{ totalGb: number }>;
  deleteModel(options: { path: string }): Promise<void>;
  /** Downloads a catalog model into app-private storage. Resumable and size-checked. */
  downloadModel(options: {
    url: string;
    fileName: string;
    bytes?: number;
    sha256?: string;
  }): Promise<{ path: string; size: number; sha256?: string }>;
  stopDownload(): Promise<void>;
  modelStatus(options: { path: string }): Promise<NativeModelStatus>;
  addListener(
    eventName: 'downloadProgress',
    listener: (event: DownloadProgress) => void,
  ): Promise<PluginListenerHandle>;
}


const NativeFiles = registerPlugin<SofeyModelFilesPlugin>('SofeyModelFiles');


export function nativeModelFilesAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}


/** Uses Android's Storage Access Framework and copies the model in a streaming
 *  native loop to app-private storage. The multi-GB GGUF never crosses JS memory. */
export async function pickNativeModelFile(): Promise<NativeModelFile> {
  if (!nativeModelFilesAvailable()) throw new Error('Native model-file import is available only in the Android app.');
  return NativeFiles.pickModel();
}


export async function deleteNativeModelFile(path: string): Promise<void> {
  if (!nativeModelFilesAvailable()) return;
  await NativeFiles.deleteModel({ path });
}


/**
 * Fetches a catalog model natively. The plugin keeps a `.part` file and resumes
 * with a Range request, so a dropped connection costs only the bytes lost.
 * Resolves with the final path only when the size and the GGUF header check out.
 */
export async function downloadNativeModel(options: {
  url: string;
  fileName: string;
  bytes?: number;
  sha256?: string;
}): Promise<{ path: string; size: number; sha256?: string }> {
  if (!nativeModelFilesAvailable()) throw new Error('Native model downloads are available only in the Android app.');
  return NativeFiles.downloadModel(options);
}


export async function stopNativeModelDownload(): Promise<void> {
  if (!nativeModelFilesAvailable()) return;
  try {
    await NativeFiles.stopDownload();
  } catch {
    // nothing in flight
  }
}


export async function nativeModelStatus(path: string): Promise<NativeModelStatus | null> {
  if (!nativeModelFilesAvailable()) return null;
  try {
    return await NativeFiles.modelStatus({ path });
  } catch {
    return null;
  }
}


export async function onNativeModelProgress(
  listener: (event: DownloadProgress) => void,
): Promise<PluginListenerHandle | null> {
  if (!nativeModelFilesAvailable()) return null;
  try {
    return await NativeFiles.addListener('downloadProgress', listener);
  } catch {
    return null;
  }
}

/** The phone's real total memory in GB, or 0 when the bridge is not there. */
export async function deviceRamGb(): Promise<number> {
  try {
    if (!Capacitor.isNativePlatform()) return 0;
    const res = await NativeFiles.deviceRam();
    return Number(res?.totalGb) || 0;
  } catch {
    return 0;
  }
}
