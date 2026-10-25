import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { languageLabels } from '../utils/languages';

/**
 * LanguagePill
 * Compact "English • Hindi" chip for stream/source cards. Renders nothing
 * when the stream carries no language info. Uses readable language names —
 * users can't be expected to decode two-letter flags.
 */
const LanguagePill = ({ languages, theme, max = 2 }) => {
  const labels = languageLabels(Array.isArray(languages) ? languages : []).slice(0, max);
  if (labels.length === 0) return null;

  return (
    <View style={[styles.pill, { backgroundColor: theme.colors.inputBackground }]}>
      <Ionicons name="language-outline" size={11} color={theme.colors.textSecondary} />
      <Text style={[styles.text, { color: theme.colors.textSecondary }]} numberOfLines={1}>
        {labels.join(' • ')}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 4,
    maxWidth: 180,
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 1,
  },
});

export default React.memo(LanguagePill);
