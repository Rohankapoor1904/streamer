/**
 * IoniconGlyphs.js
 *
 * Converts the Ionicons glyph map (name -> unicode codepoint number) into
 * a name -> unicode character string map so that we can render icons as
 * plain <Text fontFamily="ionicons"> without going through the class-based
 * @expo/vector-icons wrapper, which has a Hermes-incompatible class field
 * initializer bug in release builds.
 */
import rawGlyphs from '../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json';

const IoniconGlyphs = {};
for (const [name, code] of Object.entries(rawGlyphs)) {
    IoniconGlyphs[name] = typeof code === 'number' ? String.fromCodePoint(code) : code;
}

export default IoniconGlyphs;
