import { Capacitor, registerPlugin } from '@capacitor/core';

export interface NativeModelFile {
  name: string;
  path: string;
  size: number;
}

interface SofeyModelFilesPlugin {
  pickModel(): Promise<NativeModelFile>;
  deleteModel(options: { path: string }): Promise<void>;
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
