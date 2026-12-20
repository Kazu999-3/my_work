export {
  DEFAULT_ALIAS_MAP,
  normalizeRecognitionText,
  createDictionaryEntry,
  listUnverifiedEntries,
  markEntryVerified,
  lookupTermWithPriority,
} from './dictionary.mjs';

export { createSubtitleTranslator } from './translator.mjs';

export {
  aggregateUnknownTerms,
  suggestDictionaryCandidates,
} from './unknownLogAnalyzer.mjs';
