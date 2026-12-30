import { Platform } from 'react-native'

// iOS can infer an automatic strong-password field from secureTextEntry,
// even on neighbouring inputs. The simulator may show an opaque yellow
// overlay when iCloud Keychain is unavailable. Opt out in development while
// keeping the correct credential hints for password managers in release builds.
export const authInputProps = (contentType, autoComplete) => ({
  autoCorrect: false,
  spellCheck: false,
  keyboardAppearance: 'dark',
  ...(Platform.OS === 'ios'
    ? { textContentType: __DEV__ ? 'none' : contentType }
    : { autoComplete })
})
