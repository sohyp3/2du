import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { radius, space, useColors } from '@/utils/theme';

export type CardTone = 'plain' | 'soft' | 'accent';

const CardInk = createContext<string | undefined>(undefined);

/** The text colour a card's content should use, or undefined outside an accent card. */
export function useCardInk() {
  return useContext(CardInk);
}

/** A rounded surface. `plain` is outlined with a hairline, `soft` is a flat tonal fill,
 * `accent` is the primary colour and hands `onPrimary` down through `useCardInk()`. */
export function Card({
  children,
  tone = 'plain',
  style,
  padded = true,
}: {
  children: ReactNode;
  tone?: CardTone;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  const c = useColors();
  // A hairline, not a shadow: raised cards everywhere made screens feel busy.
  const raised: ViewStyle =
    tone === 'plain'
      ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.outlineVariant }
      : {};
  return (
    <CardInk.Provider value={tone === 'accent' ? c.onPrimary : undefined}>
      <View
        style={[
          {
            borderRadius: radius.lg,
            padding: padded ? space.lg : 0,
            backgroundColor:
              tone === 'accent'
                ? c.primary
                : tone === 'soft'
                  ? c.surfaceContainer
                  : c.surfaceContainerLow,
          },
          raised,
          style,
        ]}>
        {children}
      </View>
    </CardInk.Provider>
  );
}
