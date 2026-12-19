import { useEffect, useState } from 'react';
import {
  Image,
  type ImageStyle,
  type StyleProp,
  StyleSheet,
  View,
} from 'react-native';
import { fileSource } from '../api';
import { colors, Icon } from '../ui';

/**
 * A photo held by CoreCheck, fetched with the user's session (online).
 * Without a connection it shows a placeholder.
 */
export function AuthImage({
  path,
  style,
}: {
  path: string;
  style: StyleProp<ImageStyle>;
}) {
  const [source, setSource] = useState<Awaited<
    ReturnType<typeof fileSource>
  > | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void fileSource(path).then((value) => {
      if (live) setSource(value);
    });
    return () => {
      live = false;
    };
  }, [path]);
  if (!source || failed)
    return (
      <View
        style={[style, local.placeholder]}
      >
        <Icon name="photo" color={colors.faint} />
      </View>
    );
  return (
    <Image source={source} style={style} onError={() => setFailed(true)} />
  );
}

const local = StyleSheet.create({
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.page,
  },
});
