import { PermissionsAndroid, Platform } from 'react-native';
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

export const CAMERA_DENIED =
  'CoreCheck needs the camera to take photos. Allow camera access in your phone settings, or choose a photo from the gallery.';

/**
 * The manifest declares CAMERA for the QR scanner, so Android refuses the
 * picker's camera until the user has granted it at runtime.
 */
const cameraAllowed = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') return true;
  const permission = PermissionsAndroid.PERMISSIONS.CAMERA;
  if (await PermissionsAndroid.check(permission)) return true;
  const result = await PermissionsAndroid.request(permission, {
    title: 'Allow camera',
    message: 'CoreCheck uses the camera to take photos for checks and defects.',
    buttonPositive: 'Allow',
    buttonNegative: 'Not now',
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
};

/** A photo from the camera or the library, or why there is none. */
export const pickPhoto = async (
  fromLibrary: boolean,
): Promise<{ asset: Asset | null; error: string | null }> => {
  if (!fromLibrary && !(await cameraAllowed()))
    return { asset: null, error: CAMERA_DENIED };
  const result: ImagePickerResponse = fromLibrary
    ? await launchImageLibrary(PICKER_OPTIONS)
    : await launchCamera({ ...PICKER_OPTIONS, saveToPhotos: false });
  const asset = result.assets?.[0];
  return asset?.uri
    ? { asset, error: null }
    : { asset: null, error: result.errorMessage ?? null };
};
