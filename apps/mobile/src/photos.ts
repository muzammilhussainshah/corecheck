import {
  type Asset,
  type ImagePickerResponse,
  launchCamera,
  launchImageLibrary,
} from 'react-native-image-picker';

const PICKER_OPTIONS = {
  mediaType: 'photo' as const,
  maxWidth: 1600,
  maxHeight: 1600,
  quality: 0.8 as const,
  // No location or other metadata leaves the device (EVD-004, MOB-009).
  includeExtra: false,
};

/** A photo from the camera or the library, or why there is none. */
export const pickPhoto = async (
  fromLibrary: boolean,
): Promise<{ asset: Asset | null; error: string | null }> => {
  const result: ImagePickerResponse = fromLibrary
    ? await launchImageLibrary(PICKER_OPTIONS)
    : await launchCamera({ ...PICKER_OPTIONS, saveToPhotos: false });
  const asset = result.assets?.[0];
  return asset?.uri
    ? { asset, error: null }
    : { asset: null, error: result.errorMessage ?? null };
};
