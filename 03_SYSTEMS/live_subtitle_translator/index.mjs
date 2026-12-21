export {
  DEFAULT_ALIAS_MAP,
  normalizeRecognitionText,
  createDictionaryEntry,
  listUnverifiedEntries,
  markEntryVerified,
  updateDictionaryEntry,
  deleteDictionaryEntry,
  getVerificationStats,
  loadDictionaryData,
  saveDictionaryData,
  learnAliasesFromLogs,
  lookupTermWithPriority,
} from './dictionary.mjs';

export { createSubtitleTranslator } from './translator.mjs';

export {
  aggregateUnknownTerms,
  suggestDictionaryCandidates,
} from './unknownLogAnalyzer.mjs';
